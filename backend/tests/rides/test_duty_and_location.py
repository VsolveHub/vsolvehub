"""Live location (brief §5.6): ping checks, the "who is near" map, ride track, stale sweeper.

These use the local Docker Redis, database 15, emptied around every test.
"""

import uuid
from collections.abc import Iterator
from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
import redis
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper

from apps.identity.models import User
from apps.locations.models import ServiceArea
from apps.partners.models import PartnerApplication
from apps.rides import services
from apps.rides.models import (
    CaptainDailyFee,
    CaptainDutySession,
    CaptainPass,
    CaptainPassPlan,
    FareQuote,
    Ride,
    RideRateCard,
    RideState,
    RideTrackPoint,
)
from apps.rides.services import settle_daily_fees, sweep_stale_captains
from tests.rides.helpers import make_user, ready_captain, set_status
from tests.rides.ride_world import TEST_REDIS

pytestmark = pytest.mark.django_db

URL = "/api/v1/partner/rides/location/"


@pytest.fixture(autouse=True)
def live_redis(settings: SettingsWrapper) -> Iterator[Any]:
    settings.RIDES_REDIS_URL = TEST_REDIS
    r = redis.Redis.from_url(TEST_REDIS, decode_responses=True, socket_connect_timeout=1)
    try:
        r.ping()
    except redis.RedisError:
        pytest.fail("These tests need the local Redis. Start Docker (start-dev.cmd) and retry.")
    r.flushdb()
    yield r
    r.flushdb()


@pytest.fixture
def area() -> ServiceArea:
    area = ServiceArea.objects.create(
        slug=f"area-{uuid.uuid4().hex[:6]}", name="Gachibowli", timezone="Asia/Kolkata"
    )
    return area


def on_duty_captain() -> tuple[User, Any]:
    user, client = ready_captain()
    now = timezone.now()
    plan, _ = CaptainPassPlan.objects.get_or_create(
        code="launch", defaults={"name": "Launch", "price_paise": 0, "duration_hours": 24}
    )
    CaptainPass.objects.create(
        partner=user.partner_profile,
        plan=plan,
        status=CaptainPass.Status.ACTIVE,
        starts_at=now,
        ends_at=now + timedelta(hours=24),
    )
    assert client.post("/api/v1/partner/rides/duty/start/").status_code == 200
    return user, client


def ping(client: Any, **overrides: Any) -> Any:
    body: dict[str, Any] = {
        "latitude": 17.4401234567,
        "longitude": 78.3489,
        "accuracy_m": 8.4,
        "heading": 90,
        "captured_at": timezone.now().isoformat(),
    }
    body.update(overrides)
    return client.post(URL, body, format="json")


def geo_members(r: Any, vehicle: str = "BIKE") -> list[str]:
    return list(r.zrange(f"rides:geo:{vehicle}", 0, -1))


def error_code(response: Any) -> str:
    return str(response.json()["error"]["code"])


# --- a good ping ------------------------------------------------------------------------------


def test_an_eligible_captain_is_put_on_the_map(live_redis: Any) -> None:
    user, client = on_duty_captain()
    partner_id = str(user.partner_profile.id)

    assert ping(client).status_code == 204

    assert geo_members(live_redis) == [partner_id]
    position = live_redis.hgetall(f"rides:pos:{partner_id}")
    assert position["latitude"] == "17.440123"
    assert position["accuracy_m"] == "8"
    assert 0 < live_redis.ttl(f"rides:pos:{partner_id}") <= 30
    assert live_redis.exists(f"rides:lastping:{partner_id}")


def test_a_ping_never_looks_up_the_captains_pin(
    live_redis: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unexpected(**_: Any) -> None:
        raise AssertionError("a ping must not call the geocoder")

    monkeypatch.setattr(services, "reverse_geocode", unexpected)
    user, client = on_duty_captain()

    assert ping(client).status_code == 204

    assert geo_members(live_redis) == [str(user.partner_profile.id)]


def test_a_captain_listed_under_an_old_area_key_moves_to_the_new_one(live_redis: Any) -> None:
    user, client = on_duty_captain()
    partner_id = str(user.partner_profile.id)
    old_key = f"rides:geo:{uuid.uuid4()}:BIKE"
    live_redis.geoadd(old_key, (78.3489, 17.4401, partner_id))
    live_redis.set(f"rides:member:{partner_id}", old_key)

    ping(client)

    assert not live_redis.exists(old_key)
    assert geo_members(live_redis) == [partner_id]


def test_a_captain_suspended_mid_duty_drops_off_the_map(live_redis: Any) -> None:
    user, client = on_duty_captain()
    ping(client)
    set_status(
        PartnerApplication.objects.get(partner__user=user), PartnerApplication.Status.SUSPENDED
    )

    ping(client)

    assert geo_members(live_redis) == []


# --- refused pings ----------------------------------------------------------------------------


def test_a_captain_off_duty_is_told_so() -> None:
    _, client = ready_captain()
    response = ping(client)
    assert (response.status_code, error_code(response)) == (409, "not_on_duty")


@pytest.mark.parametrize(("offset_s", "expected"), [(-31, 422), (6, 422), (-29, 204), (4, 204)])
def test_ping_age_limits(offset_s: int, expected: int) -> None:
    _, client = on_duty_captain()
    captured = timezone.now() + timedelta(seconds=offset_s)

    response = ping(client, captured_at=captured.isoformat())

    assert response.status_code == expected
    if expected == 422:
        assert error_code(response) == "location_stale"


def test_the_ping_age_limit_is_a_setting(settings: SettingsWrapper) -> None:
    settings.RIDES_PING_MAX_AGE_SECONDS = 60
    _, client = on_duty_captain()
    old = (timezone.now() - timedelta(seconds=45)).isoformat()
    assert ping(client, captured_at=old).status_code == 204


@pytest.mark.parametrize(
    "bad",
    [
        {"latitude": 91},
        {"longitude": -181},
        {"accuracy_m": 0},
        {"accuracy_m": -3},
        {"heading": 361},
        {"captured_at": "yesterday"},
    ],
)
def test_impossible_values_are_rejected(bad: dict[str, Any]) -> None:
    _, client = on_duty_captain()
    assert ping(client, **bad).status_code == 400


def test_customers_cannot_send_pings() -> None:
    from tests.rides.helpers import customer_client  # noqa: PLC0415

    assert ping(customer_client(make_user("A Customer"))).status_code == 403


def test_redis_down_is_a_clear_503(settings: SettingsWrapper) -> None:
    _, client = on_duty_captain()
    settings.RIDES_REDIS_URL = "redis://127.0.0.1:1/0"

    response = ping(client)

    assert (response.status_code, error_code(response)) == (503, "location_unavailable")


# --- during a ride ----------------------------------------------------------------------------


def give_ride(user: User, area: ServiceArea, state: str = RideState.CAPTAIN_ASSIGNED) -> Ride:
    rider = make_user("Priya")
    card = RideRateCard.objects.create(
        service_area=area,
        vehicle_type="BIKE",
        base_fare_paise=2000,
        included_distance_m=1000,
        per_km_paise=800,
        per_minute_paise=100,
        minimum_fare_paise=3000,
        free_waiting_minutes=3,
        waiting_per_minute_paise=100,
    )
    quote = FareQuote.objects.create(
        rider=rider,
        service_area=area,
        vehicle_type="BIKE",
        rate_card=card,
        rate_card_version=1,
        pickup_latitude=Decimal("17.44"),
        pickup_longitude=Decimal("78.35"),
        pickup_label="A",
        drop_latitude=Decimal("17.45"),
        drop_longitude=Decimal("78.38"),
        drop_label="B",
        distance_m=3000,
        duration_s=600,
        route_polyline="x",
        fare_paise=5000,
        expires_at=timezone.now() + timedelta(minutes=5),
    )
    return Ride.objects.create(
        rider=rider,
        quote=quote,
        service_area=area,
        vehicle_type="BIKE",
        pickup_latitude=quote.pickup_latitude,
        pickup_longitude=quote.pickup_longitude,
        pickup_label="A",
        drop_latitude=quote.drop_latitude,
        drop_longitude=quote.drop_longitude,
        drop_label="B",
        fare_paise=5000,
        state=state,
        captain=user.partner_profile,
    )


def test_on_a_ride_the_ping_feeds_the_track_and_leaves_the_map(
    live_redis: Any, area: ServiceArea
) -> None:
    user, client = on_duty_captain()
    ping(client)
    ride = give_ride(user, area)

    assert ping(client).status_code == 204

    assert geo_members(live_redis) == []
    point = RideTrackPoint.objects.get(ride=ride)
    assert point.latitude == Decimal("17.440123")
    assert point.accuracy_m == 8


def test_off_duty_mid_ride_the_pings_still_feed_the_ride(
    live_redis: Any, area: ServiceArea
) -> None:
    user, client = on_duty_captain()
    ride = give_ride(user, area)
    client.post("/api/v1/partner/rides/duty/stop/")

    assert ping(client).status_code == 204

    # The pickup check and the rider's map still know where the captain is.
    assert RideTrackPoint.objects.filter(ride=ride).count() == 1
    assert live_redis.exists(f"rides:pos:{user.partner_profile.id}")
    assert geo_members(live_redis) == []


# --- leaving the map --------------------------------------------------------------------------


def test_going_off_duty_clears_the_map(
    live_redis: Any, django_capture_on_commit_callbacks: Any
) -> None:
    user, client = on_duty_captain()
    ping(client)

    with django_capture_on_commit_callbacks(execute=True):
        client.post("/api/v1/partner/rides/duty/stop/")

    assert geo_members(live_redis) == []
    assert not live_redis.exists(f"rides:pos:{user.partner_profile.id}")


def test_a_fee_due_clears_the_map(live_redis: Any, django_capture_on_commit_callbacks: Any) -> None:
    user, client = on_duty_captain()
    ping(client)
    CaptainDailyFee.objects.create(
        partner=user.partner_profile,
        day=timezone.localdate() - timedelta(days=1),
        vehicle_type="BIKE",
        earned_paise=8000,
        fee_paise=900,
    )

    with django_capture_on_commit_callbacks(execute=True):
        settle_daily_fees()

    assert geo_members(live_redis) == []


def test_the_sweeper_ends_duty_after_two_silent_minutes(
    live_redis: Any, django_capture_on_commit_callbacks: Any
) -> None:
    user, client = on_duty_captain()
    ping(client)
    partner_id = user.partner_profile.id
    # Two minutes of silence: the ping record has expired.
    live_redis.delete(f"rides:lastping:{partner_id}")
    CaptainDutySession.objects.update(started_at=timezone.now() - timedelta(minutes=3))

    with django_capture_on_commit_callbacks(execute=True):
        assert sweep_stale_captains() == 1

    session = CaptainDutySession.objects.get(partner__user=user)
    assert session.end_reason == CaptainDutySession.EndReason.LOCATION_STALE
    assert geo_members(live_redis) == []


def test_the_sweeper_keeps_a_captain_who_is_pinging() -> None:
    _, client = on_duty_captain()
    ping(client)
    CaptainDutySession.objects.update(started_at=timezone.now() - timedelta(minutes=3))

    assert sweep_stale_captains() == 0
    assert CaptainDutySession.objects.get().ended_at is None


def test_the_sweeper_leaves_a_captain_on_a_ride_on_duty(live_redis: Any, area: ServiceArea) -> None:
    user, client = on_duty_captain()
    ping(client)
    give_ride(user, area, state=RideState.IN_TRIP)
    live_redis.delete(f"rides:lastping:{user.partner_profile.id}")  # a tunnel, say
    CaptainDutySession.objects.update(started_at=timezone.now() - timedelta(minutes=3))

    assert sweep_stale_captains() == 0
    assert CaptainDutySession.objects.get().ended_at is None


def test_the_sweeper_judges_many_captains_in_one_pass(live_redis: Any) -> None:
    quiet, quiet_client = on_duty_captain()
    _, talking_client = on_duty_captain()
    ping(quiet_client)
    ping(talking_client)
    live_redis.delete(f"rides:lastping:{quiet.partner_profile.id}")
    CaptainDutySession.objects.update(started_at=timezone.now() - timedelta(minutes=3))

    assert sweep_stale_captains() == 1
    assert CaptainDutySession.objects.get(partner__user=quiet).ended_at is not None


def test_the_sweeper_gives_a_new_session_two_minutes_before_judging() -> None:
    on_duty_captain()  # on duty, has not pinged yet

    assert sweep_stale_captains() == 0


def test_the_sweeper_drops_map_members_whose_position_expired(live_redis: Any) -> None:
    user, client = on_duty_captain()
    ping(client)
    live_redis.delete(f"rides:pos:{user.partner_profile.id}")

    sweep_stale_captains()

    assert geo_members(live_redis) == []


def test_redis_down_never_takes_anyone_off_duty(settings: SettingsWrapper) -> None:
    on_duty_captain()
    CaptainDutySession.objects.update(started_at=timezone.now() - timedelta(minutes=3))
    settings.RIDES_REDIS_URL = "redis://127.0.0.1:1/0"

    assert sweep_stale_captains() == 0
    assert CaptainDutySession.objects.get().ended_at is None

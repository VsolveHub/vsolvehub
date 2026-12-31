"""Private outstation trips: stops on the way, the permit a captain needs, and round trip stages."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper

from apps.locations.models import ServiceArea
from apps.notifications.services import engage_kill_switch
from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile
from apps.rides.models import FareQuote, Ride, RideState
from tests.rides.helpers import customer_client, make_user, partner_client, ready_captain
from tests.rides.parcel_world import QUOTES, RIDES, SERVED_PIN, pickup_in, served_area
from tests.rides.ride_world import book, captain, dispatch, offered
from tests.rides.taxi_world import (
    FAR_DROP,
    PICKUP_BODY,
    arrived_captain,
    outstation_body,
    outstation_card,
)

pytestmark = pytest.mark.django_db

#: 10:00 in Hyderabad on 1 December 2026.
NOW = datetime(2026, 12, 1, 4, 30, tzinfo=UTC)
TODAY = date(2026, 12, 1)
#: Off the straight road between the pickup and Medak.
SANGAREDDY = {"latitude": "17.619400", "longitude": "78.082300", "address": "Sangareddy"}


@pytest.fixture(autouse=True)
def _clock() -> Any:
    with freeze_time(NOW):
        yield


@pytest.fixture(autouse=True)
def town(settings: SettingsWrapper, monkeypatch: pytest.MonkeyPatch) -> ServiceArea:
    settings.RIDES_ROUTING_PROVIDER = "fake"
    pickup_in(monkeypatch)
    area = served_area()
    outstation_card(area)
    return area


def booked(**extra: Any) -> tuple[Any, Ride]:
    client = customer_client(make_user())
    asked = client.post(QUOTES, outstation_body(**extra), format="json")
    assert asked.status_code == 201, asked.json()
    quote = FareQuote.objects.get(id=asked.json()["quotes"][0]["id"])
    made = book(client, quote)
    assert made.status_code == 201, made.json()
    return client, Ride.objects.get()


def give_permit(partner: PartnerProfile, expires_on: date | None) -> None:
    PartnerDocument.objects.create(
        application=PartnerApplication.objects.get(partner=partner),
        kind=PartnerDocument.Kind.COMMERCIAL_PERMIT,
        version=1,
        object_key=f"partner-documents/test/{partner.pk}/permit.pdf",
        content_type="application/pdf",
        size_bytes=1024,
        sha256="0" * 64,
        status=PartnerDocument.Status.APPROVED,
        expires_on=expires_on,
    )


# --- stops ------------------------------------------------------------------------------------


def test_a_stop_makes_the_road_longer_and_is_kept_with_the_trip() -> None:
    client = customer_client(make_user())
    direct = client.post(QUOTES, outstation_body(), format="json").json()["quotes"][0]

    client, ride = booked(stops=[SANGAREDDY])

    quote = ride.quote
    assert quote.fare_paise > direct["fare_paise"]
    seen = client.get(f"{RIDES}{ride.pk}/").json()
    assert [stop["address"] for stop in seen["stops"]] == ["Sangareddy"]


def test_a_trip_can_have_five_stops_and_no_more() -> None:
    client = customer_client(make_user())
    towns = [{**SANGAREDDY, "latitude": f"17.6{n}0000"} for n in range(6)]

    five = client.post(QUOTES, outstation_body(stops=towns[:5]), format="json")
    six = client.post(QUOTES, outstation_body(stops=towns), format="json")

    assert five.status_code == 201, five.json()
    assert six.status_code == 400
    assert "Add up to 5 stops." in str(six.json())


@pytest.mark.parametrize("stops", [[SANGAREDDY, SANGAREDDY], [PICKUP_BODY], [FAR_DROP]])
def test_the_same_place_twice_in_a_row_is_refused(stops: list[dict[str, str]]) -> None:
    refused = customer_client(make_user()).post(QUOTES, outstation_body(stops=stops), format="json")

    assert refused.status_code == 400
    assert "Remove one." in str(refused.json())


def test_only_outstation_trips_have_stops() -> None:
    body = {"pickup": PICKUP_BODY, "drop": FAR_DROP, "stops": [SANGAREDDY]}

    refused = customer_client(make_user()).post(QUOTES, body, format="json")

    assert refused.status_code == 400


def test_tolls_are_unknown_until_a_provider_gives_them() -> None:
    client, ride = booked()

    assert client.get(f"{RIDES}{ride.pk}/").json()["toll_estimate_paise"] is None


# --- the permit -------------------------------------------------------------------------------


@pytest.mark.usefixtures("ride_redis")
def test_only_a_captain_with_a_valid_permit_is_asked(town: ServiceArea) -> None:
    without, expired, undated, good = (
        captain(town, km=0.2 * n, vehicle="CAB") for n in range(1, 5)
    )
    give_permit(expired, TODAY - timedelta(days=1))
    give_permit(undated, None)
    give_permit(good, TODAY)
    _, ride = booked()

    dispatch(ride)

    assert offered(ride) == [good.pk]
    assert without.pk != good.pk


@pytest.mark.usefixtures("ride_redis")
def test_the_permit_must_last_until_the_return(town: ServiceArea) -> None:
    short, long = (captain(town, km=0.2 * n, vehicle="CAB") for n in (1, 2))
    give_permit(short, TODAY + timedelta(days=1))
    give_permit(long, TODAY + timedelta(days=2))
    _, ride = booked(round_trip=True, return_at=(NOW + timedelta(days=2)).isoformat())

    dispatch(ride)

    assert offered(ride) == [long.pk]


# --- what the captain is told -----------------------------------------------------------------

CAPTAIN = "/api/v1/partner/rides"


@pytest.mark.usefixtures("ride_redis")
def test_the_request_says_how_many_km_the_price_is_for(town: ServiceArea) -> None:
    ravi = captain(town, km=0.2, vehicle="CAB")
    give_permit(ravi, TODAY + timedelta(days=30))
    rider, ride = booked()
    dispatch(ride)

    offer = partner_client(ravi.user).get(f"{CAPTAIN}/offers/current/").json()["offer"]

    assert offer["billed_km"] > 0
    assert offer["billed_km"] == rider.get(f"{RIDES}{ride.pk}/").json()["billed_km"]


@pytest.mark.parametrize(("early", "free_from"), [(0, 0), (20, 20)])
def test_the_captain_sees_when_free_waiting_ends(early: int, free_from: int) -> None:
    """From arriving, or from the booked time for a captain who came early, as it is charged."""
    _, ride = booked()
    partner = arrived_captain(ride, at=NOW)
    if early:
        Ride.objects.filter(pk=ride.pk).update(pickup_at=NOW + timedelta(minutes=early))
    card = ride.quote.rate_card
    client = partner_client(partner.user)

    seen = client.get(f"{CAPTAIN}/current/").json()["ride"]

    ends = NOW + timedelta(minutes=free_from + card.free_waiting_minutes)
    assert datetime.fromisoformat(seen["free_waiting_ends_at"]) == ends
    assert seen["waiting_per_minute_paise"] == card.waiting_per_minute_paise

    Ride.objects.filter(pk=ride.pk).update(state=RideState.IN_TRIP, started_at=NOW)
    seen = client.get(f"{CAPTAIN}/current/").json()["ride"]
    assert (seen["free_waiting_ends_at"], seen["waiting_per_minute_paise"]) == (None, None)


# --- round trip stages ------------------------------------------------------------------------


def on_the_way(*, round_trip: bool) -> tuple[Any, Any, Ride]:
    """A rider and a captain on an outstation trip that has started."""
    extra = {"return_at": (NOW + timedelta(days=1)).isoformat()} if round_trip else {}
    rider, ride = booked(round_trip=round_trip, **extra)
    partner = arrived_captain(ride, at=NOW)
    Ride.objects.filter(pk=ride.pk).update(state=RideState.IN_TRIP, started_at=NOW)
    return rider, partner_client(partner.user), ride


def stage(client: Any, ride: Ride, name: str) -> Any:
    return client.post(
        f"/api/v1/partner/rides/{ride.pk}/round-trip/", {"stage": name}, format="json"
    )


def test_the_rider_sees_each_stage_of_a_round_trip() -> None:
    rider, driver, ride = on_the_way(round_trip=True)

    def seen() -> str:
        return str(rider.get(f"{RIDES}{ride.pk}/").json()["round_trip_stage"])

    assert seen() == "OUTBOUND"
    for name in ("REACHED", "WAITING", "RETURNING"):
        done = stage(driver, ride, name)
        assert done.status_code == 200, done.json()
        assert seen() == name


def test_a_stage_never_goes_back_and_repeating_one_changes_nothing() -> None:
    _, driver, ride = on_the_way(round_trip=True)
    stage(driver, ride, "REACHED")
    reached = Ride.objects.get().destination_reached_at

    with freeze_time(NOW + timedelta(minutes=5)):
        assert stage(driver, ride, "REACHED").status_code == 200
        assert stage(driver, ride, "RETURNING").status_code == 200
        assert stage(driver, ride, "WAITING").status_code == 200

    ride.refresh_from_db()
    assert ride.destination_reached_at == reached
    assert ride.return_wait_at is None
    assert ride.round_trip_stage == "RETURNING"


def test_the_way_back_cannot_start_before_the_destination() -> None:
    _, driver, ride = on_the_way(round_trip=True)

    assert stage(driver, ride, "RETURNING").status_code == 409


def test_a_one_way_trip_has_no_stages() -> None:
    rider, driver, ride = on_the_way(round_trip=False)

    assert stage(driver, ride, "REACHED").status_code == 409
    assert rider.get(f"{RIDES}{ride.pk}/").json()["round_trip_stage"] is None


def test_another_captain_cannot_move_the_trip() -> None:
    _, _, ride = on_the_way(round_trip=True)

    assert stage(ready_captain("Someone")[1], ride, "REACHED").status_code == 404


# --- where a private trip can start -----------------------------------------------------------


AVAILABLE = f"{RIDES}availability/?latitude=17.406498&longitude=78.477244"


def test_a_private_trip_starts_anywhere_in_a_served_city(monkeypatch: pytest.MonkeyPatch) -> None:
    """The city's own point is often in a postal code nobody serves: Hyderabad's is 500004."""
    pickup_in(monkeypatch, "500004")
    client = customer_client(make_user())

    seen = client.get(AVAILABLE).json()
    assert seen["outstation"] == ["CAB"]
    assert seen["vehicle_types"] == []  # a city ride still needs a served postal code
    asked = client.post(QUOTES, outstation_body(), format="json")
    assert asked.status_code == 201, asked.json()


@pytest.mark.parametrize("postal_code", ["431001", ""])
def test_another_city_with_the_same_name_is_not_served(
    monkeypatch: pytest.MonkeyPatch, postal_code: str
) -> None:
    pickup_in(monkeypatch, postal_code)
    client = customer_client(make_user())

    assert client.get(AVAILABLE).json()["outstation"] == []
    asked = client.post(QUOTES, outstation_body(), format="json")
    assert asked.json()["error"]["code"] == "area_not_served"


@pytest.mark.parametrize("postal_code", [SERVED_PIN, "500004"])
def test_a_paused_area_starts_no_private_trip(
    town: ServiceArea, monkeypatch: pytest.MonkeyPatch, postal_code: str
) -> None:
    pickup_in(monkeypatch, postal_code)
    engage_kill_switch(scope="SERVICE_AREA", target=town.slug, reason="Flooding", actor=make_user())

    assert customer_client(make_user()).get(AVAILABLE).json()["outstation"] == []

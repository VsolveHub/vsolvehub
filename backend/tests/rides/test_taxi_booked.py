"""Taxi book for later: pickup time limits, booking, the three-trip limit and cancel (D6-D9)."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper

from apps.foundation.models import OutboxEvent
from apps.locations.models import ServiceArea
from apps.rides import engine
from apps.rides.engine import (
    BOOKED_RETRY,
    RIDE_REQUESTED,
    RIDER_BUSY,
    redrive_dispatch,
    start_booked_rides,
)
from apps.rides.models import ActorKind, FareQuote, Ride, RideKind, RideState, RideTransition
from tests.rides.helpers import customer_client, make_user, operations_client
from tests.rides.parcel_world import QUOTE_BODY, QUOTES, RIDES, make_card, pickup_in, served_area
from tests.rides.ride_world import book, captain, dispatch, error_code, offered
from tests.rides.taxi_world import arrived_captain, outstation_body, outstation_card

pytestmark = pytest.mark.django_db

OPS = "/api/v1/operations/rides"
#: 10:00 in Hyderabad on 1 December 2026.
NOW = datetime(2026, 12, 1, 4, 30, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _clock() -> Any:
    with freeze_time(NOW):
        yield


@pytest.fixture(autouse=True)
def town(settings: SettingsWrapper, monkeypatch: pytest.MonkeyPatch) -> ServiceArea:
    """A served area where a cab can be booked, with fake roads."""
    settings.RIDES_ROUTING_PROVIDER = "fake"
    pickup_in(monkeypatch)
    area = served_area()
    make_card(area, "CAB")
    return area


def at(**ahead: int) -> str:
    return (NOW + timedelta(**ahead)).isoformat()


def quote(client: Any, **extra: Any) -> Any:
    return client.post(QUOTES, {**QUOTE_BODY, **extra}, format="json")


def booking(client: Any, key: str, **ahead: int) -> Any:
    """Quote a cab ride and book it: for later when `ahead` is given, otherwise now."""
    extra = {"pickup_at": at(**ahead)} if ahead else {}
    quote_id = quote(client, **extra).json()["quotes"][0]["id"]
    return book(client, FareQuote.objects.get(id=quote_id), key)


@pytest.mark.parametrize("ahead", [{"minutes": 60}, {"hours": 5, "minutes": 15}, {"days": 7}])
def test_a_pickup_time_inside_the_limits_is_kept_on_the_quote(ahead: dict[str, int]) -> None:
    response = quote(customer_client(make_user()), pickup_at=at(**ahead))

    assert response.status_code == 201
    assert FareQuote.objects.get().pickup_at == NOW + timedelta(**ahead)


@pytest.mark.parametrize(
    "ahead",
    [{"minutes": 45}, {"minutes": 70}, {"minutes": 75, "seconds": 1}, {"days": 7, "minutes": 15}],
)
def test_a_pickup_time_outside_the_limits_or_off_a_step_is_refused(ahead: dict[str, int]) -> None:
    response = quote(customer_client(make_user()), pickup_at=at(**ahead))

    assert response.status_code == 422
    assert error_code(response) == "invalid_pickup_time"
    assert not FareQuote.objects.exists()


def test_a_parcel_cannot_be_booked_for_later(town: ServiceArea) -> None:
    make_card(town, "BIKE", RideKind.PARCEL)

    response = quote(customer_client(make_user()), kind="PARCEL", pickup_at=at(hours=2))

    assert response.status_code == 422
    assert error_code(response) == "book_ahead_not_allowed"
    assert not FareQuote.objects.exists()


def test_a_later_quote_makes_a_booked_ride_with_no_search() -> None:
    rider = make_user()

    response = booking(customer_client(rider), "later", hours=2)

    assert response.status_code == 201
    ride = Ride.objects.get()
    assert ride.state == RideState.BOOKED
    assert ride.pickup_at == NOW + timedelta(hours=2)
    first = ride.transitions.get()
    assert (first.to_state, first.actor_kind) == (RideState.BOOKED, ActorKind.RIDER)
    assert not OutboxEvent.objects.filter(event_type=RIDE_REQUESTED).exists()


def test_a_booked_ride_does_not_stop_the_rider_riding_now() -> None:
    client = customer_client(make_user())
    booking(client, "later", hours=2)

    response = booking(client, "now")

    assert response.status_code == 201
    assert sorted(Ride.objects.values_list("state", flat=True)) == ["BOOKED", "SEARCHING"]


def test_a_rider_on_a_ride_can_still_book_for_later() -> None:
    client = customer_client(make_user())
    booking(client, "now")

    assert booking(client, "later", hours=2).status_code == 201


def test_a_rider_holds_at_most_three_booked_trips() -> None:
    client = customer_client(make_user())
    for hours in (2, 3, 4):
        assert booking(client, f"later-{hours}", hours=hours).status_code == 201

    response = booking(client, "later-5", hours=5)

    assert response.status_code == 409
    assert error_code(response) == "too_many_booked"
    assert Ride.objects.count() == 3
    # Another rider has their own three.
    assert booking(customer_client(make_user()), "other", hours=5).status_code == 201


def test_retrying_a_booking_does_not_book_twice() -> None:
    client = customer_client(make_user())
    quote_id = quote(client, pickup_at=at(hours=2)).json()["quotes"][0]["id"]
    saved = FareQuote.objects.get(id=quote_id)

    first, second = book(client, saved, "same"), book(client, saved, "same")

    assert first.json()["id"] == second.json()["id"]
    assert Ride.objects.count() == 1


def test_the_rider_cancels_a_booked_ride_and_it_frees_a_place() -> None:
    client = customer_client(make_user())
    for hours in (2, 3, 4):
        booking(client, f"later-{hours}", hours=hours)
    ride = Ride.objects.earliest("created_at")

    response = client.post(f"{RIDES}{ride.id}/cancel/", {"reason": "CHANGED_MIND"}, format="json")

    assert response.status_code == 200
    ride.refresh_from_db()
    assert (ride.state, ride.cancelled_by) == (RideState.CANCELLED, ActorKind.RIDER)
    assert booking(client, "again", hours=5).status_code == 201


def test_someone_else_cannot_cancel_a_booked_ride() -> None:
    booking(customer_client(make_user()), "later", hours=2)
    ride = Ride.objects.get()

    response = customer_client(make_user()).post(
        f"{RIDES}{ride.id}/cancel/", {"reason": "CHANGED_MIND"}, format="json"
    )

    assert response.status_code == 404
    ride.refresh_from_db()
    assert ride.state == RideState.BOOKED


def test_operations_cancels_a_booked_ride() -> None:
    booking(customer_client(make_user()), "later", hours=2)
    ride = Ride.objects.get()

    response = operations_client(make_user("Ops Person")).post(
        f"{OPS}/{ride.id}/cancel/", {"reason": "Rider asked by phone"}, format="json"
    )

    assert response.status_code == 204
    ride.refresh_from_db()
    assert ride.state == RideState.CANCELLED


def test_a_round_trip_counts_its_days_from_the_pickup_time(town: ServiceArea) -> None:
    outstation_card(town)
    client = customer_client(make_user())
    # Leaves on 3 December, back on 4 December: two days, though it is booked on 1 December.
    body = outstation_body(round_trip=True, pickup_at=at(days=2), return_at=at(days=3))

    response = client.post(QUOTES, body, format="json")

    assert response.status_code == 201
    assert response.json()["quotes"][0]["days"] == 2


def test_a_return_before_the_booked_pickup_is_refused(town: ServiceArea) -> None:
    outstation_card(town)
    body = outstation_body(round_trip=True, pickup_at=at(days=2), return_at=at(days=1))

    response = customer_client(make_user()).post(QUOTES, body, format="json")

    assert response.status_code == 422
    assert error_code(response) == "invalid_return_time"


# --- Searching: start, retries and the rider-busy rule (D7, §3.1) --------------------------------


def later(**ahead: int) -> Any:
    """The clock moved on from NOW."""
    return freeze_time(NOW + timedelta(**ahead))


def booked_ride(client: Any | None = None) -> Ride:
    """A cab trip booked for two hours from NOW."""
    booking(client or customer_client(make_user()), "later", hours=2)
    return Ride.objects.get(state=RideState.BOOKED)


def last_move(ride: Ride) -> RideTransition:
    return ride.transitions.order_by("-at", "-id").first() or pytest.fail("no history")


def retries(ride: Ride) -> int:
    return ride.transitions.filter(reason=BOOKED_RETRY).count()


def test_a_booked_trip_starts_searching_an_hour_before_pickup() -> None:
    ride = booked_ride()

    with later(minutes=59):
        assert start_booked_rides() == 0
    ride.refresh_from_db()
    assert ride.state == RideState.BOOKED

    with later(minutes=60):
        assert start_booked_rides() == 1
    ride.refresh_from_db()
    assert ride.state == RideState.SEARCHING
    move = last_move(ride)
    assert (move.from_state, move.to_state) == (RideState.BOOKED, RideState.SEARCHING)
    assert (move.actor_kind, move.actor) == (ActorKind.SYSTEM, None)


def test_starting_twice_starts_the_search_once() -> None:
    ride = booked_ride()

    with later(minutes=60):
        start_booked_rides()
        assert start_booked_rides() == 0

    assert ride.transitions.filter(to_state=RideState.SEARCHING).count() == 1


def test_a_rider_on_another_ride_waits_and_then_is_told_no_captain() -> None:
    client = customer_client(make_user())
    ride = booked_ride(client)
    booking(client, "now")

    with later(minutes=60):
        assert start_booked_rides() == 0
    with later(minutes=104):
        assert start_booked_rides() == 0
    ride.refresh_from_db()
    assert ride.state == RideState.BOOKED

    with later(minutes=105):  # pickup - 15 minutes
        start_booked_rides()
    ride.refresh_from_db()
    assert ride.state == RideState.NO_CAPTAIN_FOUND
    assert ride.no_captain_found_at is not None
    assert last_move(ride).reason == RIDER_BUSY


def test_a_cancelled_booking_never_starts() -> None:
    client = customer_client(make_user())
    ride = booked_ride(client)
    client.post(f"{RIDES}{ride.id}/cancel/", {"reason": "CHANGED_MIND"}, format="json")

    with later(minutes=60):
        assert start_booked_rides() == 0

    ride.refresh_from_db()
    assert ride.state == RideState.CANCELLED


@pytest.mark.usefixtures("ride_redis")
def test_no_captain_means_another_search_in_three_minutes_not_at_the_next_sweep() -> None:
    ride = booked_ride()
    with later(minutes=60):
        start_booked_rides()
        ride = dispatch(ride)

    assert (ride.state, ride.dispatch_round) == (RideState.SEARCHING, 0)
    assert retries(ride) == 1

    with later(minutes=62, seconds=59):
        assert redrive_dispatch() == 0
    assert retries(ride) == 1

    with later(minutes=63, seconds=1):
        assert redrive_dispatch() == 1
    assert retries(ride) == 2


@pytest.mark.usefixtures("ride_redis")
def test_from_fifteen_minutes_before_pickup_no_captain_ends_the_trip() -> None:
    ride = booked_ride()
    with later(minutes=60):
        start_booked_rides()

    with later(minutes=105):
        ride = dispatch(ride)

    assert ride.state == RideState.NO_CAPTAIN_FOUND
    assert retries(ride) == 0


@pytest.mark.usefixtures("ride_redis")
def test_a_captain_nearby_gets_the_booked_trip_and_again_after_a_retry(town: ServiceArea) -> None:
    ride = booked_ride()
    with later(minutes=60):
        start_booked_rides()
        ravi = captain(town, km=0.5, vehicle="CAB")
        ride = dispatch(ride)
        assert offered(ride) == [ravi.id]

    # Ravi lets it expire; the other rounds have nobody else, so the search retries.
    with later(minutes=60, seconds=16):
        ride = dispatch(ride, round_no=2)
    assert (ride.dispatch_round, retries(ride)) == (0, 1)

    with later(minutes=63, seconds=16):
        ride = dispatch(ride)
    assert offered(ride) == [ravi.id]


@pytest.mark.usefixtures("ride_redis")
def test_a_ride_for_now_still_ends_after_its_last_round() -> None:
    booking(customer_client(make_user()), "now")

    ride = dispatch(Ride.objects.get())

    assert ride.state == RideState.NO_CAPTAIN_FOUND
    assert retries(ride) == 0


# --- Waiting at the pickup counts from the booked time (D8) ---------------------------------------


@pytest.mark.parametrize(
    ("start_after_pickup_min", "waiting_paise"),
    [(-5, 0), (2, 0), (5, 200)],
)
def test_free_waiting_starts_at_the_booked_pickup_time(
    start_after_pickup_min: int, waiting_paise: int
) -> None:
    """The cab card gives 3 free minutes, then 1 rupee a started minute."""
    ride = booked_ride()
    # The captain is there 10 minutes early.
    ravi = arrived_captain(ride, at=NOW + timedelta(minutes=110))

    with later(minutes=120 + start_after_pickup_min):
        ride, refused = engine.start_trip(
            partner=ravi, ride_id=ride.id, otp=engine.ride_otp(ride.id)
        )

    assert refused is None
    assert ride.waiting_paise == waiting_paise

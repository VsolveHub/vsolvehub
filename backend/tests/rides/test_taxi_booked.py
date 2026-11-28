"""Taxi book for later: pickup time limits, booking, the three-trip limit and cancel (D6-D9)."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper

from apps.foundation.models import OutboxEvent
from apps.locations.models import ServiceArea
from apps.rides.engine import RIDE_REQUESTED
from apps.rides.models import ActorKind, FareQuote, Ride, RideKind, RideState
from tests.rides.helpers import customer_client, make_user, operations_client
from tests.rides.parcel_world import QUOTE_BODY, QUOTES, RIDES, make_card, pickup_in, served_area
from tests.rides.ride_world import book, error_code
from tests.rides.taxi_world import outstation_body, outstation_card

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

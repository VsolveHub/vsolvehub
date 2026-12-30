"""Taxi on the API: what riders and captains see of a rental or a booked trip (Taxi brief §4.4)."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.locations.models import ServiceArea
from apps.rides import engine
from apps.rides.engine import start_booked_rides
from apps.rides.models import FareQuote, Ride, RideTrackPoint
from tests.rides.helpers import customer_client, make_user, partner_client
from tests.rides.parcel_world import QUOTE_BODY, QUOTES, make_card, pickup_in, served_area
from tests.rides.ride_world import book, captain, dispatch
from tests.rides.taxi_world import arrived_captain, rental_body, rental_card

pytestmark = pytest.mark.django_db

RIDES = "/api/v1/rides/"
#: 10:00 in Hyderabad on 1 December 2026.
START = datetime(2026, 12, 1, 4, 30, tzinfo=UTC)
#: One km north, in degrees of latitude.
KM_NORTH = Decimal("0.008993")


@pytest.fixture(autouse=True)
def _fake_routing(settings: SettingsWrapper) -> None:
    settings.RIDES_ROUTING_PROVIDER = "fake"


@pytest.fixture
def area(monkeypatch: pytest.MonkeyPatch) -> ServiceArea:
    pickup_in(monkeypatch)
    return served_area()


def parse(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def at(**ahead: int) -> str:
    return (START + timedelta(**ahead)).isoformat()


def book_later(client: Any, **ahead: int) -> None:
    """Quote a cab for a pickup `ahead` of START, and book it."""
    body = {**QUOTE_BODY, "pickup_at": at(**ahead)}
    quote_id = client.post(QUOTES, body, format="json").json()["quotes"][0]["id"]
    book(client, FareQuote.objects.get(id=quote_id), key=f"later-{sorted(ahead.items())}")


def trip(body: dict[str, Any]) -> tuple[Ride, Any, APIClient]:
    """Book `body` now and start it with an arrived captain at START. (ride, captain, rider)."""
    client = customer_client(make_user())
    with freeze_time(START):
        quote_id = client.post(QUOTES, body, format="json").json()["quotes"][0]["id"]
        book(client, FareQuote.objects.get(id=quote_id))
        ride = Ride.objects.get()
        ravi = arrived_captain(ride, at=START)
        ride, _ = engine.start_trip(partner=ravi, ride_id=ride.id, otp=engine.ride_otp(ride.id))
    return ride, ravi, client


def drive(ride: Ride, km: list[float], *, after_s: int = 0) -> None:
    """GPS points `km` north of the start, one a minute from `after_s` seconds into the trip."""
    for minute, distance in enumerate(km):
        RideTrackPoint.objects.create(
            ride=ride,
            latitude=Decimal("17.000000") + KM_NORTH * Decimal(str(distance)),
            longitude=Decimal("78.000000"),
            accuracy_m=10,
            captured_at=START + timedelta(seconds=after_s + 60 * minute),
        )


def end(ride: Ride, ravi: Any, **length: int) -> Ride:
    with freeze_time(START + timedelta(**length)):
        return engine.complete_trip(partner=ravi, ride_id=ride.id)


def view(client: APIClient, ride: Ride) -> dict[str, Any]:
    return dict(client.get(f"{RIDES}{ride.id}/").json())


# --- A rental on the rider's ride ---------------------------------------------------------------


def test_a_rental_has_no_destination_and_one_package_line(area: ServiceArea) -> None:
    rental_card(area)
    ride, _, client = trip(rental_body(4))

    body = view(client, ride)

    assert body["drop"] == {"latitude": None, "longitude": None, "address": ""}
    assert body["fare_lines"] == [{"code": "PACKAGE", "text": "4 h package", "amount_paise": 84900}]
    assert (body["rental_hours"], body["round_trip"], body["return_at"]) == (4, False, None)


def test_rental_usage_shows_in_trip_and_is_null_after(area: ServiceArea) -> None:
    rental_card(area)
    ride, ravi, client = trip(rental_body(4))
    drive(ride, [0.0, 5.5])

    with freeze_time(START + timedelta(minutes=90)):
        during = view(client, ride)
    card = ride.quote.rate_card
    assert during["rental"] == {
        "hours": 4,
        "included_km": 40,
        "used_minutes": 90,
        "used_km": 5,
        "extra_km_paise": card.per_km_paise,
        "extra_minute_paise": card.per_minute_paise,
    }

    ride = end(ride, ravi, hours=2)
    assert view(client, ride)["rental"] is None


def test_the_bill_lines_add_up_to_the_final_fare(area: ServiceArea) -> None:
    rental_card(area)
    ride, ravi, client = trip(rental_body(4))
    drive(ride, [float(km) for km in range(46)] + [45.5])

    ride = end(ride, ravi, hours=4, minutes=10, seconds=30)

    body = view(client, ride)
    # 45 km against 40 included: 5 extra at 12 rupees; 11 started minutes at 2 rupees.
    assert [line["code"] for line in body["fare_lines"]] == ["PACKAGE", "EXTRA_KM", "EXTRA_TIME"]
    assert sum(line["amount_paise"] for line in body["fare_lines"]) == body["final_fare_paise"]
    assert body["final_fare_paise"] == 84900 + 5 * 1200 + 11 * 200


# --- Booked trips ---------------------------------------------------------------------------------


def test_a_booked_ride_shows_its_pickup_time_and_when_the_search_starts(area: ServiceArea) -> None:
    make_card(area, "CAB")
    client = customer_client(make_user())
    with freeze_time(START):
        book_later(client, hours=2)
    ride = Ride.objects.get()

    body = view(client, ride)

    assert (body["state"], parse(body["pickup_at"])) == ("BOOKED", START + timedelta(hours=2))
    assert parse(body["search_starts_at"]) == START + timedelta(hours=1)


def test_the_booked_list_is_my_booked_trips_soonest_first(area: ServiceArea) -> None:
    make_card(area, "CAB")
    client = customer_client(make_user())
    other = customer_client(make_user())
    with freeze_time(START):
        book_later(client, hours=3)
        book_later(client, hours=2)
        book_later(other, hours=1)

    response = client.get(f"{RIDES}booked/")

    assert response.status_code == 200
    results = response.json()["results"]
    assert [parse(row["pickup_at"]) for row in results] == [
        START + timedelta(hours=2),
        START + timedelta(hours=3),
    ]
    assert {row["state"] for row in results} == {"BOOKED"}


def test_the_booked_list_needs_sign_in() -> None:
    response = APIClient().get(f"{RIDES}booked/")

    assert response.status_code in (401, 403)


@pytest.mark.usefixtures("ride_redis")
def test_a_captain_offer_for_a_booked_trip_carries_its_booked_fields(area: ServiceArea) -> None:
    make_card(area, "CAB")
    client = customer_client(make_user())
    with freeze_time(START):
        book_later(client, hours=2)
    ride = Ride.objects.get()

    with freeze_time(START + timedelta(hours=1)):
        start_booked_rides()
        ravi = captain(area, km=0.5, vehicle="CAB")
        dispatch(ride)
        offer = (
            partner_client(ravi.user).get("/api/v1/partner/rides/offers/current/").json()["offer"]
        )

    assert offer is not None
    assert parse(offer["pickup_at"]) == START + timedelta(hours=2)
    assert (offer["rental_hours"], offer["round_trip"], offer["return_at"]) == (None, False, None)


# --- Earnings -------------------------------------------------------------------------------------


def test_a_finished_rental_counts_its_extras_in_earnings(area: ServiceArea) -> None:
    rental_card(area)
    ride, ravi, _ = trip(rental_body(4))
    drive(ride, [float(km) for km in range(46)] + [45.5])
    end(ride, ravi, hours=4, minutes=10, seconds=30)

    with freeze_time(START + timedelta(hours=5)):
        earned = (
            partner_client(ravi.user).get("/api/v1/partner/rides/earnings/?period=today").json()
        )

    assert earned["rides"] == 1
    assert earned["earned_paise"] == 84900 + 5 * 1200 + 11 * 200

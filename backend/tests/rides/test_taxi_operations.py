"""Taxi for Operations: rental and outstation rate cards (Taxi brief §4.4, §7)."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from freezegun import freeze_time
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.locations.models import ServiceArea
from apps.partners.models import PartnerApplication, PartnerProfile
from apps.rides.models import TAXI_RATE_FIELDS, CaptainVehicle, FareQuote, Ride, RideRateCard
from apps.rides.services import update_rate_card
from tests.rides.helpers import (
    customer_client,
    make_user,
    operations_client,
    partner_client,
    ready_captain,
    set_status,
)
from tests.rides.parcel_world import QUOTE_BODY, QUOTES, make_card, pickup_in, served_area
from tests.rides.ride_world import book, error_code
from tests.rides.taxi_world import outstation_card, rental_card

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("build", [rental_card, outstation_card])
def test_a_price_edit_keeps_the_rental_and_round_trip_prices(
    build: Callable[..., RideRateCard],
) -> None:
    """Regression: the new version used to drop them, and the database refused it (500)."""
    old = build(served_area(), "SUV")

    new = update_rate_card(
        card=old, updated_by=make_user("Ops"), rates={"per_km_paise": 1300}, deactivate=False
    )

    assert (new.version, new.per_km_paise, new.is_active) == (2, 1300, True)
    assert {name: getattr(new, name) for name in TAXI_RATE_FIELDS} == {
        name: getattr(old, name) for name in TAXI_RATE_FIELDS
    }
    assert not RideRateCard.objects.get(pk=old.pk).is_active


# --- Rate cards through the API (Taxi brief §4.1, §4.4, D3) -------------------------------------

CARDS = "/api/v1/operations/rides/rate-cards/"
RIDE_BODY: dict[str, Any] = {
    "kind": "RIDE",
    "base_fare_paise": 2000,
    "included_distance_m": 1000,
    "per_km_paise": 800,
    "per_minute_paise": 100,
    "minimum_fare_paise": 3000,
    "free_waiting_minutes": 3,
    "waiting_per_minute_paise": 100,
}
RENTAL_BODY: dict[str, Any] = {
    "kind": "RENTAL",
    "per_km_paise": 1200,
    "per_minute_paise": 200,
    "free_waiting_minutes": 3,
    "waiting_per_minute_paise": 100,
    "rental_2h_paise": 44900,
    "rental_4h_paise": 84900,
}
OUTSTATION_BODY: dict[str, Any] = {
    "kind": "OUTSTATION",
    "per_km_paise": 1500,
    "minimum_fare_paise": 60000,
    "free_waiting_minutes": 3,
    "waiting_per_minute_paise": 100,
    "round_trip_per_km_paise": 1200,
    "round_trip_min_km_per_day": 250,
}


def ops() -> APIClient:
    return operations_client(make_user("Ops Person"))


def create(body: dict[str, Any], vehicle: str = "CAB") -> Any:
    area = served_area()
    payload = {"service_area_id": str(area.id), "vehicle_type": vehicle, **body}
    return ops().post(CARDS, payload, format="json")


@pytest.mark.parametrize("body", [RENTAL_BODY, OUTSTATION_BODY])
def test_operations_creates_rental_and_outstation_cards(body: dict[str, Any]) -> None:
    response = create(body)

    assert response.status_code == 201, response.json()
    card = response.json()
    assert (card["base_fare_paise"], card["included_distance_m"]) == (0, 0)
    assert {name: card[name] for name in body} == body


def test_a_rental_card_needs_at_least_one_package() -> None:
    body = {k: v for k, v in RENTAL_BODY.items() if not k.startswith("rental_")}

    response = create(body)

    assert response.status_code == 400
    assert "rental_2h_paise" in str(response.json())


def test_an_outstation_card_needs_its_round_trip_fields() -> None:
    body = {k: v for k, v in OUTSTATION_BODY.items() if k != "round_trip_min_km_per_day"}

    response = create(body)

    assert response.status_code == 400
    assert "round_trip_min_km_per_day" in str(response.json())


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({**RENTAL_BODY, "base_fare_paise": 100}, "base_fare_paise"),
        ({**RIDE_BODY, "rental_2h_paise": 44900}, "rental_2h_paise"),
        ({**OUTSTATION_BODY, "rental_4h_paise": 1}, "rental_4h_paise"),
    ],
)
def test_a_card_refuses_another_kinds_fields(body: dict[str, Any], field: str) -> None:
    response = create(body)

    assert response.status_code == 400
    assert field in str(response.json())
    assert not RideRateCard.objects.exists()


@pytest.mark.parametrize(
    ("body", "vehicle"), [(RIDE_BODY, "TEMPO"), (OUTSTATION_BODY, "EV_CAB"), (RENTAL_BODY, "BIKE")]
)
def test_a_vehicle_the_kind_does_not_offer_is_refused(body: dict[str, Any], vehicle: str) -> None:
    response = create(body, vehicle)

    assert response.status_code == 409
    assert error_code(response) == "vehicle_not_allowed_for_kind"


@pytest.mark.parametrize(
    ("build", "field"),
    [(rental_card, "round_trip_per_km_paise"), (outstation_card, "rental_4h_paise")],
)
def test_an_edit_refuses_another_kinds_fields(
    build: Callable[..., RideRateCard], field: str
) -> None:
    card = build(served_area())

    response = ops().patch(f"{CARDS}{card.id}/", {field: 1300}, format="json")

    assert response.status_code == 400
    card.refresh_from_db()
    assert card.is_active


# --- The Booked filter on the rides list ----------------------------------------------------------

OPS_RIDES = "/api/v1/operations/rides/"
#: 10:00 in Hyderabad on 1 December 2026.
NOW = datetime(2026, 12, 1, 4, 30, tzinfo=UTC)


@pytest.fixture
def town(settings: SettingsWrapper, monkeypatch: pytest.MonkeyPatch) -> ServiceArea:
    settings.RIDES_ROUTING_PROVIDER = "fake"
    pickup_in(monkeypatch)
    area = served_area()
    make_card(area, "CAB")
    return area


def ride_for(client: APIClient, key: str, **ahead: int) -> Ride:
    """Quote a cab and book it: for later when `ahead` is given, otherwise now."""
    extra = {"pickup_at": (NOW + timedelta(**ahead)).isoformat()} if ahead else {}
    quote_id = client.post(QUOTES, {**QUOTE_BODY, **extra}, format="json").json()["quotes"][0]["id"]
    return Ride.objects.get(id=book(client, FareQuote.objects.get(id=quote_id), key).json()["id"])


@pytest.mark.usefixtures("town")
def test_the_booked_filter_lists_trips_booked_for_later() -> None:
    priya = customer_client(make_user())
    with freeze_time(NOW):
        booked = ride_for(priya, "later-2", hours=2)
        searching = ride_for(priya, "later-3", hours=3)
        ride_now = ride_for(customer_client(make_user()), "now")
    Ride.objects.filter(pk=searching.pk).update(state="SEARCHING")

    response = ops().get(f"{OPS_RIDES}?booked=true")

    assert response.status_code == 200
    rows = response.json()["results"]
    assert {row["id"] for row in rows} == {str(booked.id), str(searching.id)}
    assert all(row["pickup_at"] is not None for row in rows)
    assert str(ride_now.id) not in {row["id"] for row in rows}


@pytest.mark.parametrize("kind", ["RENTAL", "OUTSTATION"])
def test_the_kind_filter_takes_the_taxi_kinds(kind: str) -> None:
    assert ops().get(f"{OPS_RIDES}?kind={kind}").status_code == 200


# --- Changing a captain's vehicle type before approval (D4) ------------------------------------


def captain_whose_application_is(status: str) -> PartnerProfile:
    user, _ = ready_captain("Vehicle Captain")
    partner = PartnerProfile.objects.get(user=user)
    set_status(PartnerApplication.objects.get(partner=partner), status)
    return partner


def vehicle_url(partner_id: Any) -> str:
    return f"{OPS_RIDES}captains/{partner_id}/vehicle/"


@pytest.mark.parametrize(
    "status",
    [PartnerApplication.Status.SUBMITTED, PartnerApplication.Status.UNDER_REVIEW],
)
def test_operations_changes_the_vehicle_type_during_review(status: str) -> None:
    ravi = captain_whose_application_is(status)

    response = ops().patch(vehicle_url(ravi.id), {"vehicle_type": "PREMIUM"}, format="json")

    assert response.status_code == 200, response.json()
    assert response.json()["vehicle_type"] == "PREMIUM"
    assert CaptainVehicle.objects.get(partner=ravi).vehicle_type == "PREMIUM"


def test_the_vehicle_type_is_locked_once_approved() -> None:
    ravi = captain_whose_application_is(PartnerApplication.Status.APPROVED)
    before = CaptainVehicle.objects.get(partner=ravi).vehicle_type

    response = ops().patch(vehicle_url(ravi.id), {"vehicle_type": "PREMIUM"}, format="json")

    assert response.status_code == 409
    assert error_code(response) == "vehicle_locked"
    assert CaptainVehicle.objects.get(partner=ravi).vehicle_type == before


def test_an_unknown_captain_is_not_found() -> None:
    response = ops().patch(
        vehicle_url("00000000-0000-0000-0000-000000000000"), {"vehicle_type": "SUV"}, format="json"
    )

    assert response.status_code == 404


def test_only_operations_can_change_a_vehicle_type() -> None:
    ravi = captain_whose_application_is(PartnerApplication.Status.UNDER_REVIEW)
    body = {"vehicle_type": "SUV"}

    for client in (customer_client(make_user()), partner_client(ravi.user)):
        assert client.patch(vehicle_url(ravi.id), body, format="json").status_code == 403

"""Recent drop places for the Where To screen (Taxi brief §5.1, RECENT)."""

from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.identity.models import User
from apps.locations.models import ServiceArea
from apps.rides.models import Ride, RideState
from tests.rides.helpers import customer_client, make_user, start_application
from tests.rides.ride_world import make_area, new_ride

pytestmark = pytest.mark.django_db

RECENT = "/api/v1/rides/recent-places/"

_order = iter(range(1000))


def ride_to(
    rider: User, area: ServiceArea, label: str, *, state: str = RideState.COMPLETED
) -> Ride:
    """A finished ride of `rider` to `label`, each one newer than the last."""
    ride = new_ride(rider, area)
    captain = start_application(make_user("Ravi Captain")).partner
    changes: dict[str, Any] = {
        "drop_label": label,
        "drop_latitude": Decimal("17.450000"),
        "drop_longitude": Decimal("78.380000"),
        "created_at": timezone.now() + timedelta(minutes=next(_order)),
    }
    if state == RideState.COMPLETED:
        changes |= {
            "state": state,
            "captain": captain,
            "final_fare_paise": ride.fare_paise,
            "completed_at": timezone.now(),
        }
    else:
        changes |= {"state": state}
    Ride.objects.filter(id=ride.id).update(**changes)
    return ride


def labels(client: APIClient) -> list[str]:
    response = client.get(RECENT)
    assert response.status_code == 200
    return [place["label"] for place in response.json()["results"]]


def test_lists_drop_places_newest_first_with_coordinates() -> None:
    rider, area = make_user(), make_area()
    ride_to(rider, area, "Hitec City")
    ride_to(rider, area, "Charminar")

    response = customer_client(rider).get(RECENT)

    assert response.status_code == 200
    assert response.json()["results"] == [
        {"label": "Charminar", "latitude": "17.450000", "longitude": "78.380000"},
        {"label": "Hitec City", "latitude": "17.450000", "longitude": "78.380000"},
    ]


def test_a_place_visited_twice_shows_once() -> None:
    rider, area = make_user(), make_area()
    ride_to(rider, area, "Hitec City")
    ride_to(rider, area, "Charminar")
    ride_to(rider, area, "hitec city ")

    assert labels(customer_client(rider)) == ["hitec city ", "Charminar"]


def test_shows_at_most_five_places() -> None:
    rider, area = make_user(), make_area()
    for n in range(7):
        ride_to(rider, area, f"Place {n}")

    assert labels(customer_client(rider)) == [f"Place {n}" for n in (6, 5, 4, 3, 2)]


def test_rides_that_did_not_finish_are_left_out() -> None:
    rider, area = make_user(), make_area()
    ride_to(rider, area, "Hitec City")
    ride_to(rider, area, "Never reached", state=RideState.NO_CAPTAIN_FOUND)

    assert labels(customer_client(rider)) == ["Hitec City"]


def test_another_riders_places_are_never_shown() -> None:
    area = make_area()
    ride_to(make_user("Someone Else"), area, "Their home")

    assert labels(customer_client(make_user())) == []


def test_a_new_rider_gets_an_empty_list() -> None:
    assert labels(customer_client(make_user())) == []


def test_signed_out_is_refused() -> None:
    assert APIClient().get(RECENT).status_code == 403


def test_two_different_pins_with_the_same_label_both_show() -> None:
    rider, area = make_user(), make_area()
    first = ride_to(rider, area, "Pinned location")
    Ride.objects.filter(id=first.id).update(drop_latitude=Decimal("17.500000"))
    ride_to(rider, area, "Pinned location")

    assert labels(customer_client(rider)) == ["Pinned location", "Pinned location"]

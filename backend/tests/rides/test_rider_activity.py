"""The rider's Activity list and trip detail: captain, vehicle, route and plate (D6, D7)."""

from typing import Any

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.identity.models import User
from apps.locations.models import ServiceArea
from apps.partners.models import PartnerProfile
from apps.rides import engine
from apps.rides.models import CaptainVehicle, Ride, RideOffer, RideRating, RideState
from tests.rides.helpers import customer_client, make_user
from tests.rides.ride_world import RIDES, captain, dispatch, make_area, new_ride

pytestmark = [pytest.mark.django_db, pytest.mark.usefixtures("ride_redis")]


@pytest.fixture
def area() -> ServiceArea:
    return make_area()


@pytest.fixture
def rider() -> User:
    return make_user("Priya Rider")


def assigned(rider: User, area: ServiceArea, partner: PartnerProfile | None = None) -> Ride:
    partner = partner or captain(area, km=1)
    ride = dispatch(new_ride(rider, area))
    engine.accept_offer(
        partner=partner, offer_id=RideOffer.objects.get(ride=ride, captain=partner).id
    )
    ride.refresh_from_db()
    return ride


def finish(ride: Ride) -> Ride:
    Ride.objects.filter(id=ride.id).update(
        state=RideState.COMPLETED, final_fare_paise=ride.fare_paise, completed_at=timezone.now()
    )
    ride.refresh_from_db()
    return ride


def rows(rider: User, url: str = RIDES) -> list[dict[str, Any]]:
    response = customer_client(rider).get(url)
    assert response.status_code == 200
    return list(response.json()["results"])


def test_a_past_ride_shows_the_captain_the_vehicle_and_the_route(
    rider: User, area: ServiceArea
) -> None:
    ravi = captain(area, km=1)
    ride = finish(assigned(rider, area, ravi))
    RideRating.objects.create(ride=ride, rater_kind="RIDER", stars=4)
    plate = CaptainVehicle.objects.get(partner=ravi).registration_number

    [row] = rows(rider)

    assert row["captain"] == {
        "name": ravi.display_name,
        "photo_url": None,
        "vehicle": {
            "vehicle_type": "BIKE",
            "make_model": "Honda Shine",
            "colour": "Black",
            "plate_last4": plate[-4:],
        },
    }
    assert plate not in str(row)
    assert (row["my_rating"], row["distance_m"], row["duration_s"]) == (4, 4200, 900)
    assert row["route_polyline"] == "abc"


def test_a_ride_without_a_captain_has_none_and_no_rating(rider: User, area: ServiceArea) -> None:
    new_ride(rider, area)

    [row] = rows(rider)

    assert (row["captain"], row["my_rating"]) == (None, None)


def test_a_booked_trip_has_the_same_fields(rider: User, area: ServiceArea) -> None:
    new_ride(rider, area)
    Ride.objects.update(state=RideState.BOOKED, pickup_at=timezone.now())

    [row] = rows(rider, f"{RIDES}booked/")

    assert row["captain"] is None
    assert row["route_polyline"] == "abc"


def test_the_list_never_shows_another_riders_rides(rider: User, area: ServiceArea) -> None:
    new_ride(make_user("Someone Else"), area)

    assert rows(rider) == []


def test_the_full_plate_shows_only_while_the_ride_is_live(rider: User, area: ServiceArea) -> None:
    ravi = captain(area, km=1)
    ride = assigned(rider, area, ravi)
    plate = CaptainVehicle.objects.get(partner=ravi).registration_number
    client = customer_client(rider)

    live = client.get(f"{RIDES}{ride.id}/").json()
    assert live["captain"]["vehicle"]["registration_number"] == plate

    finish(ride)
    done = client.get(f"{RIDES}{ride.id}/").json()
    assert done["captain"]["vehicle"]["registration_number"] == plate[-4:]
    assert done["captain"]["name"] == ravi.display_name


def test_a_longer_list_costs_no_more_queries(rider: User, area: ServiceArea) -> None:
    client = customer_client(rider)
    finish(assigned(rider, area))
    with CaptureQueriesContext(connection) as one:
        client.get(RIDES)

    # Each new captain is nearer than the last, so the offer always reaches them.
    for km in (0.8, 0.6, 0.4):
        finish(assigned(rider, area, captain(area, km=km)))
    with CaptureQueriesContext(connection) as four:
        client.get(RIDES)

    assert len(four) == len(one)

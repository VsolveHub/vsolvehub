"""Posting, changing and cancelling a ride (D7 to D14)."""

from datetime import date, datetime, timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.partners.models import PartnerDocument
from apps.shared_trips.models import SharedAlert, SharedCar, SharedRide, SharedRoute, SharedStop
from apps.shared_trips.setup import save_route
from tests.rides.helpers import make_user
from tests.shared_trips.world import (
    DRIVER,
    HYDERABAD,
    KODAD,
    ME,
    SURYAPET,
    VIJAYAWADA,
    Driver,
    Rider,
    book,
    booking_now,
    code_of,
    key,
    make_driver,
    post_ride,
    reserve,
    ride_body,
    ride_now,
    status_of,
)

pytestmark = pytest.mark.django_db


def plan(driver: Driver, leaves: datetime, **changes: Any) -> Any:
    body = {
        "start": HYDERABAD,
        "end": VIJAYAWADA,
        "stops": [SURYAPET],
        "departs_at": leaves.isoformat(),
        **changes,
    }
    return driver.api.post(f"{DRIVER}/plan/", body, format="json")


def listed_route(*, active: bool = True) -> SharedRoute:
    towns = [(HYDERABAD, 0), (SURYAPET, 134), (KODAD, 177), (VIJAYAWADA, 275)]
    return save_route(
        operator=make_user("Ops"),
        route_id=None,
        road_name="NH 65",
        is_active=active,
        stops=[{**town, "km_from_start": km} for town, km in towns],
    )


class TestPlanning:
    def test_stops_come_back_in_road_order_with_times_and_fares(
        self, driver: Driver, leaves: datetime
    ) -> None:
        found = plan(driver, leaves, stops=[KODAD, SURYAPET]).json()

        assert [s["town"] for s in found["stops"]] == [
            "Hyderabad",
            "Suryapet",
            "Kodad",
            "Vijayawada",
        ]
        prices = [s["price_paise"] for s in found["stops"]]
        times = [s["planned_at"] for s in found["stops"]]
        assert prices[0] == 0 and prices == sorted(set(prices))
        assert times == sorted(set(times))
        assert found["problem"] is None
        assert SharedRide.objects.count() == 0

    def test_towns_operations_listed_are_suggested_until_added(
        self, driver: Driver, leaves: datetime
    ) -> None:
        listed_route()

        found = plan(driver, leaves, stops=[SURYAPET]).json()

        assert [town["town"] for town in found["suggestions"]] == ["Kodad"]

    def test_a_fare_over_the_limit_is_a_problem_the_driver_can_fix(
        self, driver: Driver, leaves: datetime
    ) -> None:
        found = plan(driver, leaves, end={**VIJAYAWADA, "price_paise": 500_000}).json()

        assert found["problem"]["code"] == "shared_fare_too_high"

    def test_a_short_journey_is_refused(self, driver: Driver, leaves: datetime) -> None:
        near = {**HYDERABAD, "town": "Hayathnagar", "longitude": "78.650000"}

        assert code_of(plan(driver, leaves, end=near, stops=[])) == (409, "shared_trip_too_short")

    def test_it_counts_people_waiting_for_that_day(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        alert(rider, leaves.date())

        assert plan(driver, leaves).json()["waiting_people"] == 1


def alert(rider: Rider, day: date, **changes: Any) -> Any:
    return rider.api.post(
        f"{ME}/alerts/",
        {
            "from_town": "Hyderabad",
            "from_latitude": HYDERABAD["latitude"],
            "from_longitude": HYDERABAD["longitude"],
            "to_town": "Vijayawada",
            "to_latitude": VIJAYAWADA["latitude"],
            "to_longitude": VIJAYAWADA["longitude"],
            "travel_on": day.isoformat(),
            **changes,
        },
        format="json",
    )


class TestPublishing:
    def test_a_ride_keeps_the_car_and_the_drivers_own_stops(
        self, driver: Driver, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)

        assert ride["status"] == "OPEN"
        assert ride["car_name"] == "Honda City"
        assert [s["town"] for s in ride["stops"]] == ["Hyderabad", "Suryapet", "Vijayawada"]
        assert ride["code"].startswith("SR")
        assert {part["seats_left"] for part in ride["sections"]} == {3}

    def test_the_same_key_posts_one_ride(self, driver: Driver, leaves: datetime) -> None:
        once = key()
        for _ in range(2):
            sent = driver.api.post(f"{DRIVER}/rides/", ride_body(leaves), format="json", **once)
            assert sent.status_code == 201

        assert SharedRide.objects.count() == 1

    def test_two_rides_at_the_same_time_are_refused(self, driver: Driver, leaves: datetime) -> None:
        post_ride(driver, leaves)

        again = driver.api.post(
            f"{DRIVER}/rides/", ride_body(leaves + timedelta(hours=1)), format="json", **key()
        )

        assert code_of(again) == (409, "shared_ride_clash")

    @pytest.mark.parametrize(
        ("change", "code"),
        [
            ({"seats_offered": 5}, "shared_seats_not_in_car"),
            ({"women_only": True}, "shared_women_only_not_verified"),
        ],
    )
    def test_what_a_ride_may_offer(
        self, driver: Driver, leaves: datetime, change: dict[str, Any], code: str
    ) -> None:
        sent = driver.api.post(
            f"{DRIVER}/rides/", ride_body(leaves, **change), format="json", **key()
        )

        assert code_of(sent) == (409, code)

    def test_too_soon_and_too_far_are_refused(self, driver: Driver, leaves: datetime) -> None:
        for at, code in (
            (timezone.now() + timedelta(minutes=10), "shared_departure_too_soon"),
            (leaves + timedelta(days=60), "shared_departure_too_far"),
        ):
            sent = driver.api.post(f"{DRIVER}/rides/", ride_body(at), format="json", **key())
            assert code_of(sent) == (409, code)

    def test_a_paper_that_ends_before_the_trip_stops_it(
        self, driver: Driver, leaves: datetime
    ) -> None:
        PartnerDocument.objects.filter(
            application__partner=driver.partner, kind="VEHICLE_INSURANCE"
        ).update(expires_on=leaves.date() - timedelta(days=1))

        sent = driver.api.post(f"{DRIVER}/rides/", ride_body(leaves), format="json", **key())

        assert code_of(sent) == (409, "shared_papers_expired")

    def test_a_route_operations_paused_is_refused_both_ways(
        self, driver: Driver, leaves: datetime
    ) -> None:
        listed_route(active=False)

        for start, end in ((HYDERABAD, VIJAYAWADA), (VIJAYAWADA, HYDERABAD)):
            body = ride_body(leaves, start=start, end=end, stops=[])
            sent = driver.api.post(f"{DRIVER}/rides/", body, format="json", **key())
            assert code_of(sent) == (409, "shared_route_closed")

    def test_people_with_an_alert_hear_about_it(
        self,
        driver: Driver,
        rider: Rider,
        leaves: datetime,
    ) -> None:
        from apps.notifications.models import NotificationIntent  # noqa: PLC0415

        assert alert(rider, leaves.date()).status_code == 201
        post_ride(driver, leaves)

        sent = NotificationIntent.objects.filter(template_code="shared_alert_matched")
        assert [n.recipient_id for n in sent] == [rider.user.pk]
        assert SharedAlert.objects.count() == 1

    def test_not_open_until_operations_saves_the_rules(self, leaves: datetime) -> None:
        from apps.shared_trips.models import SharedTripRules  # noqa: PLC0415

        driver = make_driver()
        SharedTripRules.objects.update(is_active=False)

        sent = driver.api.post(f"{DRIVER}/rides/", ride_body(leaves), format="json", **key())

        assert code_of(sent) == (403, "shared_trips_not_open")


def edit(driver: Driver, ride: dict[str, Any], leaves: datetime, **changes: Any) -> Any:
    """What the edit screen sends: the stops as they are, with their ids."""

    def shown(stop: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": stop["id"],
            "town": stop["town"],
            "meeting_point": stop["meeting_point"],
            "latitude": f"{stop['latitude']:.6f}",
            "longitude": f"{stop['longitude']:.6f}",
            "use": stop["use"],
            "planned_at": stop["planned_at"],
            "price_paise": stop["price_paise"] or None,
        }

    rows = [shown(stop) for stop in ride["stops"]]
    rows[0].pop("planned_at")
    body = {
        "start": rows[0],
        "end": rows[-1],
        "stops": rows[1:-1],
        "departs_at": leaves.isoformat(),
        "seats_offered": ride["seats_offered"],
        **changes,
    }
    return driver.api.put(f"{DRIVER}/rides/{ride['id']}/", body, format="json")


class TestChanging:
    def test_a_stop_can_be_added_and_removed_before_anyone_books(
        self, driver: Driver, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)

        added = edit(driver, ride, leaves, stops=[SURYAPET, KODAD])
        assert added.status_code == 200, added.json()
        assert [s["town"] for s in added.json()["stops"]][1:3] == ["Suryapet", "Kodad"]

        # Without its price and time, the far end is suggested again.
        cleared = edit(driver, added.json(), leaves, stops=[])
        assert cleared.status_code == 200, cleared.json()
        assert SharedStop.objects.filter(ride_id=ride["id"]).count() == 2

    def test_a_booked_stop_cannot_be_removed(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        book(rider, ride, start=1)

        assert code_of(edit(driver, ride, leaves, stops=[])) == (409, "shared_stop_booked")

    def test_a_booked_price_and_departure_stay_as_agreed(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        book(rider, ride)
        end = ride["stops"][-1]

        saved = edit(
            driver,
            ride,
            leaves + timedelta(hours=2),
            end={**VIJAYAWADA, "id": end["id"], "price_paise": 100},
        )

        assert saved.status_code == 200, saved.json()
        after = saved.json()
        assert after["departs_at"] == ride["departs_at"]
        assert after["stops"][-1]["price_paise"] == end["price_paise"]

    def test_a_moved_meeting_point_asks_the_passenger(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booking = book(rider, ride)

        saved = edit(
            driver,
            ride,
            leaves,
            start={**HYDERABAD, "id": ride["stops"][0]["id"], "meeting_point": "Metro gate 3"},
        )
        assert saved.status_code == 200, saved.json()

        now = booking_now(rider, booking)
        assert now["change"]["new_meeting_point"] == "Metro gate 3"
        accepted = rider.api.post(f"{ME}/bookings/{booking['id']}/accept-change/")
        assert accepted.json()["change"] is None

    def test_seats_cannot_go_below_those_booked(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        book(rider, ride, seats=2)

        refused = edit(driver, ride, leaves, seats_offered=1)

        assert code_of(refused) == (409, "shared_seats_already_booked")

    def test_the_plan_for_an_edit_ignores_the_ride_itself(
        self, driver: Driver, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)

        assert plan(driver, leaves).json()["clash"] == "Hyderabad to Vijayawada"
        assert plan(driver, leaves, ride_id=ride["id"]).json()["clash"] == ""

    def test_someone_elses_ride_is_not_found(self, driver: Driver, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)

        assert edit(make_driver("Vikram"), ride, leaves).status_code == 404


class TestCancelling:
    def test_everyone_gets_everything_back(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booking = book(rider, ride, seats=2)

        done = driver.api.post(
            f"{DRIVER}/rides/{ride['id']}/cancel/", {"reason": "VEHICLE_PROBLEM"}, format="json"
        )

        assert done.status_code == 200
        assert done.json()["cancel_reason"] == "Vehicle problem"
        after = booking_now(rider, booking)
        assert after["status"] == "CANCELLED"
        assert after["cancelled_by"] == "DRIVER"
        assert after["refund"]["amount_paise"] == booking["total_paise"]

    def test_an_unpaid_hold_just_ends(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        held = reserve(rider, ride)

        driver.api.post(
            f"{DRIVER}/rides/{ride['id']}/cancel/", {"reason": "PLANS_CHANGED"}, format="json"
        )

        assert status_of(held) == "RELEASED"
        assert ride_now(driver, ride)["status"] == "CANCELLED"


class TestTheCar:
    def test_the_car_is_locked_once_approved(self, driver: Driver) -> None:
        body = {
            "make_model": "Swift",
            "colour": "Red",
            "registration_number": "TS09ZZ1234",
            "passenger_seats": 4,
            "has_ac": True,
            "accept_terms": True,
        }

        assert code_of(driver.api.put(f"{DRIVER}/car/", body, format="json")) == (
            409,
            "shared_car_locked",
        )
        assert SharedCar.objects.get(partner=driver.partner).make_model == "Honda City"

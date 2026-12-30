"""Finding a vehicle: only what is on sale and free, and nothing private on a public page."""

from datetime import datetime, time, timedelta
from typing import Any
from urllib.parse import urlencode

import pytest
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.rental.models import AssetReservation, RentalAsset, RentalPickupClosedDate
from apps.rental.pickup_hours import DayHours, save_pickup_hours
from apps.rental.vehicles import listings
from apps.rental.vehicles.models import RentalVehicle, VehicleBlock

pytestmark = pytest.mark.django_db

SEARCH = "/api/v1/rentals/vehicles"
#: The vehicle is at 17.448294, 78.391487.
NEAR = {"lat": 17.45, "lng": 78.39}


def at(days: int, hour: int = 10) -> datetime:
    """That many days from today, on the hour, in India."""
    day = timezone.localdate() + timedelta(days=days)
    return timezone.make_aware(datetime.combine(day, time(hour)))


def ask(client: Any, path: str = SEARCH, *, start: int = 5, hour: int = 10, **query: Any) -> Any:
    params = {"starts_at": at(start, hour).isoformat(), "days": 2, **query}
    return client.get(f"{path}?{urlencode(params)}")


def found(**query: Any) -> list[str]:
    response = ask(APIClient(), **query)
    assert response.status_code == 200, response.json()
    assert response.json()["count"] == len(response.json()["results"])
    return [row["title"] for row in response.json()["results"]]


def hold(vehicle: RentalVehicle, start: datetime, end: datetime) -> AssetReservation:
    return AssetReservation.objects.create(
        asset=vehicle.asset,
        status=AssetReservation.Status.CONFIRMED,
        start_date=timezone.localtime(start).date(),
        end_date=timezone.localtime(end).date(),
        starts_at=start,
        ends_at=end,
    )


class TestSearch:
    def test_the_price_covers_every_day_and_the_deposit_is_apart(self, live: RentalVehicle) -> None:
        row = ask(APIClient(), **NEAR).json()["results"][0]

        assert row["id"] == str(live.pk)
        assert row["rent_paise"] == 500_000
        assert row["deposit_paise"] == 300_000
        assert row["distance_km"] is not None

    def test_a_vehicle_waiting_for_approval_is_not_found(self, waiting: RentalVehicle) -> None:
        assert waiting.asset.moderation_status == "PENDING"
        assert found() == []

    def test_only_near_vehicles_are_found(self, live: RentalVehicle) -> None:
        assert live
        assert found(**NEAR) == ["Hyundai Creta"]
        assert found(lat=19.07, lng=72.87) == []  # Mumbai

    @pytest.mark.parametrize(
        ("query", "matches"),
        [
            ({"kind": "BIKE"}, False),
            ({"gearbox": "AUTOMATIC", "fuel": "PETROL", "body_type": "SUV"}, True),
            ({"gearbox": "MANUAL"}, False),
            ({"seats": 5}, True),
            ({"seats": 7}, False),
            ({"max_price": 200_000}, False),
            ({"min_price": 200_000, "max_price": 250_000}, True),
            ({"unlimited_km": "true"}, False),
            ({"delivery": "true"}, False),
            ({"q": "creta madhapur"}, True),
            ({"q": "swift"}, False),
        ],
    )
    def test_filters(self, live: RentalVehicle, query: dict[str, Any], matches: bool) -> None:
        assert live
        assert found(**query) == (["Hyundai Creta"] if matches else [])

    def test_closed_until_the_launch(self, live: RentalVehicle, settings: SettingsWrapper) -> None:
        settings.SELF_DRIVE_ACCESS = "off"

        for path in (SEARCH, f"{SEARCH}/{live.pk}"):
            response = ask(APIClient(), path)
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "self_drive_not_open"

    @pytest.mark.parametrize(
        ("starts_at", "code"),
        [
            (lambda: at(-1), "rental_time_passed"),
            (lambda: at(400), "rental_too_far_ahead"),
            (lambda: at(3) + timedelta(minutes=10), "rental_time_step"),
        ],
    )
    def test_times_that_cannot_be_asked_for(self, starts_at: Any, code: str) -> None:
        response = APIClient().get(SEARCH, {"starts_at": starts_at().isoformat(), "days": 1})

        assert response.status_code == 400
        assert response.json()["error"]["code"] == code


class TestFreeTimes:
    """The rental asked for runs from day 5, 10 AM, to day 7, 10 AM. The gap is 2 hours."""

    @pytest.mark.parametrize(
        ("start", "end", "free"),
        [
            (lambda: at(3), lambda: at(5, 8), True),  # Back exactly 2 hours before.
            (lambda: at(3), lambda: at(5, 9), False),  # Back only 1 hour before.
            (lambda: at(7, 12), lambda: at(8, 12), True),
            (lambda: at(7, 11), lambda: at(8, 11), False),
            (lambda: at(6), lambda: at(6, 12), False),  # Inside.
        ],
    )
    def test_the_gap_between_two_rentals(
        self, live: RentalVehicle, start: Any, end: Any, free: bool
    ) -> None:
        hold(live, start(), end())

        assert bool(found()) is free

    def test_a_released_booking_frees_the_vehicle(self, live: RentalVehicle) -> None:
        held = hold(live, at(5), at(7))
        assert found() == []

        held.status = AssetReservation.Status.RELEASED
        held.save()
        assert found() == ["Hyundai Creta"]

    def test_a_blocked_day_anywhere_in_the_rental_hides_it(self, live: RentalVehicle) -> None:
        VehicleBlock.objects.create(vehicle=live, day=at(6).date())

        assert found() == []
        assert found(start=7) == ["Hyundai Creta"]

    def test_the_partner_must_be_open_for_collection_and_return(self, live: RentalVehicle) -> None:
        partner = live.asset.partner
        assert found(hour=22) == []  # Open 9 AM to 9 PM.

        # Closed in between does not matter; closed on the return day does.
        RentalPickupClosedDate.objects.create(partner=partner, date=at(6).date())
        assert found() == ["Hyundai Creta"]
        RentalPickupClosedDate.objects.create(partner=partner, date=at(7).date())
        assert found() == []

    def test_a_closed_weekday(self, live: RentalVehicle) -> None:
        return_day = at(7).weekday()
        save_pickup_hours(
            partner=live.asset.partner,
            days=[
                DayHours(weekday=day, opens_at=time(9), closes_at=time(21))
                for day in range(7)
                if day != return_day
            ],
        )

        assert found() == []


class TestVehiclePage:
    def test_nothing_private_is_public(self, live: RentalVehicle) -> None:
        response = ask(APIClient(), f"{SEARCH}/{live.pk}", **NEAR)

        assert response.status_code == 200
        body = response.json()
        text = response.content.decode()
        assert body["available"] is True
        assert body["area"] == "Madhapur"
        assert body["host"]["name"] == live.asset.partner.display_name
        assert body["terms"]["minimum_age"] == 21
        assert (body["area_latitude"], body["area_longitude"]) == (17.45, 78.39)
        for private in (
            "TS09AB1234",
            "TS 09 AB 1234",
            live.asset.partner.user.phone_number,
            "Ayyappa Society",
            "500081",
            "17.448",
            "78.391",
        ):
            assert private not in text

    def test_the_partner_card_counts_finished_rentals_and_names_the_owner_once(
        self, live: RentalVehicle
    ) -> None:
        owner = live.asset.partner.user
        owner.full_name = "Arjun Reddy"
        owner.save(update_fields=["full_name"])

        host = ask(APIClient(), f"{SEARCH}/{live.pk}").json()["host"]

        assert (host["owner_name"], host["rentals_count"]) == ("Arjun", 0)

    def test_highest_rated_can_be_asked_for_near_a_place(self, live: RentalVehicle) -> None:
        response = ask(APIClient(), SEARCH, sort="rating", **NEAR)

        assert response.status_code == 200
        assert [row["id"] for row in response.json()["results"]] == [str(live.pk)]

    def test_a_booked_vehicle_opens_but_says_so(self, live: RentalVehicle) -> None:
        hold(live, at(5), at(7))

        body = ask(APIClient(), f"{SEARCH}/{live.pk}").json()

        assert body["available"] is False
        assert [set(row) for row in body["busy"]] == [{"starts_at", "ends_at"}]

    def test_a_paused_vehicle_is_gone(self, live: RentalVehicle) -> None:
        listings.set_live(partner=live.asset.partner, vehicle_id=live.pk, live=False)

        assert ask(APIClient(), f"{SEARCH}/{live.pk}").status_code == 404

    def test_far_away_still_opens_from_a_link(self, live: RentalVehicle) -> None:
        body = ask(APIClient(), f"{SEARCH}/{live.pk}", lat=19.07, lng=72.87).json()

        assert body["distance_km"] is None


class TestPartnerCalendar:
    def change(self, client: Any, vehicle: RentalVehicle, **body: Any) -> Any:
        return client.post(
            f"/api/v1/partner/rentals/vehicles/{vehicle.pk}/calendar", body, format="json"
        )

    def test_blocking_and_freeing_a_day(self, owner_client: Any, live: RentalVehicle) -> None:
        day = at(6).date().isoformat()

        saved = self.change(
            owner_client, live, action="block", days=[day], reason="PERSONAL_USE"
        ).json()
        assert saved["blocks"] == [{"day": day, "reason": "PERSONAL_USE"}]
        # Twice is not an error, and the newer reason wins.
        again = self.change(owner_client, live, action="block", days=[day], reason="SERVICING")
        assert again.json()["blocks"] == [{"day": day, "reason": "SERVICING"}]

        assert self.change(owner_client, live, action="free", days=[day]).json()["blocks"] == []

    def test_a_booked_day_cannot_be_blocked(self, owner_client: Any, live: RentalVehicle) -> None:
        hold(live, at(5), at(7))
        days = [at(7).date().isoformat(), at(8).date().isoformat()]

        response = self.change(owner_client, live, action="block", days=days)

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "vehicle_day_booked"
        assert not VehicleBlock.objects.exists()

    def test_only_a_partner_can_open_it(self, live: RentalVehicle, ops: Any) -> None:
        response = ops.get(f"/api/v1/partner/rentals/vehicles/{live.pk}/calendar")

        assert response.status_code == 403


def test_a_vehicle_needs_a_pin_before_it_is_sent(owner_client: Any, draft: RentalVehicle) -> None:
    RentalAsset.objects.filter(pk=draft.pk).update(pickup_latitude=None, pickup_longitude=None)

    todo = owner_client.get(f"/api/v1/partner/rentals/vehicles/{draft.pk}").json()["todo"]

    assert todo == ["Set the pickup place on the map."]

"""The day of the trip, for both sides (C16 to C27, D18 to D25)."""

from datetime import datetime, timedelta
from typing import Any

import pytest
from freezegun import freeze_time

from apps.commerce.models import Refund
from apps.payouts.models import PartnerEarningHold, PartnerLedgerEntry
from apps.shared_trips.models import SharedBlock, SharedBooking, SharedRide, SharedSos
from apps.shared_trips.tasks import close_old_rides
from tests.shared_trips.world import (
    DRIVER,
    ME,
    Driver,
    Rider,
    act,
    arrive,
    board,
    book,
    booking_now,
    code_of,
    finish_trip,
    key,
    make_rider,
    post_ride,
    ride_now,
    start_trip,
    status_of,
    step,
)

pytestmark = pytest.mark.django_db


class TestSettingOff:
    def test_it_opens_an_hour_before(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        with freeze_time(leaves - timedelta(minutes=61)):
            assert code_of(step(driver, ride, "set-off")) == (409, "shared_too_early")
        with freeze_time(leaves - timedelta(minutes=59)):
            assert step(driver, ride, "set-off").json()["status"] == "HEADING"
            assert booking_now(rider, booked)["ride_status"] == "HEADING"

    def test_nobody_booked(self, driver: Driver, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        with freeze_time(leaves - timedelta(minutes=30)):
            assert code_of(step(driver, ride, "set-off")) == (409, "shared_nobody_booked")

    def test_arriving_needs_the_car_to_be_there(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        book(rider, ride)
        with freeze_time(leaves - timedelta(minutes=30)):
            step(driver, ride, "set-off")
            far = step(driver, ride, "arrive", latitude="17.400000", longitude="78.551500")
            assert code_of(far) == (409, "shared_not_at_stop")
            assert arrive(driver, ride, 0).json()["status"] == "AT_STOP"

    def test_the_passenger_follows_the_car_only_while_it_moves(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        assert booking_now(rider, booked)["car_position"] is None
        with freeze_time(leaves - timedelta(minutes=30)):
            step(driver, ride, "set-off")
            step(driver, ride, "position", latitude="17.400000", longitude="78.500000")
            now = booking_now(rider, booked)
            assert now["car_position"]["latitude"] == 17.4
            assert now["eta_seconds"] > 0

    def test_the_phone_is_told_to_stop_sending_when_the_trip_is_not_under_way(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        place = {"latitude": "17.400000", "longitude": "78.500000"}
        assert code_of(step(driver, ride, "position", **place)) == (409, "shared_wrong_moment")

        ends = finish_trip(driver, ride, booked, leaves)

        with freeze_time(ends):
            assert code_of(step(driver, ride, "position", **place)) == (409, "shared_wrong_moment")
        assert SharedRide.objects.get(pk=ride["id"]).last_latitude is None


class TestBoarding:
    def test_the_whole_way(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride, seats=2)

        ends = finish_trip(driver, ride, booked, leaves)

        assert status_of(booked) == "DROPPED"
        entry = PartnerLedgerEntry.objects.get(partner=driver.partner)
        assert entry.net_paise == booked["seat_price_paise"] * 2
        assert entry.commission_paise == 0
        assert entry.clears_at == ends + timedelta(hours=24)
        assert SharedRide.objects.get(pk=ride["id"]).last_latitude is None
        with freeze_time(ends):
            earned = driver.api.get(f"{DRIVER}/earnings/", {"period": "today"}).json()
        assert (earned["earned_paise"], earned["passengers"]) == (entry.net_paise, 2)

    def test_wrong_pins_lock_the_booking_until_support_unlocks_it(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        from tests.shared_trips.world import OPS, operator  # noqa: PLC0415

        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        wrong = "0000" if booked["boarding_pin"] != "0000" else "1111"
        start_trip(driver, ride, leaves)
        with freeze_time(leaves):
            first = board(driver, booked, pin=wrong)
            assert code_of(first) == (400, "shared_pin_invalid")
            assert first.json()["error"]["details"] == {"attempts_left": 4}
            for _ in range(3):
                board(driver, booked, pin=wrong)
            assert code_of(board(driver, booked, pin=wrong)) == (423, "shared_pin_locked")
            assert code_of(board(driver, booked)) == (423, "shared_pin_locked")

            unlocked = operator().api.post(f"{OPS}/bookings/{booked['id']}/unlock-pin/")
            assert unlocked.status_code == 204
            assert board(driver, booked).status_code == 200

    def test_a_network_retry_never_costs_a_try(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        wrong = "0000" if booked["boarding_pin"] != "0000" else "1111"
        start_trip(driver, ride, leaves)
        with freeze_time(leaves):
            once = key()
            for _ in range(3):
                driver.api.post(
                    f"{DRIVER}/bookings/{booked['id']}/board/",
                    {"pin": wrong, "seats": 1},
                    format="json",
                    **once,
                )
        assert SharedBooking.objects.get(pk=booked["id"]).pin_attempts == 1

    def test_fewer_people_may_come(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride, seats=2)
        start_trip(driver, ride, leaves)
        with freeze_time(leaves):
            assert code_of(board(driver, booked, seats=3)) == (409, "shared_head_count")
            assert board(driver, booked, seats=1).json()["passengers"][0]["boarded_seats"] == 1

    def test_a_no_show_needs_the_wait_and_ends_an_empty_trip(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        start_trip(driver, ride, leaves)
        with freeze_time(leaves + timedelta(minutes=4)):
            assert code_of(step(driver, ride, "leave-stop", from_stop=0)) == (
                409,
                "shared_still_waiting",
            )
            assert code_of(act(driver, booked, "no-show")) == (409, "shared_wait_not_over")
        with freeze_time(leaves + timedelta(minutes=5)):
            assert act(driver, booked, "no-show").status_code == 200
            ended = step(driver, ride, "leave-stop", from_stop=0).json()
        assert ended["status"] == "COMPLETED"
        assert ended["earned_paise"] == booked["seat_price_paise"]

    def test_a_double_tap_skips_nothing(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        start_trip(driver, ride, leaves)
        with freeze_time(leaves):
            board(driver, booked)
            for _ in range(2):
                assert step(driver, ride, "leave-stop", from_stop=0).status_code == 200
        assert ride_now(driver, ride)["current_stop"] == 0

    def test_passengers_get_off_before_others_board(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        first = book(rider, ride, end=1)
        second = book(make_rider("Sai"), ride, start=1)
        start_trip(driver, ride, leaves)
        with freeze_time(leaves):
            board(driver, first)
            step(driver, ride, "leave-stop", from_stop=0)
            arrive(driver, ride, 1)
            assert code_of(board(driver, second)) == (409, "shared_drop_first")
            assert act(driver, first, "drop-off").status_code == 200
            assert board(driver, second).status_code == 200


class TestLeftAlone:
    def test_a_ride_that_never_started_is_refunded(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        with freeze_time(leaves + timedelta(minutes=59)):
            assert close_old_rides() == 0
        with freeze_time(leaves + timedelta(minutes=61)):
            assert close_old_rides() == 1
        assert status_of(booked) == "CANCELLED"
        assert Refund.objects.get().amount_paise == booked["total_paise"]

    def test_a_forgotten_trip_closes_and_the_driver_is_paid(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        start_trip(driver, ride, leaves)
        with freeze_time(leaves):
            board(driver, booked)
        with freeze_time(datetime.fromisoformat(ride["arrives_at"]) + timedelta(hours=13)):
            assert close_old_rides() == 1
        assert status_of(booked) == "DROPPED"
        assert PartnerLedgerEntry.objects.get().net_paise == booked["seat_price_paise"]

    def test_a_late_cancellation_pays_the_driver_only_if_the_ride_runs(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        late = book(make_rider("Late"), ride)
        booked = book(rider, ride)
        with freeze_time(leaves - timedelta(hours=1)):
            SharedBooking.objects.get(pk=late["id"])
        late_rider = SharedBooking.objects.get(pk=late["id"]).rider
        from tests.rides.helpers import customer_client  # noqa: PLC0415

        with freeze_time(leaves - timedelta(hours=1)):
            customer_client(late_rider).post(
                f"{ME}/bookings/{late['id']}/cancel/", {"passengers": [0]}, format="json", **key()
            )
        finish_trip(driver, ride, booked, leaves)

        earned = sorted(PartnerLedgerEntry.objects.values_list("net_paise", flat=True))
        assert earned == [late["seat_price_paise"], booked["seat_price_paise"]]


class TestAround:
    def test_chat_runs_from_paying_to_the_end(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        sent = rider.api.post(
            f"{ME}/bookings/{booked['id']}/messages/",
            {"body": "I'm near gate 2"},
            format="json",
            **key(),
        )
        assert sent.status_code == 201
        assert ride_now(driver, ride)["passengers"][0]["unread_messages"] == 1

        thread = driver.api.get(f"{DRIVER}/bookings/{booked['id']}/messages/").json()
        assert (thread["messages"][0]["body"], thread["messages"][0]["mine"]) == (
            "I'm near gate 2",
            False,
        )
        assert ride_now(driver, ride)["passengers"][0]["unread_messages"] == 0

        ends = finish_trip(driver, ride, booked, leaves)
        with freeze_time(ends):
            closed = rider.api.post(
                f"{ME}/bookings/{booked['id']}/messages/", {"body": "Hi"}, format="json", **key()
            )
        assert code_of(closed) == (409, "shared_chat_closed")

    def test_both_sides_rate_once(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        early = rider.api.post(f"{ME}/bookings/{booked['id']}/rating/", {"stars": 5}, format="json")
        assert code_of(early) == (409, "shared_wrong_moment")
        finish_trip(driver, ride, booked, leaves)

        rated = rider.api.post(
            f"{ME}/bookings/{booked['id']}/rating/",
            {"stars": 4, "comment": "On time"},
            format="json",
        ).json()
        assert rated["can_rate"] is False
        assert rated["driver"]["rating"] == 4.0
        assert act(driver, booked, "rating", stars=5).json()["passengers"][0]["rated"] is True

    def test_sos_works_only_on_a_moving_ride_and_makes_one_alert(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        url = f"{ME}/bookings/{booked['id']}/sos/"
        assert code_of(rider.api.post(url, {}, format="json")) == (409, "shared_wrong_moment")
        start_trip(driver, ride, leaves)
        with freeze_time(leaves):
            for _ in range(2):
                assert rider.api.post(url, {}, format="json").status_code == 201
            assert step(driver, ride, "sos").status_code == 201
        assert SharedSos.objects.count() == 2
        assert SharedSos.objects.filter(latitude__isnull=False).count() == 2

    def test_a_report_can_block_the_driver(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        booked = book(rider, post_ride(driver, leaves))
        body = {"kind": "BEHAVIOUR", "details": "Rude on the phone", "block": True}

        codes = {
            rider.api.post(f"{ME}/bookings/{booked['id']}/report/", body, format="json").json()[
                "code"
            ]
            for _ in range(2)
        }

        assert len(codes) == 1
        assert SharedBlock.objects.filter(blocked=driver.user).count() == 1


def dispute(rider: Rider, booking: dict[str, Any], kind: str = "MISSED_PICKUP") -> Any:
    return rider.api.post(
        f"{ME}/bookings/{booking['id']}/dispute/",
        {"kind": kind, "details": "I was at the meeting point."},
        format="json",
    )


class TestDisputes:
    def test_the_drivers_money_waits(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        ends = finish_trip(driver, ride, booked, leaves)

        with freeze_time(ends + timedelta(hours=23)):
            assert booking_now(rider, booked)["can_dispute"] is True
            assert dispute(rider, booked).status_code == 201
            assert booking_now(rider, booked)["dispute"]["status"] == "OPEN"

        assert PartnerEarningHold.objects.filter(released_at__isnull=True).count() == 1

    def test_it_closes_after_a_day(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride)
        ends = finish_trip(driver, ride, booked, leaves)

        with freeze_time(ends + timedelta(hours=25)):
            assert code_of(dispute(rider, booked)) == (409, "shared_dispute_closed")

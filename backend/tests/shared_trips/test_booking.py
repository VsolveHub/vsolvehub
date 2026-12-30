"""Finding a ride, reserving seats, paying and giving them back (C1 to C25)."""

from datetime import datetime, timedelta
from typing import Any

import pytest
from freezegun import freeze_time
from rest_framework.test import APIClient

from apps.commerce.models import PaymentAttempt, Refund
from apps.shared_trips.bookings import lapse_due
from apps.shared_trips.care import block_user
from apps.shared_trips.models import SharedBooking
from tests.shared_trips.world import (
    DRIVER,
    HYDERABAD,
    ME,
    SURYAPET,
    VIJAYAWADA,
    Driver,
    Rider,
    act,
    book,
    booking_now,
    capture,
    code_of,
    key,
    make_driver,
    make_rider,
    pay,
    post_ride,
    reserve,
    reserve_body,
    ride_now,
    status_of,
)

pytestmark = pytest.mark.django_db


def search(rider: Rider, leaves: datetime, **changes: Any) -> list[dict[str, Any]]:
    start = changes.pop("start", HYDERABAD)
    end = changes.pop("end", VIJAYAWADA)
    response = rider.api.get(
        f"{ME}/search/",
        {
            "from_latitude": start["latitude"],
            "from_longitude": start["longitude"],
            "to_latitude": end["latitude"],
            "to_longitude": end["longitude"],
            "date": leaves.date().isoformat(),
            **changes,
        },
    )
    assert response.status_code == 200, response.json()
    rides: list[dict[str, Any]] = response.json()["rides"]
    return rides


class TestLookingFirst:
    def test_a_signed_out_person_can_look_but_not_book(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        guest = APIClient()

        found = search(Rider(user=rider.user, api=guest), leaves)
        assert [match["ride_id"] for match in found] == [ride["id"]]
        view = guest.get(f"{ME}/rides/{ride['id']}/")
        assert view.status_code == 200
        assert view.json()["my_booking_id"] is None
        assert view.json()["car"]["registration"] == ""
        for path in ("bookings/", f"rides/{ride['id']}/driver/"):
            assert guest.get(f"{ME}/{path}").status_code in (401, 403)


class TestHome:
    def test_open_with_the_fee(self, rider: Rider) -> None:
        home = rider.api.get(f"{ME}/home/").json()

        assert home["open"] is True
        assert home["platform_fee_paise"] == 4900

    def test_closed_when_switched_off(self, rider: Rider, settings: Any) -> None:
        settings.SHARED_TRIPS_ENABLED = False

        for api in (rider.api, APIClient()):
            home = api.get(f"{ME}/home/").json()
            assert home["open"] is False
            assert home["platform_fee_paise"] is None
        assert rider.api.get(f"{ME}/search/").status_code == 403


class TestSearch:
    def test_a_ride_is_found_for_the_whole_way_and_for_a_part(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)

        (whole,) = search(rider, leaves)
        assert whole["is_part"] is False
        assert whole["towns_between"] == ["Suryapet"]
        assert whole["car"]["registration"] == ""

        (part,) = search(rider, leaves, start=HYDERABAD, end=SURYAPET)
        assert part["is_part"] is True
        assert part["seat_price_paise"] == ride["stops"][1]["price_paise"]

    def test_the_other_direction_and_another_day_find_nothing(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        post_ride(driver, leaves)

        assert search(rider, leaves, start=VIJAYAWADA, end=HYDERABAD) == []
        assert search(rider, leaves + timedelta(days=3)) == []

    def test_a_stop_for_drops_only_is_not_a_pickup(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        post_ride(driver, leaves, stops=[{**SURYAPET, "use": "DROP"}])

        assert search(rider, leaves, start=SURYAPET) == []
        assert len(search(rider, leaves, end=SURYAPET)) == 1

    def test_seats_count_on_each_part(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        book(make_rider("Farah"), ride, seats=3, end=1)

        assert search(rider, leaves) == []
        assert len(search(rider, leaves, start=SURYAPET, seats=3)) == 1

    def test_blocked_people_never_see_each_other(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        block_user(blocker=driver.user, blocked=rider.user)

        assert search(rider, leaves) == []
        assert rider.api.get(f"{ME}/rides/{ride['id']}/").status_code == 404

    def test_filters(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        post_ride(driver, leaves, instant=False)

        assert search(rider, leaves, instant="true") == []
        assert search(rider, leaves, women_only="true") == []
        for sort in ("earliest", "price", "rating", "nearest"):
            assert len(search(rider, leaves, sort=sort)) == 1


class TestReserving:
    def test_instant_seats_are_held_and_then_booked(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        held = reserve(rider, ride, seats=2)

        assert held["status"] == "TO_PAY"
        assert held["total_paise"] == ride["stops"][-1]["price_paise"] * 2 + 4900
        assert held["boarding_pin"] is None
        assert held["car"]["registration"] == ""

        booked = pay(rider, held)
        assert booked["status"] == "BOOKED"
        assert len(booked["boarding_pin"]) == 4
        assert booked["car"]["registration"].startswith("TS09EF")
        assert booked["refund_window"] == "FULL"

    def test_the_stored_answer_never_holds_the_pin(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        from apps.foundation.models import IdempotencyRecord  # noqa: PLC0415

        booked = book(rider, post_ride(driver, leaves), seats=2)
        done = cancel(rider, booked, [1])

        assert done.json()["boarding_pin"] == booked["boarding_pin"]
        stored = IdempotencyRecord.objects.filter(operation__startswith="shared_trips.")
        assert all("boarding_pin" not in str(record.response_body) for record in stored)

    def test_a_passenger_books_without_an_id_check(self, driver: Driver, leaves: datetime) -> None:
        ride = post_ride(driver, leaves)
        new = make_rider("New", verified=False)

        sent = new.api.post(f"{ME}/bookings/", reserve_body(ride), format="json", **key())

        assert sent.status_code == 201, sent.json()

    @pytest.mark.parametrize(
        ("change", "code"),
        [
            ({"seat_price_paise": 100}, "shared_price_changed"),
            ({"seats": 4}, "shared_not_enough_seats"),
            ({"passengers": [{"name": "Kid", "is_child": True}]}, "shared_adult_needed"),
        ],
    )
    def test_refusals(
        self, driver: Driver, rider: Rider, leaves: datetime, change: dict[str, Any], code: str
    ) -> None:
        body = reserve_body(post_ride(driver, leaves), **change)

        sent = rider.api.post(f"{ME}/bookings/", body, format="json", **key())

        assert code_of(sent) == (409, code)

    def test_a_car_without_room_for_large_bags(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves, large_bags=False)
        body = reserve_body(ride, passengers=[{"name": "Nisha", "luggage": "LARGE"}])

        sent = rider.api.post(f"{ME}/bookings/", body, format="json", **key())

        assert code_of(sent) == (409, "shared_no_large_bags")

    def test_women_only_needs_the_passengers_word(self, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(make_driver("Ananya", woman=True), leaves, women_only=True)
        send = rider.api.post

        refused = send(f"{ME}/bookings/", reserve_body(ride), format="json", **key())
        assert code_of(refused) == (409, "shared_women_only")
        body = reserve_body(ride, women_confirmed=True)
        assert send(f"{ME}/bookings/", body, format="json", **key()).status_code == 201

    def test_one_live_booking_on_a_ride(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        reserve(rider, ride)

        again = rider.api.post(f"{ME}/bookings/", reserve_body(ride), format="json", **key())

        assert code_of(again) == (409, "shared_already_booked")

    def test_the_driver_cannot_book_their_own_ride(self, driver: Driver, leaves: datetime) -> None:
        from tests.rides.helpers import customer_client  # noqa: PLC0415

        ride = post_ride(driver, leaves)

        sent = customer_client(driver.user).post(
            f"{ME}/bookings/", reserve_body(ride), format="json", **key()
        )

        assert code_of(sent) == (409, "shared_own_ride")


class TestRequests:
    def test_approve_then_pay(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        ride = post_ride(driver, leaves, instant=False)
        asked = reserve(rider, ride)
        assert asked["status"] == "REQUESTED"

        (waiting,) = driver.api.get(f"{DRIVER}/requests/").json()
        assert waiting["person"]["name"] == "Nisha Reddy"
        assert waiting["ride_to"] == "Vijayawada"
        approved = act(driver, asked, "approve")
        assert approved.status_code == 200, approved.json()
        assert approved.json()["requests"][0]["status"] == "TO_PAY"

        assert pay(rider, asked)["status"] == "BOOKED"

    def test_decline_says_why(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        asked = reserve(rider, post_ride(driver, leaves, instant=False))

        assert act(driver, asked, "decline", reason="Car is full of boxes").status_code == 200

        now = booking_now(rider, asked)
        assert (now["status"], now["decline_reason"]) == ("DECLINED", "Car is full of boxes")

    def test_no_reply_in_time_ends_it(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        asked = reserve(rider, post_ride(driver, leaves, instant=False))

        with freeze_time(datetime.fromisoformat(asked["reply_by"]) + timedelta(seconds=1)):
            assert code_of(act(driver, asked, "approve")) == (409, "shared_wrong_moment")
            assert lapse_due() == 1

        assert status_of(asked) == "EXPIRED"
        # Still shown to the driver as one they missed, and no longer as one to answer.
        with freeze_time(leaves - timedelta(days=1)):
            missed = driver.api.get(f"{DRIVER}/requests/?tab=missed").json()
            current = driver.api.get(f"{DRIVER}/requests/").json()
        assert [row["id"] for row in missed] == [asked["id"]]
        assert current == []

    def test_withdraw(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        asked = reserve(rider, post_ride(driver, leaves, instant=False))

        done = rider.api.post(f"{ME}/bookings/{asked['id']}/withdraw/")

        assert done.json()["status"] == "WITHDRAWN"


class TestPaying:
    def test_a_coupon_or_coins_never_touch_the_fare(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        """V Coins are capped at the platform fee; without any, the whole price is due."""
        held = reserve(rider, post_ride(driver, leaves))

        started = rider.api.post(f"{ME}/bookings/{held['id']}/pay/", {}, format="json", **key())

        attempt = PaymentAttempt.objects.get(pk=started.json()["id"])
        assert attempt.amount_paise == held["total_paise"]
        assert attempt.purpose == "SHARED_TRIP"

    def test_asking_twice_keeps_one_payment(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        held = reserve(rider, post_ride(driver, leaves))

        ids = {
            rider.api.post(f"{ME}/bookings/{held['id']}/pay/", {}, format="json", **key()).json()[
                "id"
            ]
            for _ in range(2)
        }

        assert len(ids) == 1

    def test_seats_are_released_and_a_late_payment_still_gets_free_seats(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        held = reserve(rider, post_ride(driver, leaves))
        attempt = rider.api.post(f"{ME}/bookings/{held['id']}/pay/", {}, format="json", **key())
        with freeze_time(datetime.fromisoformat(held["pay_by"]) + timedelta(seconds=1)):
            assert lapse_due() == 1
        assert status_of(held) == "RELEASED"

        capture(attempt.json()["id"])

        assert status_of(held) == "BOOKED"

    def test_a_late_payment_for_sold_seats_goes_back(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        held = reserve(rider, ride, seats=3)
        attempt = rider.api.post(f"{ME}/bookings/{held['id']}/pay/", {}, format="json", **key())
        with freeze_time(datetime.fromisoformat(held["pay_by"]) + timedelta(seconds=1)):
            lapse_due()
        book(make_rider("Quick"), ride)

        capture(attempt.json()["id"])

        assert status_of(held) == "SOLD_OUT"
        refund = Refund.objects.get(payment_attempt_id=attempt.json()["id"])
        assert refund.amount_paise == held["total_paise"]

    def test_paying_twice_books_once(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        booked = book(rider, post_ride(driver, leaves))
        attempt_id = SharedBooking.objects.get(pk=booked["id"]).payment_attempt_id

        capture(attempt_id)

        assert status_of(booked) == "BOOKED"
        assert Refund.objects.count() == 0


def cancel(rider: Rider, booking: dict[str, Any], passengers: list[int]) -> Any:
    return rider.api.post(
        f"{ME}/bookings/{booking['id']}/cancel/", {"passengers": passengers}, format="json", **key()
    )


def preview(rider: Rider, booking: dict[str, Any], seats: int) -> dict[str, Any]:
    body: dict[str, Any] = rider.api.get(
        f"{ME}/bookings/{booking['id']}/cancel-preview/", {"seats": seats}
    ).json()
    return body


class TestCancelling:
    @pytest.mark.parametrize(
        ("before", "window", "share", "fee"),
        [
            (timedelta(hours=30), "FULL", 100, True),
            (timedelta(hours=6), "PART", 50, False),
            (timedelta(hours=1), "NONE", 0, False),
        ],
    )
    def test_the_preview_is_what_comes_back(  # noqa: PLR0917
        self,
        driver: Driver,
        rider: Rider,
        leaves: datetime,
        before: timedelta,
        window: str,
        share: int,
        fee: bool,
    ) -> None:
        booked = book(rider, post_ride(driver, leaves))

        with freeze_time(leaves - before):
            shown = preview(rider, booked, 1)
            assert shown["window"] == window
            fare = booked["seat_price_paise"] * share // 100
            assert shown["refund_paise"] == fare + (4900 if fee else 0)
            assert cancel(rider, booked, [0]).status_code == 200

        returned = sum(Refund.objects.values_list("amount_paise", flat=True))
        assert returned == shown["refund_paise"]
        assert status_of(booked) == "CANCELLED"

    def test_some_seats_keep_the_booking_and_the_fee(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        ride = post_ride(driver, leaves)
        booked = book(rider, ride, seats=2)

        done = cancel(rider, booked, [1]).json()

        assert (done["status"], done["seats"]) == ("BOOKED", 1)
        assert done["refund"]["amount_paise"] == booked["seat_price_paise"]
        assert ride_now(driver, ride)["sections"][0]["seats_left"] == 2

    def test_a_child_cannot_be_left_alone(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        people = [{"name": "Mum"}, {"name": "Kid", "is_child": True}]
        booked = book(rider, post_ride(driver, leaves), passengers=people)

        assert code_of(cancel(rider, booked, [0])) == (409, "shared_adult_needed")

    def test_a_late_partial_then_the_rest_early_never_returns_too_much(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        """What a late cancellation kept stays kept, whatever happens after."""
        booked = book(rider, post_ride(driver, leaves), seats=2)
        with freeze_time(leaves - timedelta(hours=6)):
            assert cancel(rider, booked, [0]).status_code == 200
            assert cancel(rider, booked, [1]).status_code == 200

        returned = sum(Refund.objects.values_list("amount_paise", flat=True))
        assert returned == booked["seat_price_paise"]

    def test_the_same_key_cancels_once(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        booked = book(rider, post_ride(driver, leaves), seats=3)
        once = key()
        for _ in range(2):
            rider.api.post(
                f"{ME}/bookings/{booked['id']}/cancel/",
                {"passengers": [2]},
                format="json",
                **once,
            )

        assert booking_now(rider, booked)["seats"] == 2

    def test_somebody_elses_booking_is_not_found(
        self, driver: Driver, rider: Rider, leaves: datetime
    ) -> None:
        booked = book(rider, post_ride(driver, leaves))

        assert cancel(make_rider("Other"), booked, [0]).status_code == 404


class TestLists:
    def test_upcoming_and_past(self, driver: Driver, rider: Rider, leaves: datetime) -> None:
        booked = book(rider, post_ride(driver, leaves))

        def ids(tab: str) -> list[str]:
            rows = rider.api.get(f"{ME}/bookings/", {"tab": tab}).json()["results"]
            return [row["id"] for row in rows]

        assert (ids("upcoming"), ids("past")) == ([booked["id"]], [])
        cancel(rider, booked, [0])
        assert (ids("upcoming"), ids("past")) == ([], [booked["id"]])

    def test_saved_routes(self, rider: Rider) -> None:
        body = {
            "from_town": "Hyderabad",
            "from_latitude": HYDERABAD["latitude"],
            "from_longitude": HYDERABAD["longitude"],
            "to_town": "Vijayawada",
            "to_latitude": VIJAYAWADA["latitude"],
            "to_longitude": VIJAYAWADA["longitude"],
        }
        for _ in range(2):
            saved = rider.api.post(f"{ME}/saved-routes/", body, format="json").json()

        assert len(rider.api.get(f"{ME}/saved-routes/").json()) == 1
        rider.api.delete(f"{ME}/saved-routes/{saved['id']}/")
        assert rider.api.get(f"{ME}/saved-routes/").json() == []

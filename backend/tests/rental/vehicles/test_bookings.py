"""Booking a vehicle: holding it, the gates to payment, delivery prices, cancelling, privacy."""

from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.tasks import expire_abandoned_payment_attempts
from apps.loyalty.exceptions import funding_refused
from apps.notifications.models import NotificationIntent
from apps.rental import transport
from apps.rental.models import AssetReservation, RentalAsset, RentalBooking
from apps.rental.services import (
    RentalStateError,
    cancel_booking,
    create_booking,
    handover_booking,
    initiate_rental_booking_payment,
)
from apps.rental.vehicles import bookings
from apps.rental.vehicles.models import DrivingLicence, RentalVehicle, VehicleBooking, VehiclePaper
from apps.rental.vehicles.notices import send_paper_reminders
from tests.rental.conftest import role_client
from tests.rental.test_transport_flow import _asset as make_tool
from tests.rental.vehicles.booking_helpers import (
    ADDRESS,
    ask_delivery,
    book,
    let_payment_lapse,
    license_for,
    pay,
    person,
)
from tests.rental.vehicles.conftest import DIGEST, FILE, FakeStorage
from tests.rental.vehicles.test_licences import start

MINE = "/api/v1/me/rentals/vehicles"
THEIRS = "/api/v1/partner/rentals/vehicles/bookings"
STREET = "12, Ayyappa Society Main Road"

pytestmark = [pytest.mark.django_db, pytest.mark.usefixtures("licence_store")]


@pytest.fixture
def licence_store(monkeypatch: pytest.MonkeyPatch) -> FakeStorage:
    from apps.foundation.storage import VerifiedObject  # noqa: PLC0415
    from apps.rental.vehicles import licences  # noqa: PLC0415

    fake = FakeStorage(stored=VerifiedObject(len(FILE), "image/jpeg", DIGEST))
    monkeypatch.setattr(licences, "licence_storage", lambda: fake)
    return fake


@pytest.fixture
def driver(live: RentalVehicle, licence_store: FakeStorage) -> Any:  # noqa: ARG001
    """Rahul, who has added a licence."""
    customer = person("+919800000091", "Rahul Kumar")
    license_for(customer, live)
    return customer


@pytest.fixture
def driver_client(driver: Any) -> Any:
    return role_client(driver, "customer")


@pytest.fixture
def other(live: RentalVehicle, licence_store: FakeStorage) -> Any:  # noqa: ARG001
    customer = person("+919800000092", "Priya Rao")
    license_for(customer, live)
    return customer


def refused(code: str) -> Any:
    """`with refused("..."):` for a `RentalStateError` with this code."""

    class Check:
        def __enter__(self) -> None:
            self.raises = pytest.raises(RentalStateError)
            self.info = self.raises.__enter__()

        def __exit__(self, *exc: Any) -> bool:
            done = bool(self.raises.__exit__(*exc))
            assert self.info.value.code == code
            return done

    return Check()


def reservation_of(booking: RentalBooking) -> AssetReservation:
    return AssetReservation.objects.get(pk=booking.reservation_id)


class TestBooking:
    def test_the_amounts_and_the_agreed_terms_are_kept(
        self, live: RentalVehicle, driver: Any
    ) -> None:
        booking = book(driver, live)

        rental = booking.vehicle_rental
        assert booking.status == RentalBooking.Status.PENDING_PAYMENT
        assert booking.price_paise == 500_000
        assert rental.ends_at - rental.starts_at == timedelta(days=2)
        assert rental.km_limit_per_day == 300
        assert rental.extra_km_paise == 1200
        attempt = booking.deposit.payment_attempt
        assert attempt is not None
        assert attempt.amount_paise == 500_000 + booking.platform_fee_paise + 300_000
        rental.refresh_from_db()
        assert rental.terms_accepted_at is not None
        assert rental.licence == DrivingLicence.objects.get(customer=driver)

        # A later price is for the next customer.
        RentalAsset.objects.filter(pk=live.pk).update(daily_rate_paise=900_000)
        assert VehicleBooking.objects.get(pk=booking.pk).daily_rate_paise == 250_000

    def test_a_second_customer_cannot_take_the_same_times(
        self, live: RentalVehicle, driver: Any, other: Any
    ) -> None:
        book(driver, live)
        with refused("vehicle_unavailable"):
            book(other, live)
        assert RentalBooking.objects.count() == 1

    @pytest.mark.parametrize(("hours_after", "free"), [(1, False), (2, True)])
    def test_two_hours_are_kept_between_rentals(
        self, live: RentalVehicle, driver: Any, other: Any, hours_after: int, free: bool
    ) -> None:
        first = book(driver, live, days=1)
        next_start = first.vehicle_rental.ends_at + timedelta(hours=hours_after)
        if free:
            assert book(other, live, starts_at=next_start, days=1).pk != first.pk
        else:
            with refused("vehicle_unavailable"):
                book(other, live, starts_at=next_start, days=1)

    def test_a_double_tap_is_one_booking_and_one_payment(
        self, live: RentalVehicle, driver: Any
    ) -> None:
        assert book(driver, live).pk == book(driver, live).pk
        assert PaymentAttempt.objects.count() == 1

        with refused("vehicle_already_yours"):
            book(driver, live, days=3)

    def test_a_vehicle_that_was_paused_cannot_be_booked(
        self, live: RentalVehicle, driver: Any
    ) -> None:
        RentalAsset.objects.filter(pk=live.pk).update(
            moderation_status=RentalAsset.ModerationStatus.PAUSED
        )
        with refused("vehicle_not_listed"):
            book(driver, live)

    def test_the_papers_must_last_until_the_return(self, live: RentalVehicle, driver: Any) -> None:
        VehiclePaper.objects.filter(vehicle=live).update(
            expires_on=timezone.localdate() + timedelta(days=4)
        )
        with refused("vehicle_unavailable"):
            book(driver, live, starts_at=start(3), days=2)


class TestGatesToPayment:
    """Terms and licence, on every way to pay. Nothing may be left behind by a refusal."""

    def test_the_terms(self, live: RentalVehicle, driver: Any) -> None:
        with refused("terms_required"):
            book(driver, live, terms_accepted=False)
        assert not RentalBooking.objects.exists()
        assert not AssetReservation.objects.exists()

    def test_the_licence(self, live: RentalVehicle) -> None:
        with refused("licence_required"):
            book(person("+919800000093", "No Licence"), live)
        assert not RentalBooking.objects.exists()
        assert not PaymentAttempt.objects.exists()

    @pytest.mark.parametrize("action", ["accept", "collect"])
    def test_a_delivery_needs_both_when_it_is_paid(self, live: RentalVehicle, action: str) -> None:
        customer = person("+919800000094", "Later Licence")
        # Asking for a price needs neither.
        booking = ask_delivery(customer, live)
        transport.quote_transport(
            booking=booking, partner=live.asset.partner, amount_paise=40_000, trip="ROUND_TRIP"
        )

        def answer(*, terms: bool) -> None:
            bookings.answer_delivery(
                booking=booking, customer=customer, action=action, terms_accepted=terms
            )

        with refused("terms_required"):
            answer(terms=False)
        with refused("licence_required"):
            answer(terms=True)
        assert not PaymentAttempt.objects.exists()

        license_for(customer, live)
        answer(terms=True)
        booking.refresh_from_db()
        assert booking.status == RentalBooking.Status.PENDING_PAYMENT
        assert booking.transport_paise == (40_000 if action == "accept" else 0)

    def test_an_old_app_cannot_pay_around_them(self, live: RentalVehicle, driver: Any) -> None:
        booking = ask_delivery(driver, live)
        transport.quote_transport(
            booking=booking, partner=live.asset.partner, amount_paise=40_000, trip="ROUND_TRIP"
        )
        with refused("terms_required"):
            transport.accept_quote(booking=booking, customer=driver)
        with refused("terms_required"):
            initiate_rental_booking_payment(booking=booking)


class TestDelivery:
    def test_a_request_holds_the_vehicle_and_charges_nothing(
        self, live: RentalVehicle, driver: Any, other: Any
    ) -> None:
        booking = ask_delivery(driver, live)

        assert booking.status == RentalBooking.Status.AWAITING_TRANSPORT_QUOTE
        assert reservation_of(booking).status == AssetReservation.Status.TENTATIVE
        assert not PaymentAttempt.objects.exists()
        with refused("vehicle_unavailable"):
            book(other, live)

    def test_what_is_refused(self, live: RentalVehicle, driver: Any) -> None:
        with refused("delivery_not_offered"):
            book(driver, live, mode="DELIVERY", delivery_address=ADDRESS)
        with refused("delivery_address_invalid"):
            ask_delivery_with = {**ADDRESS, "pincode": "123"}
            book(driver, live, mode="DELIVERY", delivery_address=ask_delivery_with)

    def test_a_coupon_waits_for_the_price(self, live: RentalVehicle, driver_client: Any) -> None:
        RentalAsset.objects.filter(pk=live.pk).update(delivery_available=True)
        response = driver_client.post(
            f"/api/v1/rentals/vehicles/{live.pk}/book",
            {
                "starts_at": start().isoformat(),
                "days": 2,
                "mode": "DELIVERY",
                "delivery_address": ADDRESS,
                "coupon_code": "SAVE10",
            },
            format="json",
        )
        assert response.status_code == funding_refused("").status_code
        assert not RentalBooking.objects.exists()

    def test_the_preview_of_each_way_to_pay_is_what_is_charged(
        self, live: RentalVehicle, driver: Any, driver_client: Any
    ) -> None:
        booking = ask_delivery(driver, live)
        transport.quote_transport(
            booking=booking, partner=live.asset.partner, amount_paise=40_000, trip="ROUND_TRIP"
        )

        def to_pay(kind: str) -> int:
            body = {"kind": kind, "reference_id": str(booking.pk)}
            response = driver_client.post("/api/v1/customer/payment-preview/", body, format="json")
            assert response.status_code == 200, response.json()
            amount: int = response.json()["to_pay_paise"]
            return amount

        collecting = to_pay("RENTAL_BOOKING_COLLECT")
        assert to_pay("RENTAL_BOOKING") == collecting + 40_000

        answer = {
            "action": "collect",
            "terms_accepted": True,
            "expected_to_pay_paise": collecting,
        }
        response = driver_client.post(f"{MINE}/{booking.pk}/delivery", answer, format="json")
        assert response.status_code == 200, response.json()
        assert response.json()["to_pay_paise"] == collecting

    def test_three_prices_and_no_more(self, live: RentalVehicle, driver: Any) -> None:
        booking = ask_delivery(driver, live)
        for price in (60_000, 50_000, 40_000):
            transport.quote_transport(
                booking=booking, partner=live.asset.partner, amount_paise=price, trip="ONE_WAY"
            )
            bookings.answer_delivery(booking=booking, customer=driver, action="reject")
        with pytest.raises(RentalStateError):
            transport.quote_transport(
                booking=booking, partner=live.asset.partner, amount_paise=30_000, trip="ONE_WAY"
            )

    def test_collecting_after_a_decline_needs_the_vehicle_to_be_free(
        self, live: RentalVehicle, driver: Any, other: Any
    ) -> None:
        booking = ask_delivery(driver, live)
        transport.decline_transport(booking=booking, partner=live.asset.partner, reason="Too far")
        taken = book(other, live)

        def collect() -> None:
            bookings.answer_delivery(
                booking=booking, customer=driver, action="collect", terms_accepted=True
            )

        with refused("vehicle_unavailable"):
            collect()
        cancel_booking(booking=taken, customer=other)
        collect()
        booking.refresh_from_db()
        assert booking.status == RentalBooking.Status.PENDING_PAYMENT


class TestCancel:
    def test_the_full_amount_goes_back_once(
        self, live: RentalVehicle, driver: Any, other: Any
    ) -> None:
        booking = pay(book(driver, live))
        cancel_booking(booking=booking, customer=driver, reason="Plans changed")
        with pytest.raises(RentalStateError):
            cancel_booking(booking=booking, customer=driver)

        refund = Refund.objects.get()
        assert refund.amount_paise == refund.payment_attempt.amount_paise
        rental = VehicleBooking.objects.get(pk=booking.pk)
        assert (rental.cancelled_by, rental.cancel_reason) == ("CUSTOMER", "Plans changed")
        # The times are free again.
        assert book(other, live)

    def test_the_partner_cancels_through_the_call_every_rental_has(
        self, live: RentalVehicle, driver: Any, driver_client: Any, owner_client: Any
    ) -> None:
        booking = pay(book(driver, live))
        response = owner_client.post(
            f"/api/v1/partner/rentals/bookings/{booking.pk}/cancel",
            {"reason": "Maintenance needed"},
            format="json",
        )
        assert response.status_code == 200, response.json()

        seen = driver_client.get(f"{MINE}/{booking.pk}").json()
        assert seen["ended"] == {"by": "PARTNER", "reason": "Maintenance needed"}
        assert seen["refund"] == {"amount_paise": seen["paid_paise"], "done": False}
        assert seen["can_cancel"] is False

    def test_a_request_waiting_for_a_price_can_be_cancelled(
        self, live: RentalVehicle, driver: Any, driver_client: Any
    ) -> None:
        booking = ask_delivery(driver, live)
        assert driver_client.get(f"{MINE}/{booking.pk}").json()["can_cancel"] is True
        response = driver_client.post(f"{MINE}/{booking.pk}/cancel", {}, format="json")
        assert response.status_code == 200, response.json()
        assert response.json()["refund"] is None
        assert reservation_of(booking).status == AssetReservation.Status.RELEASED

    def test_the_payment_time_ends(
        self, live: RentalVehicle, driver: Any, driver_client: Any, other: Any
    ) -> None:
        booking = book(driver, live)
        waiting = driver_client.get(f"{MINE}/{booking.pk}").json()
        assert waiting["pay_by"] is not None
        assert waiting["to_pay_paise"] == waiting["total_paise"]

        let_payment_lapse(booking)
        with refused("payment_still_closing"):
            book(driver, live)
        assert expire_abandoned_payment_attempts() == 1

        ended = driver_client.get(f"{MINE}/{booking.pk}").json()
        assert ended["status"] == "CANCELLED"
        assert ended["ended"] == {"by": "PAYMENT_TIME", "reason": ""}
        assert ended["refund"] is None
        assert book(other, live)


class TestWhatEachSideSees:
    def test_the_address_and_phone_come_with_the_payment(
        self, live: RentalVehicle, driver: Any, driver_client: Any
    ) -> None:
        booking = book(driver, live)
        phone = live.asset.partner.user.phone_number
        both = (f"{MINE}/{booking.pk}", "/api/v1/me/rentals")

        for url in both:
            text = driver_client.get(url).content.decode()
            assert STREET not in text
            assert phone not in text
            assert "17.448294" not in text
        assert driver_client.get(both[0]).json()["area"] == "Madhapur"

        pay(booking)
        paid = driver_client.get(both[0]).json()
        assert STREET in paid["collection"]["line"]
        assert paid["partner_phone"] == phone
        assert paid["paid_paise"] == paid["total_paise"]

    def test_the_customer_sees_neither_the_number_nor_a_code(
        self, live: RentalVehicle, driver: Any, driver_client: Any
    ) -> None:
        booking = pay(book(driver, live))
        text = driver_client.get(f"{MINE}/{booking.pk}").content.decode()
        assert live.registration_number not in text.replace(" ", "")
        assert booking.handover_pin_hash not in [
            row["handover_pin"] for row in driver_client.get("/api/v1/me/rentals").json()["results"]
        ]
        note = NotificationIntent.objects.get(
            recipient=driver, template_code="rental_vehicle_booked"
        )
        assert booking.handover_pin_hash not in note.context.values()

    def test_the_partner_sees_who_is_coming_and_what_they_earn(
        self, live: RentalVehicle, driver: Any, owner_client: Any
    ) -> None:
        booking = book(driver, live)
        # Somebody at the checkout is not the partner's business yet.
        assert owner_client.get(f"{THEIRS}/{booking.pk}").status_code == 404

        pay(booking)
        row = owner_client.get(f"{THEIRS}?tab=upcoming").json()["results"][0]
        assert row["id"] == str(booking.pk)
        assert row["customer_name"] == "Rahul Kumar"
        assert row["licence_added"] is True
        assert row["earn_paise"] == 500_000
        assert row["registration_number"].replace(" ", "") == "TS09AB1234"

    def test_nobody_opens_a_rental_that_is_not_theirs(
        self, live: RentalVehicle, driver: Any, other: Any
    ) -> None:
        booking = pay(book(driver, live))
        stranger = role_client(other, "customer")
        assert stranger.get(f"{MINE}/{booking.pk}").status_code == 404
        assert stranger.post(f"{MINE}/{booking.pk}/cancel", {}, format="json").status_code == 404
        assert stranger.get(f"{THEIRS}?tab=upcoming").status_code == 403

    def test_the_tabs(self, live: RentalVehicle, driver: Any, driver_client: Any) -> None:
        booking = pay(book(driver, live))

        def tab(name: str) -> list[str]:
            return [row["id"] for row in driver_client.get(f"{MINE}?tab={name}").json()["results"]]

        assert tab("upcoming") == [str(booking.pk)]
        assert tab("active") == tab("past") == tab("cancelled") == []
        cancel_booking(booking=booking, customer=driver)
        assert tab("cancelled") == [str(booking.pk)]

    def test_an_unanswered_request_leaves_the_upcoming_tab_at_its_start(
        self, live: RentalVehicle, driver: Any, driver_client: Any
    ) -> None:
        booking = ask_delivery(driver, live)
        VehicleBooking.objects.filter(pk=booking.pk).update(
            starts_at=timezone.now() - timedelta(minutes=1)
        )
        assert driver_client.get(f"{MINE}?tab=upcoming").json()["results"] == []
        row = driver_client.get(f"{MINE}?tab=cancelled").json()["results"][0]
        assert row["ended"] == {"by": "REQUEST_ENDED", "reason": ""}
        assert row["can_cancel"] is False

    def test_operations_finds_it_by_its_number(
        self, live: RentalVehicle, driver: Any, ops: Any
    ) -> None:
        booking = pay(book(driver, live))
        number = bookings.reference_of(booking.pk)
        rows = ops.get("/api/v1/ops/rentals/bookings", {"q": number}).json()["results"]
        assert [row["id"] for row in rows] == [str(booking.pk)]
        assert rows[0]["vehicle_details"]["reference"] == number
        assert rows[0]["vehicle_details"]["licence_added"] is True


def test_the_switch_stops_new_bookings_only(
    live: RentalVehicle, driver: Any, driver_client: Any, settings: SettingsWrapper
) -> None:
    booking = pay(book(driver, live))
    settings.SELF_DRIVE_ACCESS = "off"

    body = {"starts_at": start(20).isoformat(), "days": 1, "terms_accepted": True}
    response = driver_client.post(f"/api/v1/rentals/vehicles/{live.pk}/book", body, format="json")
    assert response.status_code == 403
    assert driver_client.get(f"{MINE}/{booking.pk}").status_code == 200
    response = driver_client.post(f"{MINE}/{booking.pk}/cancel", {}, format="json")
    assert response.status_code == 200


def test_the_old_handover_call_is_refused_for_a_vehicle(live: RentalVehicle, driver: Any) -> None:
    booking = pay(book(driver, live))
    with refused("rental_is_vehicle"):
        handover_booking(booking=booking, partner=live.asset.partner, pin=booking.handover_pin_hash)


def test_operations_hears_once_when_a_paper_ends_on_a_paid_rental(
    live: RentalVehicle, driver: Any, ops: Any
) -> None:
    assert ops
    pay(book(driver, live))
    paper = VehiclePaper.objects.filter(vehicle=live).first()
    assert paper is not None
    VehiclePaper.objects.filter(pk=paper.pk).update(
        expires_on=timezone.localdate() - timedelta(days=1)
    )
    send_paper_reminders()
    send_paper_reminders()
    told = NotificationIntent.objects.filter(template_code="rental_vehicle_paper_expired_booked")
    assert told.count() == 1


class TestToolsHaveNotChanged:
    """The rules above are for vehicles. A tool is booked, paid for and handed over as before."""

    def test_a_tool_needs_no_licence_and_keeps_its_code(self, rental_world: Any) -> None:
        tool = make_tool(rental_world)
        day = timezone.localdate() + timedelta(days=3)
        booking = create_booking(
            customer=rental_world["customer"],
            asset_id=tool.pk,
            start_date=day,
            end_date=day + timedelta(days=1),
        )
        booking = pay(booking)
        client = role_client(rental_world["customer"], "customer")
        row = client.get("/api/v1/me/rentals").json()["results"][0]

        assert row["vehicle"] is None
        assert row["handover_pin"] == booking.handover_pin_hash
        assert row["asset"]["pickup_address_line"] == "Shop 4, Main Road"
        handover_booking(
            booking=booking, partner=rental_world["partner"], pin=booking.handover_pin_hash
        )
        booking.refresh_from_db()
        assert booking.status == RentalBooking.Status.HANDOVER

    def test_a_tool_is_not_a_vehicle_rental(self, rental_world: Any) -> None:
        tool = make_tool(rental_world)
        day = timezone.localdate() + timedelta(days=3)
        booking = create_booking(
            customer=rental_world["customer"],
            asset_id=tool.pk,
            start_date=day,
            end_date=day + timedelta(days=1),
        )
        client = role_client(rental_world["customer"], "customer")
        assert client.get(f"{MINE}/{booking.pk}").status_code == 404
        url = f"/api/v1/rentals/vehicles/{tool.pk}/book"
        body = {"starts_at": start().isoformat(), "days": 1, "terms_accepted": True}
        assert client.post(url, body, format="json").status_code == 404

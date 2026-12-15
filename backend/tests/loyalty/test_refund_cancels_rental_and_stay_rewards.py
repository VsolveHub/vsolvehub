"""A refunded rental, stay or project stage cancels the coins and referral it earned.

Found in end-to-end testing on 15 December 2026: only home-service bookings were handled, so a
refunded rental or stay kept its pending reward coins and still qualified the referral. The owner
decided they are cancelled the same way. A returned security deposit is the normal end of a
rental or stay, not a refund of it, and cancels nothing.
"""

from datetime import date, timedelta
from typing import Any

import pytest

from apps.commerce.models import PaymentAttempt
from apps.identity.models import User
from apps.loyalty.models import CoinGrant, ReferralAttribution
from apps.loyalty.services.holds import cancel_pending_rewards_for_payment
from apps.loyalty.services.referral import get_active_referral_program
from apps.rental.models import RentalBooking
from apps.stay.models import StayReservation, UnitReservation
from tests.rental.test_cancel_booking import _booked, rental_world  # noqa: F401
from tests.stay.test_rooms_visits_owner_contact import _live
from tests.stay.test_rooms_visits_owner_contact import world as stay_world  # noqa: F401


def _pending_grant(customer: Any, *, source_type: str, source_id: Any) -> CoinGrant:
    return CoinGrant.objects.create(
        customer=customer,
        coins_amount=40,
        locked_coins=40,
        spendable_coins=0,
        status=CoinGrant.Status.PENDING,
        source_type=source_type,
        source_id=source_id,
    )


def _rental_attempt(booking: RentalBooking) -> PaymentAttempt:
    booking.refresh_from_db()
    attempt = booking.deposit.payment_attempt
    assert attempt is not None
    return attempt


@pytest.mark.django_db
def test_a_rental_refund_cancels_the_rentals_pending_coins(rental_world: Any) -> None:  # noqa: F811
    booking = _booked(rental_world)
    attempt = _rental_attempt(booking)
    grant = _pending_grant(booking.customer, source_type="RENTAL_COMPLETED", source_id=booking.id)

    cancel_pending_rewards_for_payment(
        payment_attempt_id=attempt.id, reason_code="customer_cancelled_rental"
    )

    grant.refresh_from_db()
    assert grant.status == CoinGrant.Status.CANCELLED
    assert grant.locked_coins == 0


@pytest.mark.django_db
def test_returning_a_rental_deposit_cancels_nothing(rental_world: Any) -> None:  # noqa: F811
    booking = _booked(rental_world)
    attempt = _rental_attempt(booking)
    grant = _pending_grant(booking.customer, source_type="RENTAL_COMPLETED", source_id=booking.id)

    cancel_pending_rewards_for_payment(
        payment_attempt_id=attempt.id, reason_code="rental_deposit_released"
    )

    grant.refresh_from_db()
    assert grant.status == CoinGrant.Status.PENDING
    assert grant.locked_coins == 40


@pytest.mark.django_db
def test_a_stay_refund_cancels_coins_and_unqualifies_the_referral(stay_world: Any) -> None:  # noqa: F811
    prop, unit = _live(stay_world)
    customer = User.objects.create_user(phone_number="+919811100992")
    check_in = date.today() + timedelta(days=5)
    attempt = PaymentAttempt.objects.create(
        purpose=PaymentAttempt.Purpose.A9_STAY_RESERVATION, amount_paise=1000, provider="fake"
    )
    reservation = StayReservation.objects.create(
        property=prop,
        unit=unit,
        unit_reservation=UnitReservation.objects.create(
            unit=unit, check_in=check_in, check_out=check_in + timedelta(days=2)
        ),
        customer=customer,
        payment_attempt=attempt,
        check_in=check_in,
        check_out=check_in + timedelta(days=2),
        total_paise=1000,
    )
    grant = _pending_grant(customer, source_type="STAY_CHECKED_OUT", source_id=reservation.id)
    referrer = User.objects.create_user(phone_number="+919811100991")
    attribution = ReferralAttribution.objects.create(
        referrer=referrer,
        referee=customer,
        program_version=get_active_referral_program(),
        status=ReferralAttribution.Status.QUALIFIED,
        qualifying_source_type="STAY_CHECKED_OUT",
        qualifying_source_id=reservation.id,
    )

    cancel_pending_rewards_for_payment(
        payment_attempt_id=attempt.id, reason_code="customer_cancelled_stay_reservation"
    )

    grant.refresh_from_db()
    attribution.refresh_from_db()
    assert grant.status == CoinGrant.Status.CANCELLED
    assert attribution.status == ReferralAttribution.Status.PENDING
    assert attribution.qualifying_source_id is None

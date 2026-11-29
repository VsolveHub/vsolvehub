"""`checkout_available` agrees with the booking-fee checkout command about an expired hold.

The command refuses a hold whose `hold_expires_at` has passed. The read used to look only at the
booking's status, which stays `OFFER_HELD` until the once-a-minute sweep returns the booking to
the market — so for up to a minute the screen offered "Pay" and the press was refused with "The
crew's hold on this job has expired".
"""

from datetime import datetime, timedelta

import pytest
from django.utils import timezone

from apps.requirements.booking_fees import booking_fee_checkout_availability
from apps.requirements.models import RateCard, RateCardBooking, VendorInvitation

from .conftest import M2World, submitted_requirement

# Transactional, like the booking-fee simulation test: the invitation is written when the submit
# commits, which a rolled-back test never does.
pytestmark = pytest.mark.django_db(transaction=True)


def _held_booking(world: M2World, *, hold_expires_at: datetime | None) -> RateCardBooking:
    requirement = submitted_requirement(world=world)
    invitation = VendorInvitation.objects.get(requirement=requirement, partner=world.vendor)
    invitation.status = VendorInvitation.Status.ACCEPTED
    invitation.accepted_at = timezone.now()
    invitation.save(update_fields=("status", "accepted_at", "updated_at"))
    rate_card = RateCard.objects.create(
        service_area=world.area,
        skill=world.skill,
        worker_day_wage_paise=60_000,
        supervision_margin_paise=25_000,
        booking_fee_paise=5_000,
        customer_day_rate_paise=90_000,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        add_on_rates={},
        inclusions=[],
        effective_from=timezone.localdate() - timedelta(days=1),
    )
    return RateCardBooking.objects.create(
        requirement=requirement,
        rate_card=rate_card,
        accepted_invitation=invitation,
        status=RateCardBooking.Status.OFFER_HELD,
        headcount=1,
        days=1,
        day_rate_paise=90_000,
        worker_day_wage_paise=60_000,
        supervision_margin_paise=25_000,
        booking_fee_component_paise=5_000,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        add_on_rates={},
        inclusions=[],
        total_customer_paise=90_000,
        lead_receipt_paise=85_000,
        booking_fee_paise=5_000,
        wave=1,
        hold_expires_at=hold_expires_at,
    )


def test_a_live_hold_can_be_paid(world: M2World) -> None:
    booking = _held_booking(world, hold_expires_at=timezone.now() + timedelta(minutes=15))

    assert booking_fee_checkout_availability(booking.requirement) is True


def test_an_expired_hold_cannot_be_paid_even_before_the_sweep(world: M2World) -> None:
    booking = _held_booking(world, hold_expires_at=timezone.now() - timedelta(seconds=1))

    # Still OFFER_HELD: the sweep has not run yet. The read must already say no.
    assert booking.status == RateCardBooking.Status.OFFER_HELD
    assert booking_fee_checkout_availability(booking.requirement) is False


def test_a_hold_with_no_expiry_stays_payable(world: M2World) -> None:
    booking = _held_booking(world, hold_expires_at=None)

    assert booking_fee_checkout_availability(booking.requirement) is True

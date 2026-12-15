"""The 18% GST inside the crew booking fee, to the paisa (docs/pricing-gst-revamp/README.md).

Rs 50 per worker per day, with the GST worked out once on the whole fee: Rs 50 carries Rs 7.63 and
a taxable value of Rs 42.37; four workers for three days is Rs 600, which carries Rs 91.53 and a
taxable value of Rs 508.47 (not twelve times Rs 7.63). The fee receipt says so; the engagement,
whose total is the lead's wages, carries no tax.
"""

import uuid
from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.commerce.providers import FakePaymentProvider
from apps.commerce.services.simulation import simulate_capture
from apps.requirements.models import (
    BookingFee,
    Engagement,
    RateCard,
    RateCardBooking,
    VendorInvitation,
)
from apps.requirements.views.receipts import _receipt_tax_note

from .conftest import M2World, submitted_requirement

pytestmark = pytest.mark.django_db(transaction=True)

DAY_RATE_PAISE = 90_000
FEE_PER_WORKER_DAY_PAISE = 5_000


def _paid_crew_booking(world: M2World, *, headcount: int, days: int) -> Engagement:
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
        booking_fee_paise=FEE_PER_WORKER_DAY_PAISE,
        customer_day_rate_paise=DAY_RATE_PAISE,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        add_on_rates={},
        inclusions=[],
        effective_from=timezone.localdate() - timedelta(days=1),
    )
    worker_days = headcount * days
    fee = worker_days * FEE_PER_WORKER_DAY_PAISE
    lead_receipt = worker_days * (DAY_RATE_PAISE - FEE_PER_WORKER_DAY_PAISE)
    booking = RateCardBooking.objects.create(
        requirement=requirement,
        rate_card=rate_card,
        accepted_invitation=invitation,
        status=RateCardBooking.Status.OFFER_HELD,
        headcount=headcount,
        days=days,
        day_rate_paise=DAY_RATE_PAISE,
        worker_day_wage_paise=60_000,
        supervision_margin_paise=25_000,
        booking_fee_component_paise=FEE_PER_WORKER_DAY_PAISE,
        standard_day_hours=8,
        overtime_hourly_paise=11_250,
        add_on_rates={},
        inclusions=[],
        total_customer_paise=lead_receipt + fee,
        lead_receipt_paise=lead_receipt,
        booking_fee_paise=fee,
        wave=1,
        hold_expires_at=timezone.now() + timedelta(minutes=15),
    )
    attempt = PaymentAttempt.objects.create(
        purpose=PaymentAttempt.Purpose.M2_BOOKING_FEE,
        provider=FakePaymentProvider.code,
        amount_paise=fee,
        currency="INR",
        status=PaymentAttempt.Status.PROVIDER_PENDING,
        expires_at=booking.hold_expires_at,
    )
    BookingFee.objects.create(
        booking=booking,
        requirement=requirement,
        invitation=invitation,
        rate_card=rate_card,
        amount_paise=fee,
        status=BookingFee.Status.PENDING,
        payment_attempt=attempt,
    )
    simulate_capture(attempt_id=attempt.id, customer_id=world.customer.id)
    return Engagement.objects.get(requirement=requirement)


@pytest.mark.parametrize("crew", [(1, 1), (4, 3)], ids=["1x1", "4x3"])
@override_settings(PAYMENT_PROVIDER="fake")
def test_the_engagement_keeps_the_fee_gst_away_from_the_wages(
    world: M2World, crew: tuple[int, int]
) -> None:
    """The engagement's total is the lead's wages, so it carries no tax: the fee's GST is on the
    fee receipt (below). Beside the wages it would read as tax inside them (owner, 15 Dec 2026)."""

    headcount, days = crew
    engagement = _paid_crew_booking(world, headcount=headcount, days=days)

    assert engagement.terms_snapshot["booking_fee_paise"] == (
        headcount * days * FEE_PER_WORKER_DAY_PAISE
    )
    assert engagement.total_paise == headcount * days * (DAY_RATE_PAISE - FEE_PER_WORKER_DAY_PAISE)
    assert engagement.tax_paise == 0
    assert engagement.tax_basis == "UNKNOWN"


@pytest.mark.parametrize(
    ("fee", "note"),
    [
        (5_000, "includes GST ₹7.63 (taxable value ₹42.37)"),
        (60_000, "includes GST ₹91.53 (taxable value ₹508.47)"),
    ],
)
def test_the_crew_fee_receipt_says_what_gst_is_inside(fee: int, note: str) -> None:
    receipt = {"kind": "A3_BOOKING_FEE", "amount_paise": fee}

    assert _receipt_tax_note(uuid.uuid4(), receipt) == note

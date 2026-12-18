"""A refund that takes back an earning the Partner was already paid tells Operations.

Found in end-to-end testing on 15 December 2026: the reversal was recorded correctly, but the
money had already left with a payout, so the Partner's balance went below zero and nobody was
told. The owner decided Operations is alerted.
"""

import uuid

import pytest

from apps.commerce.models import FinancialException, PaymentAttempt, Refund
from apps.commerce.services.base import (
    REFUND_AFTER_PARTNER_PAID_CODE,
    _alert_if_partner_already_paid,
)
from apps.payouts.models import PartnerLedgerEntry
from apps.payouts.services import reverse_booking_earning_for_refund
from tests.fulfilment.conftest import BookedGroup
from tests.payouts.test_payout_api import _earning

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]


def _refund(booked: BookedGroup) -> Refund:
    attempt = PaymentAttempt.objects.filter(booking_group=booked.group).first()
    assert attempt is not None
    return Refund.objects.create(
        order=booked.order,
        payment_attempt=attempt,
        amount_paise=1_000,
        reason_code="service-not-delivered",
    )


def _refund_and_alert(booked: BookedGroup, refund: Refund) -> None:
    reversal = reverse_booking_earning_for_refund(
        booking_id=booked.booking.id, refund_id=refund.id, actor=None
    )
    assert reversal is not None
    _alert_if_partner_already_paid(reversal=reversal, booking_id=booked.booking.id, refund=refund)


def _alerts(refund: Refund) -> list[FinancialException]:
    return list(
        FinancialException.objects.filter(refund=refund, code=REFUND_AFTER_PARTNER_PAID_CODE)
    )


@pytest.mark.parametrize(
    "paid_status", [PartnerLedgerEntry.Status.PAID, PartnerLedgerEntry.Status.RESERVED]
)
def test_a_refund_after_the_partner_was_paid_opens_one_alert(paid_status: str) -> None:
    booked, earning = _earning(f"paid-alert-{uuid.uuid4().hex[:6]}")
    PartnerLedgerEntry.objects.filter(id=earning.id).update(status=paid_status)
    refund = _refund(booked)

    _refund_and_alert(booked, refund)
    _refund_and_alert(booked, refund)  # a replayed refund confirmation

    [alert] = _alerts(refund)
    assert alert.status == FinancialException.Status.OPEN
    assert alert.context["reversed_paise"] == earning.net_paise
    assert alert.context["bookings"][0]["partner_id"] == str(earning.partner_id)
    assert alert.context["bookings"][0]["partner_available_paise"] == -earning.net_paise
    assert len(alert.context["bookings"]) == 1


def test_a_refund_before_payout_needs_no_alert() -> None:
    booked, _earning_entry = _earning(f"unpaid-alert-{uuid.uuid4().hex[:6]}")
    refund = _refund(booked)

    _refund_and_alert(booked, refund)

    assert _alerts(refund) == []


def test_one_refund_retains_two_paid_partners():
    first, first_earning = _earning(f"two-first-{uuid.uuid4().hex[:6]}")
    second, second_earning = _earning(f"two-second-{uuid.uuid4().hex[:6]}")
    PartnerLedgerEntry.objects.filter(id__in=[first_earning.id, second_earning.id]).update(
        status="PAID"
    )
    refund = _refund(first)
    _refund_and_alert(first, refund)
    _refund_and_alert(second, refund)
    _refund_and_alert(second, refund)
    [alert] = _alerts(refund)
    assert len(alert.context["bookings"]) == 2
    assert alert.context["reversed_paise"] == first_earning.net_paise + second_earning.net_paise


def test_alert_parties_name_both_paid_partners_and_the_customer():
    from apps.commerce.financial_alerts import resolve_parties  # noqa: PLC0415

    first, first_earning = _earning(f"who-first-{uuid.uuid4().hex[:6]}")
    second, second_earning = _earning(f"who-second-{uuid.uuid4().hex[:6]}")
    PartnerLedgerEntry.objects.filter(id__in=[first_earning.id, second_earning.id]).update(
        status="PAID"
    )
    refund = _refund(first)
    _refund_and_alert(first, refund)
    _refund_and_alert(second, refund)
    [alert] = _alerts(refund)

    parties = resolve_parties(alert)

    assert {row["id"] for row in parties["partners"]} == {
        str(first.booking.partner_id),
        str(second.booking.partner_id),
    }
    assert str(first.booking.customer_id) in {row["id"] for row in parties["customers"]}
    assert {row["id"] for row in parties["bookings"]} >= {
        str(first.booking.id),
        str(second.booking.id),
    }
    assert str(first.order.id) in {row["id"] for row in parties["orders"]}

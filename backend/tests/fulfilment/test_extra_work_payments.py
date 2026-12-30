"""Paying for extra work when the first try fails, runs out of time, or arrives late."""

import pytest

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services import create_provider_order, submit_refund
from apps.commerce.services.payment_summary import booking_group_payment_summaries
from apps.fulfilment.amendments import approve_scope_amendment, propose_scope_amendment
from apps.fulfilment.models import Booking, ScopeAmendment, WorkTask
from tests.commerce.reference_booking import event
from tests.commerce.refund_support import hold_refunds
from tests.fulfilment.conftest import BookedGroup
from tests.fulfilment.test_refund_attempt_integrity import _in_progress_booking

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]


@pytest.fixture(autouse=True)
def _refunds_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    hold_refunds(monkeypatch)


def _propose(booked: BookedGroup) -> ScopeAmendment:
    return propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="One more switch.",
        task_quantity=1,
        expected_version=booked.booking.version,
    )


def _pay(booked: BookedGroup, amendment: ScopeAmendment, key: str) -> PaymentAttempt:
    _approved, attempt = approve_scope_amendment(
        amendment_id=amendment.id, customer_id=booked.customer.id, idempotency_key=key
    )
    if not attempt.provider_order_id:
        create_provider_order(attempt_id=attempt.id)
    attempt.refresh_from_db()
    return attempt


def _extra_tasks(amendment: ScopeAmendment) -> int:
    return WorkTask.objects.filter(scope_amendment_line__amendment=amendment).count()


@pytest.mark.parametrize("ended", ["FAILED", "EXPIRED"])
def test_a_new_payment_replaces_the_one_that_ended(ended: str) -> None:
    booked = _in_progress_booking(f"extra-{ended.lower()}")
    amendment = _propose(booked)
    first = _pay(booked, amendment, "one")
    PaymentAttempt.objects.filter(id=first.id).update(status=ended)

    second = _pay(booked, amendment, "two")
    assert second.id != first.id
    assert _pay(booked, amendment, "three").id == second.id
    event(second)
    tasks = _extra_tasks(amendment)
    event(first)
    event(first)

    amendment.refresh_from_db()
    assert amendment.status == ScopeAmendment.Status.AUTHORIZED
    assert _extra_tasks(amendment) == tasks > 0
    refund = Refund.objects.get()
    assert refund.payment_attempt_id == first.id
    submit_refund(refund_id=refund.id)
    group_id = booked.unit.booking_group_id
    summary = booking_group_payment_summaries([group_id])[group_id]
    assert summary.bill_paise == booked.order.total_paise + second.amount_paise
    assert summary.cash_refunded_paise == 0
    assert [item.is_duplicate for item in summary.refunds] == [True]


def test_a_payment_after_the_visit_ended_goes_back_once() -> None:
    booked = _in_progress_booking("extra-ended")
    amendment = _propose(booked)
    attempt = _pay(booked, amendment, "one")
    Booking.objects.filter(id=booked.booking.id).update(status=Booking.Status.COMPLETED)

    event(attempt)
    event(attempt)

    assert _extra_tasks(amendment) == 0
    refund = Refund.objects.get()
    assert refund.gateway_refund_paise == attempt.gateway_amount_paise

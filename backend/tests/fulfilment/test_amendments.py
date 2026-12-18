"""Scope amendment: propose -> Customer decide -> revision payment -> authorized WorkTasks."""

import itertools

import pytest

from apps.commerce.models import PaymentAllocation, PaymentAttempt
from apps.commerce.providers import ProviderPayment
from apps.commerce.services import apply_provider_payment, create_provider_order
from apps.fulfilment.amendments import (
    approve_scope_amendment,
    confirm_scope_amendment_payment,
    decline_scope_amendment,
    propose_scope_amendment,
)
from apps.fulfilment.exceptions import BookingCommandInvalidApiError
from apps.fulfilment.models import ScopeAmendment, WorkTask
from apps.fulfilment.otp import operations_assisted_start
from apps.fulfilment.services import mark_arrived, mark_en_route
from apps.identity.models import User
from tests.fulfilment.conftest import create_booked_group

pytestmark = [
    pytest.mark.django_db(transaction=True),
    # Walks visits booked for tomorrow through en route and arrival; the clock gates on those
    # steps are tested in tests/fulfilment/test_partner_time_gates.py.
    pytest.mark.usefixtures("partner_gates_open"),
]
_operator_sequence = itertools.count(1)


def _in_progress_booking(key_prefix: str) -> object:
    booked = create_booked_group(key_prefix=key_prefix)
    booking = mark_en_route(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        expected_version=booked.booking.version,
    )
    booking = mark_arrived(
        booking_id=booking.id, partner_id=booked.partner.id, expected_version=booking.version
    )
    operator = User.objects.create_user(phone_number=f"+91982{next(_operator_sequence):07d}")
    operations_assisted_start(
        booking_id=booking.id,
        operator=operator,
        outage_reason="Test bootstrap: skip OTP for amendment tests.",
        expected_version=booking.version,
    )
    booked.booking.refresh_from_db()
    return booked


def test_propose_scope_amendment_prices_from_the_active_catalog() -> None:
    booked = _in_progress_booking("amend-propose")
    amendment = propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="Found a second faulty switch while working.",
        task_quantity=1,
        expected_version=booked.booking.version,
    )
    assert amendment.status == ScopeAmendment.Status.PROPOSED
    assert amendment.total_paise > 0
    line = amendment.lines.get()
    assert line.quantity == 1
    assert line.amount_paise == amendment.total_paise


def test_only_one_active_amendment_at_a_time() -> None:
    booked = _in_progress_booking("amend-one-active")
    propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="First amendment.",
        task_quantity=1,
        expected_version=booked.booking.version,
    )
    with pytest.raises(BookingCommandInvalidApiError):
        propose_scope_amendment(
            booking_id=booked.booking.id,
            partner_id=booked.partner.id,
            reason="Second amendment while first is undecided.",
            task_quantity=1,
            expected_version=booked.booking.version,
        )


def test_customer_can_decline_a_proposed_amendment() -> None:
    booked = _in_progress_booking("amend-decline")
    amendment = propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="Optional extra work.",
        task_quantity=1,
        expected_version=booked.booking.version,
    )
    declined = decline_scope_amendment(amendment_id=amendment.id, customer_id=booked.customer.id)
    assert declined.status == ScopeAmendment.Status.CUSTOMER_DECLINED

    replay = decline_scope_amendment(amendment_id=amendment.id, customer_id=booked.customer.id)
    assert replay.status == ScopeAmendment.Status.CUSTOMER_DECLINED


def test_full_approve_pay_authorize_flow_creates_amendment_work_tasks() -> None:
    booked = _in_progress_booking("amend-full-flow")
    amendment = propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="Customer asked for one more unit of work.",
        task_quantity=2,
        expected_version=booked.booking.version,
    )

    approved, attempt = approve_scope_amendment(
        amendment_id=amendment.id, customer_id=booked.customer.id, idempotency_key="amend-pay-1"
    )
    assert approved.status == ScopeAmendment.Status.PAYMENT_PENDING
    assert attempt.purpose == PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION
    assert attempt.amount_paise == amendment.total_paise
    assert attempt.checkout_id is None

    attempt = create_provider_order(attempt_id=attempt.id)
    assert attempt.provider_order_id

    outcome = confirm_scope_amendment_payment(
        payment_attempt_id=attempt.id,
        payment=ProviderPayment(
            provider_payment_id="fake_amendment_payment_1",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.amount_paise,
            currency=attempt.currency,
            status="captured",
        ),
    )
    assert outcome is not None
    assert outcome.amendment.status == ScopeAmendment.Status.AUTHORIZED
    assert outcome.price_revision.authorized_at is not None
    assert len(outcome.work_tasks) == 1
    assert outcome.work_tasks[0].kind == WorkTask.Kind.AMENDMENT

    allocation = PaymentAllocation.objects.get(payment_attempt=attempt)
    assert allocation.amount_paise == amendment.total_paise
    assert allocation.fulfilment_unit_id == booked.unit.id


def test_confirming_payment_twice_is_idempotent() -> None:
    booked = _in_progress_booking("amend-idempotent-confirm")
    amendment = propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="Extra work.",
        task_quantity=1,
        expected_version=booked.booking.version,
    )
    _approved, attempt = approve_scope_amendment(
        amendment_id=amendment.id, customer_id=booked.customer.id
    )
    attempt = create_provider_order(attempt_id=attempt.id)
    payment = ProviderPayment(
        provider_payment_id="fake_amendment_payment_2",
        provider_order_id=attempt.provider_order_id,
        amount_paise=attempt.amount_paise,
        currency=attempt.currency,
        status="captured",
    )
    first = confirm_scope_amendment_payment(payment_attempt_id=attempt.id, payment=payment)
    second = confirm_scope_amendment_payment(payment_attempt_id=attempt.id, payment=payment)
    assert first is not None
    assert second is not None
    assert first.amendment.id == second.amendment.id
    assert PaymentAllocation.objects.filter(payment_attempt=attempt).count() == 1
    assert WorkTask.objects.filter(kind=WorkTask.Kind.AMENDMENT).count() == 1


# Regression: only `confirm_scope_amendment_payment` authorized the work, and nothing but tests
# called it. The webhook goes through `apply_provider_payment`, so paid extra work stayed stuck.


def _approved_with_provider_order(key_prefix: str) -> PaymentAttempt:
    booked = _in_progress_booking(key_prefix)
    amendment = propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="Extra work.",
        task_quantity=1,
        expected_version=booked.booking.version,
    )
    _approved, attempt = approve_scope_amendment(
        amendment_id=amendment.id, customer_id=booked.customer.id
    )
    return create_provider_order(attempt_id=attempt.id)


def _provider_payment(attempt: PaymentAttempt, status: str) -> ProviderPayment:
    return ProviderPayment(
        provider_payment_id=f"fake_amendment_webhook_{status}",
        provider_order_id=attempt.provider_order_id,
        amount_paise=attempt.gateway_amount_paise,
        currency=attempt.currency,
        status=status,
    )


def test_a_captured_provider_payment_authorizes_the_extra_work() -> None:
    attempt = _approved_with_provider_order("amend-webhook")

    apply_provider_payment(payment=_provider_payment(attempt, "captured"))

    attempt.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    amendment = ScopeAmendment.objects.get(price_revision__payment_attempt=attempt)
    assert amendment.status == ScopeAmendment.Status.AUTHORIZED
    assert WorkTask.objects.filter(
        scope_amendment_line__amendment=amendment, kind=WorkTask.Kind.AMENDMENT
    ).exists()
    assert PaymentAllocation.objects.filter(payment_attempt=attempt).count() == 1


def test_the_same_captured_payment_arriving_twice_authorizes_once() -> None:
    attempt = _approved_with_provider_order("amend-webhook-twice")
    payment = _provider_payment(attempt, "captured")

    apply_provider_payment(payment=payment)
    first = ScopeAmendment.objects.get(price_revision__payment_attempt=attempt)
    apply_provider_payment(payment=payment)

    second = ScopeAmendment.objects.get(id=first.id)
    assert second.version == first.version
    assert PaymentAllocation.objects.filter(payment_attempt=attempt).count() == 1
    assert WorkTask.objects.filter(kind=WorkTask.Kind.AMENDMENT).count() == 1


def test_a_failed_provider_payment_authorizes_nothing() -> None:
    attempt = _approved_with_provider_order("amend-webhook-failed")

    apply_provider_payment(payment=_provider_payment(attempt, "failed"))

    amendment = ScopeAmendment.objects.get(price_revision__payment_attempt=attempt)
    assert amendment.status == ScopeAmendment.Status.PAYMENT_PENDING
    assert not WorkTask.objects.filter(kind=WorkTask.Kind.AMENDMENT).exists()

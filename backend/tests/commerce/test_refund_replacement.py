"""Operations replacing a refund that failed pays what that refund owed, and nothing more."""

from datetime import timedelta

import pytest
from django.db import transaction
from django.utils import timezone

from apps.commerce.models import PaymentAllocation, Refund
from apps.commerce.services import request_unit_refund, submit_refund
from apps.commerce.services.refund_requests import (
    RefundRequest,
    request_refund,
    retry_failed_refund,
)
from apps.commerce.services.refunds import _apply_refund_provider_result
from apps.fulfilment.cancellation import cancel_booking
from apps.fulfilment.refunds import create_partial_refunds, refundable_unit_allocations
from tests.commerce.refund_support import answer_for, hold_refunds
from tests.fulfilment.conftest import BookedGroup, create_booked_group
from tests.fulfilment.test_group_cancellation import _two_unit_group
from tests.fulfilment.test_refund_attempt_integrity import (
    _in_progress_booking,
    _pay_for_an_amendment,
)

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

SHORT_NOTICE_FEE_PAISE = 9900


@pytest.fixture(autouse=True)
def _refunds_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    hold_refunds(monkeypatch)


def _cancel_with_fee(key: str) -> tuple[BookedGroup, Refund]:
    booked = create_booked_group(key_prefix=key)
    unit = booked.unit
    unit.requested_start = timezone.now() + timedelta(minutes=30)
    unit.save(update_fields=("requested_start",))
    _booking, [refund] = cancel_booking(
        booking_id=booked.booking.id,
        customer_id=booked.customer.id,
        expected_version=booked.booking.version,
        reason="last minute",
        idempotency_key=key,
    )
    return booked, refund


def _fail(refund: Refund) -> None:
    _apply_refund_provider_result(answer_for(refund, status="failed"), refund_id=refund.id)


def _replace(booked: BookedGroup, *unit_ids: object, key: str = "replace") -> Refund:
    return request_unit_refund(
        order_id=booked.order.id,
        unit_ids=list(unit_ids) or [booked.unit.id],  # type: ignore[arg-type]
        reason_code="operations_retry",
        idempotency_key=key,
        requested_by_id=booked.customer.id,
    )


def test_a_replacement_does_not_give_back_the_cancellation_fee() -> None:
    booked, failed = _cancel_with_fee("replace-fee")
    _fail(failed)

    replacement = _replace(booked)
    submit_refund(refund_id=replacement.id)

    assert replacement.amount_paise == failed.amount_paise
    allocations = PaymentAllocation.objects.filter(fulfilment_unit=booked.unit)
    kept = sum(row.amount_paise - row.refunded_paise for row in allocations)
    assert kept == SHORT_NOTICE_FEE_PAISE


def test_a_second_replacement_waits_for_the_first() -> None:
    booked, failed = _cancel_with_fee("replace-in-flight")
    _fail(failed)
    _replace(booked)

    with pytest.raises(ValueError, match="already on its way"):
        _replace(booked, key="replace-again")


def test_a_replacement_that_fails_too_owes_the_money_once() -> None:
    booked, failed = _cancel_with_fee("replace-twice")
    _fail(failed)
    _fail(_replace(booked))

    second = _replace(booked, key="replace-again")

    assert second.amount_paise == failed.amount_paise


def test_two_failed_refunds_of_one_visit_are_both_paid_again() -> None:
    booked = create_booked_group(key_prefix="replace-both")
    allocation = PaymentAllocation.objects.filter(fulfilment_unit=booked.unit).first()
    assert allocation is not None
    failed = [
        request_refund(
            attempt_id=allocation.payment_attempt_id,
            request=RefundRequest(
                amount_paise=amount,
                reason_code="test",
                idempotency_key=f"both-{amount}",
                order=booked.order,
                parts=[(allocation, amount)],
            ),
        )
        for amount in (300, 500)
    ]
    for refund in failed:
        _fail(refund)

    replacement = _replace(booked)

    assert replacement.amount_paise == 800
    for refund in failed:
        refund.refresh_from_db()
        assert refund.replaced_by_id == replacement.id


def test_a_failed_refund_of_two_visits_is_sent_again_as_one() -> None:
    booked, first, second = _two_unit_group("replace-shared")
    failed = _replace(booked, first.id, second.id, key="shared")
    _fail(failed)

    with pytest.raises(ValueError, match="other visits"):
        _replace(booked, first.id)

    assert retry_failed_refund(refund_id=failed.id, requested_by_id=None).amount_paise == (
        failed.amount_paise
    )


def test_visits_with_and_without_a_failed_refund_are_not_mixed() -> None:
    booked, first, second = _two_unit_group("replace-mixed")
    _booking, [refund] = cancel_booking(
        booking_id=first.booking.id,
        customer_id=booked.customer.id,
        expected_version=first.booking.version,
        reason="one of two",
        idempotency_key="replace-mixed",
    )
    _fail(refund)

    with pytest.raises(ValueError, match="separately"):
        _replace(booked, first.id, second.id)

    assert _replace(booked, first.id).amount_paise == refund.amount_paise


def test_extra_work_is_replaced_on_its_own_payment() -> None:
    booked = _in_progress_booking("replace-amendment")
    amendment = _pay_for_an_amendment(booked, key="replace-amendment-pay")
    with transaction.atomic():
        parts = refundable_unit_allocations(unit=booked.unit)
        refunds = create_partial_refunds(
            booking=booked.booking,
            unit=booked.unit,
            refund_amount_paise=sum(amount for _allocation, amount in parts),
            reason_code="test",
            requested_by_id=booked.customer.id,
            idempotency_key="replace-amendment",
        )
    by_attempt = {refund.payment_attempt_id: refund for refund in refunds}
    extra = by_attempt.pop(amendment.id)
    [original] = by_attempt.values()
    submit_refund(refund_id=original.id)
    _fail(extra)

    replacement = _replace(booked)

    assert replacement.payment_attempt_id == amendment.id
    assert replacement.amount_paise == extra.amount_paise


def test_an_ordinary_operations_refund_still_returns_everything_left() -> None:
    booked = create_booked_group(key_prefix="replace-none")

    refund = _replace(booked)

    allocations = PaymentAllocation.objects.filter(fulfilment_unit=booked.unit)
    assert refund.amount_paise == sum(row.amount_paise for row in allocations)

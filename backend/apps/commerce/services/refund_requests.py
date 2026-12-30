"""Asking for money back. Every refund row in the platform is created by `request_refund`.

One path means one set of rules: the same business event never pays twice, a refund the provider
refused can be paid again, a payment never returns more than it holds, and each refund stores
where its money goes. Submitting the refund and applying the provider's answer is in `refunds`.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from uuid import UUID

from django.db import transaction
from django.db.models import Q, Sum

from apps.commerce.models import (
    Order,
    PaymentAllocation,
    PaymentAttempt,
    Refund,
    RefundAllocation,
)
from apps.foundation.services import enqueue_outbox_event

from .base import PAYMENT_FINAL_STATES

#: Money promised back that has not arrived yet and may still arrive.
REFUND_IN_FLIGHT_STATES = (
    Refund.Status.REQUESTED,
    Refund.Status.SUBMITTED,
    Refund.Status.PROCESSING,
    Refund.Status.UNDER_REVIEW,
)

#: A payment that still holds money: captured, and not all of it returned.
PAYMENT_HOLDING_STATES = (
    PaymentAttempt.Status.CAPTURED,
    PaymentAttempt.Status.PARTIALLY_REFUNDED,
)

#: Payment lines, with how much of each can still go back.
RefundableParts = list[tuple[PaymentAllocation, int]]


@dataclass(frozen=True, slots=True)
class RefundRequest:
    """One reason to give money back.

    `idempotency_key` names the business event, not the amount: asking again for the same event
    returns the same refund, and two events of equal value are two refunds.
    """

    amount_paise: int
    reason_code: str
    idempotency_key: str
    requested_by_id: UUID | None = None
    order: Order | None = None
    #: The lines the money comes off. None means every line of the payment, in proportion.
    parts: RefundableParts | None = None
    #: The amount is a deposit and nothing else, so it goes back in full as cash.
    deposit_only: bool = False


def _event_refunds(*, attempt: PaymentAttempt, idempotency_key: str) -> list[Refund]:
    """Every refund asked for this event: the first one, and a new one after each refusal."""
    if not idempotency_key:
        return []
    names_event = re.compile(re.escape(idempotency_key) + r"(:r\d+)?")
    return [
        refund
        for refund in attempt.refunds.filter(idempotency_key__startswith=idempotency_key).order_by(
            "created_at", "id"
        )
        if names_event.fullmatch(refund.idempotency_key)
    ]


def split_across(parts: RefundableParts, amount_paise: int) -> list[int]:
    """Proportional shares that sum to exactly `amount_paise`, remainder handed out in order."""

    total = sum(available for _allocation, available in parts)
    if total <= 0:
        return [0 for _ in parts]
    shares = [amount_paise * available // total for _allocation, available in parts]
    remainder = amount_paise - sum(shares)
    for index, (_allocation, available) in enumerate(parts):
        if remainder <= 0:
            break
        add = min(available - shares[index], remainder)
        shares[index] += add
        remainder -= add
    return shares


def with_refundable_balance(allocations: list[PaymentAllocation]) -> RefundableParts:
    """What each line can still return, after refunds that succeeded and refunds on their way."""
    pending = dict(
        RefundAllocation.objects.filter(
            payment_allocation__in=allocations,
            refund__status__in=REFUND_IN_FLIGHT_STATES,
        )
        .order_by()
        .values_list("payment_allocation_id")
        .annotate(total=Sum("amount_paise"))
    )
    parts = [
        (
            allocation,
            allocation.amount_paise - allocation.refunded_paise - pending.get(allocation.id, 0),
        )
        for allocation in allocations
    ]
    return [(allocation, available) for allocation, available in parts if available > 0]


def _payments_for(unit_ids: Iterable[UUID]) -> list[UUID]:
    """The payments that really paid for these visits, in the order they are locked."""
    funding = PaymentAttempt.objects.filter(
        Q(funded_order__isnull=False) | Q(purpose=PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION),
        status__in=PAYMENT_HOLDING_STATES,
        duplicate_of__isnull=True,
        allocations__fulfilment_unit_id__in=list(unit_ids),
    )
    return sorted(set(funding.values_list("id", flat=True)), key=str)


def lock_payments(unit_ids: Iterable[UUID]) -> list[UUID]:
    """Lock every payment of these visits. Always before their refunds and their Order."""
    ids = _payments_for(unit_ids)
    list(PaymentAttempt.objects.select_for_update().filter(id__in=ids).order_by("id"))
    return ids


def refundable_allocations(*, unit_ids: Iterable[UUID], for_update: bool = True) -> RefundableParts:
    """The payment lines of these visits that can still go back, the oldest payment first.

    Only money that really paid for the visit counts: the booking's own payment and captured
    payments for extra work. A failed or expired try holds no money, and a duplicate payment is
    returned on its own.

    `for_update=False` is for reading the number. A path that goes on to write a refund keeps the
    default, which locks the payments before their lines — the order a settling refund takes them.
    """
    unit_ids = list(unit_ids)
    attempt_ids = lock_payments(unit_ids) if for_update else _payments_for(unit_ids)
    allocations = PaymentAllocation.objects.filter(
        payment_attempt_id__in=attempt_ids, fulfilment_unit_id__in=unit_ids
    ).order_by(
        "payment_attempt__created_at",
        "payment_attempt_id",
        "fulfilment_unit__position",
        "position",
        "id",
    )
    if for_update:
        allocations = allocations.select_for_update(of=("self",))
    return with_refundable_balance(list(allocations.select_related("payment_attempt")))


def group_by_payment(parts: RefundableParts) -> list[tuple[PaymentAttempt, RefundableParts]]:
    """The same lines, one group per payment, in the order they came."""
    grouped: dict[UUID, tuple[PaymentAttempt, RefundableParts]] = {}
    for allocation, available in parts:
        attempt = allocation.payment_attempt
        grouped.setdefault(attempt.id, (attempt, []))[1].append((allocation, available))
    return list(grouped.values())


def refresh_order_status(order_id: UUID) -> None:
    """Say on the Order where its money is: held, on its way back, or all returned."""
    order = Order.objects.select_for_update(of=("self",)).get(id=order_id)
    if order.refunds.filter(status__in=REFUND_IN_FLIGHT_STATES).exists():
        status = Order.Status.REFUNDING
    else:
        paid_by = PaymentAttempt.objects.filter(
            Q(id=order.payment_attempt_id) | Q(fulfilment_price_revisions__booking__order=order),
            status__in=PAYMENT_FINAL_STATES,
        )
        all_returned = (
            paid_by.exists() and not paid_by.exclude(status=PaymentAttempt.Status.REFUNDED).exists()
        )
        status = Order.Status.REFUNDED if all_returned else Order.Status.CONFIRMED
    if status != order.status:
        order.status = status
        order.version += 1
        order.save(update_fields=("status", "version", "updated_at"))


@transaction.atomic
def request_refund(*, attempt_id: UUID, request: RefundRequest) -> Refund:
    """Ask for part or all of one payment back.

    The same event always answers with the same refund while that refund can still pay. Only a
    refund the provider definitely refused is replaced, by a new row that says so. A refund under
    review is not replaced: the provider may have the money on its way already.
    """
    from .loyalty_funding import left_to_refund, split_refund_amounts  # noqa: PLC0415 - cycle

    attempt = PaymentAttempt.objects.select_for_update().get(id=attempt_id)
    earlier = _event_refunds(attempt=attempt, idempotency_key=request.idempotency_key)
    live = next((row for row in earlier if row.status != Refund.Status.FAILED), None)
    if live is not None:
        return live
    if attempt.status not in PAYMENT_FINAL_STATES:
        raise ValueError("Only a captured payment can be refunded.")
    if request.amount_paise <= 0:
        raise ValueError("A positive refund amount is required.")
    if request.amount_paise > left_to_refund(attempt).total_paise:
        raise ValueError("The refund exceeds the remaining refundable balance.")
    split = split_refund_amounts(
        attempt=attempt, refund_paise=request.amount_paise, deposit_only=request.deposit_only
    )
    key = request.idempotency_key
    refund = Refund.objects.create(
        order=request.order,
        payment_attempt=attempt,
        amount_paise=request.amount_paise,
        **split.refund_fields(),
        currency=attempt.currency,
        reason_code=request.reason_code,
        idempotency_key=f"{key}:r{len(earlier)}" if earlier else key,
        requested_by_id=request.requested_by_id,
    )
    Refund.objects.filter(id__in=[row.id for row in earlier], replaced_by__isnull=True).update(
        replaced_by=refund
    )
    parts = request.parts
    if parts is None:
        parts = with_refundable_balance(list(attempt.allocations.select_for_update()))
    RefundAllocation.objects.bulk_create(
        RefundAllocation(refund=refund, payment_allocation=allocation, amount_paise=share)
        for (allocation, _available), share in zip(
            parts, split_across(parts, request.amount_paise), strict=True
        )
        if share > 0
    )
    if request.order is not None:
        refresh_order_status(request.order.id)
        request.order.refresh_from_db(fields=("status", "version"))
    enqueue_outbox_event(
        aggregate_type="refund",
        aggregate_id=refund.id,
        event_type="refund.submission_requested",
        idempotency_key=f"refund-submit:{refund.id}",
        payload={"refund_id": str(refund.id)},
    )
    return refund


@transaction.atomic
def retry_failed_refund(*, refund_id: UUID, requested_by_id: UUID | None) -> Refund:
    """Pay again what a refund the provider refused did not. Returns the refund that replaces it.

    Asking twice returns the same replacement, and a replacement that was refused too is itself
    replaced. The new refund is for the same amount and the same lines.
    """
    failed = Refund.objects.select_related("order").get(id=refund_id)
    if failed.payment_attempt_id is None:
        raise ValueError("This refund has no payment to return money from.")
    # The payment first, then the refund: the same order as every other refund path.
    attempt = PaymentAttempt.objects.select_for_update().get(id=failed.payment_attempt_id)
    refunds = Refund.objects.select_for_update(of=("self",)).select_related("order")
    failed = refunds.get(id=refund_id)
    while failed.replaced_by_id is not None:
        failed = refunds.get(id=failed.replaced_by_id)
    if failed.status != Refund.Status.FAILED:
        if failed.id == refund_id:
            raise ValueError("Only a refund the provider refused can be sent again.")
        return failed
    rows = list(failed.allocations.select_related("payment_allocation"))
    parts = [(row.payment_allocation, row.amount_paise) for row in rows]
    available = {
        allocation.id: amount
        for allocation, amount in with_refundable_balance([line for line, _amount in parts])
    }
    if any(amount > available.get(allocation.id, 0) for allocation, amount in parts):
        raise ValueError("The refund exceeds the remaining refundable balance.")
    refund = request_refund(
        attempt_id=attempt.id,
        request=RefundRequest(
            amount_paise=failed.amount_paise,
            reason_code=failed.reason_code,
            idempotency_key=re.sub(r":r\d+$", "", failed.idempotency_key)
            or f"replaces:{failed.id}",
            requested_by_id=requested_by_id,
            order=failed.order,
            parts=parts or None,
            deposit_only=failed.coupon_share_paise == 0 and failed.coin_share_paise == 0,
        ),
    )
    Refund.objects.filter(id=failed.id).update(replaced_by=refund)
    return refund

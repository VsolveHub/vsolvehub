"""Money going back: requesting a refund, submitting it, and applying the provider's answer.

The two request commands are the two things a refund can be asked for: visits of an Order, or an
amount of a charge that has no Order. Both go through `refund_requests.request_refund`. Below them,
`submit_refund` talks to the provider and `_apply_refund_provider_result` is the single place a
refund's terminal state, the attempt's status, the Order status and the credit note are written.

The boundary: asking the provider what it thinks (the reconciliation sweeps) lives in
`reconciliation`, which calls into here.
"""

import logging
from collections import defaultdict
from dataclasses import dataclass
from uuid import UUID

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.carts.models import FulfilmentUnit
from apps.commerce.models import (
    FinancialException,
    Order,
    PaymentAttempt,
    Refund,
    RefundAllocation,
    TaxDocument,
)
from apps.commerce.providers import (
    PaymentProviderRejectedError,
    ProviderRefund,
    get_payment_provider,
)
from apps.foundation.services import enqueue_outbox_event

from .base import (
    _cancel_domain_booking_on_refund,
    _issue_document,
    _open_exception,
)
from .refund_requests import (
    REFUND_IN_FLIGHT_STATES,
    RefundableParts,
    RefundRequest,
    group_by_payment,
    lock_payments,
    refresh_order_status,
    refundable_allocations,
    request_refund,
)

logger = logging.getLogger(__name__)

#: A refund that is over. No answer from the provider may quietly change one of these.
REFUND_FINAL_STATES = (Refund.Status.SUCCEEDED, Refund.Status.FAILED)

#: Our own reference on a refund with no provider part. Never shown to a Customer.
WALLET_REFUND_PREFIX = "wallet:"


@dataclass(frozen=True, slots=True)
class OwedRefund:
    """What failed refunds of one payment still owe, by `PaymentAllocation` id."""

    payment_attempt_id: UUID
    refund_ids: frozenset[UUID]
    amounts: dict[UUID, int]


def _owed_after_failed_refund(unit_ids: set[UUID]) -> OwedRefund | None:
    """What to pay when these units have failed refunds nobody has made good yet.

    The next refund then replaces the failed ones and pays exactly what they owed together.
    "Everything still refundable" would also hand back the cancellation fee the Customer was
    rightly charged. Extra work approved during a visit is a separate payment, so each payment is
    replaced on its own, the oldest first.
    """
    failed = list(
        Refund.objects.filter(
            status=Refund.Status.FAILED,
            replaced_by__isnull=True,
            payment_attempt__isnull=False,
            allocations__payment_allocation__fulfilment_unit_id__in=unit_ids,
        )
        .distinct()
        .select_related("payment_attempt")
        .prefetch_related("allocations__payment_allocation")
    )
    if not failed:
        being_replaced = Refund.objects.filter(
            replaced_by__status__in=REFUND_IN_FLIGHT_STATES,
            allocations__payment_allocation__fulfilment_unit_id__in=unit_ids,
        )
        if being_replaced.exists():
            raise ValueError("A replacement for the failed refund is already on its way.")
        return None
    covered = {
        row.payment_allocation.fulfilment_unit_id
        for refund in failed
        for row in refund.allocations.all()
    }
    if covered - unit_ids:
        raise ValueError(
            "The failed refund also covered other visits. Send that refund again instead."
        )
    if covered != unit_ids:
        raise ValueError(
            "Some of these visits have a failed refund and some do not. Refund them separately."
        )
    payments = [item.payment_attempt for item in failed if item.payment_attempt is not None]
    payment_id = min(payments, key=lambda attempt: (attempt.created_at, str(attempt.id))).id
    of_payment = [refund for refund in failed if refund.payment_attempt_id == payment_id]
    amounts: dict[UUID, int] = defaultdict(int)
    for refund in of_payment:
        for row in refund.allocations.all():
            amounts[row.payment_allocation_id] += row.amount_paise
    return OwedRefund(
        payment_attempt_id=payment_id,
        refund_ids=frozenset(refund.id for refund in of_payment),
        amounts=dict(amounts),
    )


def _payment_to_refund(
    *, parts: RefundableParts, owed: OwedRefund | None
) -> tuple[PaymentAttempt, RefundableParts]:
    """Which payment these visits are refunded from, and how much of each line.

    A failed refund is made good first, on its own payment and for exactly what it owed. After
    that the booking's own payment, then each payment for extra work, the oldest first.
    """
    for attempt, attempt_parts in group_by_payment(parts):
        if owed is None:
            return attempt, attempt_parts
        if attempt.id == owed.payment_attempt_id:
            capped = [
                (allocation, min(available, owed.amounts.get(allocation.id, 0)))
                for allocation, available in attempt_parts
            ]
            return attempt, [(allocation, amount) for allocation, amount in capped if amount > 0]
    raise ValueError("The selected Fulfilment Units have no refundable balance.")


@transaction.atomic
def request_unit_refund(
    *,
    order_id: UUID,
    unit_ids: list[UUID],
    reason_code: str,
    idempotency_key: str,
    requested_by_id: UUID,
) -> Refund:
    """Operations gives back what these visits still hold. One payment per call."""
    order = Order.objects.select_related("booking_group").get(id=order_id)
    if order.booking_group_id is None:
        raise ValueError("Legacy singleton Orders cannot use unit refunds.")
    if order.payment_attempt_id is None:
        raise ValueError("The Order has no captured payment to refund.")
    requested_units = set(unit_ids)
    owned_units = set(
        FulfilmentUnit.objects.filter(
            booking_group_id=order.booking_group_id,
            id__in=requested_units,
        ).values_list("id", flat=True)
    )
    if not requested_units or owned_units != requested_units:
        raise ValueError("Every requested refund unit must belong to the Order's Booking Group.")
    # Taken before the balances are read, so two requests for the same visits run one by one.
    # Payments are always locked before their refunds and their Order.
    lock_payments(requested_units)
    order = Order.objects.select_for_update(of=("self",)).get(id=order_id)
    existing = (
        order.refunds.filter(idempotency_key=idempotency_key)
        .exclude(status=Refund.Status.FAILED)
        .first()
    )
    if existing is not None:
        return existing
    owed = _owed_after_failed_refund(requested_units)
    attempt, parts = _payment_to_refund(
        parts=refundable_allocations(unit_ids=requested_units), owed=owed
    )
    amount_paise = sum(amount for _allocation, amount in parts)
    if amount_paise <= 0:
        raise ValueError("The selected Fulfilment Units have no refundable balance.")
    refund = request_refund(
        attempt_id=attempt.id,
        request=RefundRequest(
            amount_paise=amount_paise,
            reason_code=reason_code,
            idempotency_key=idempotency_key,
            requested_by_id=requested_by_id,
            order=order,
            parts=parts,
        ),
    )
    if owed is not None:
        Refund.objects.filter(id__in=owed.refund_ids).update(replaced_by=refund)
    return refund


def request_standalone_refund(
    *,
    payment_attempt_id: UUID,
    amount_paise: int,
    reason_code: str,
    idempotency_key: str,
    requested_by_id: UUID | None = None,
    deposit_only: bool = False,
) -> Refund:
    """Refund part or all of a charge that has no Order or Fulfilment Units behind it.

    `idempotency_key` names the business event, so an overlapping sweep gets the refund it already
    asked for. See `refund_requests.request_refund` for every rule.
    """
    return request_refund(
        attempt_id=payment_attempt_id,
        request=RefundRequest(
            amount_paise=amount_paise,
            reason_code=reason_code,
            idempotency_key=idempotency_key,
            requested_by_id=requested_by_id,
            deposit_only=deposit_only,
        ),
    )


def gateway_refund_paise(refund: Refund) -> int:
    """The part the provider sends back. Refunds without a stored split went to it whole."""
    return (
        refund.amount_paise if refund.gateway_refund_paise is None else refund.gateway_refund_paise
    )


def queue_refund_submission(*, refund_id: UUID) -> None:
    """Send the refund to the provider after the current transaction commits, in its own task.

    `submit_refund` must commit its claim before it calls the provider, so it can never run
    inside somebody else's transaction. If the task cannot be queued, the `reconcile_refunds`
    sweep finds the refund still `REQUESTED` and queues it again.
    """

    def queue() -> None:
        from apps.commerce.tasks import submit_one_refund  # noqa: PLC0415

        try:
            submit_one_refund.delay(str(refund_id))
        except Exception:
            logger.exception(
                "Refund submission could not be queued; the refund sweep will retry it.",
                extra={"refund_id": str(refund_id)},
            )

    transaction.on_commit(queue)


def flag_refund_for_review(
    *,
    refund_id: UUID,
    code: str,
    kind: str = FinancialException.Kind.PROVIDER_AMBIGUITY,
    keep_status: bool = False,
    context: dict[str, object] | None = None,
) -> Refund:
    """Hand a refund to Operations without claiming anything about where the money is.

    A finished refund keeps its status: a late or confusing answer must not undo it. With
    `keep_status` an unfinished one does too, for a problem that is only in our reading of it.
    Operations sees one alert per refund and code, even after they have resolved it.
    """
    with transaction.atomic():
        locked = (
            Refund.objects.select_for_update(of=("self",))
            .select_related("payment_attempt")
            .get(id=refund_id)
        )
        if locked.status not in REFUND_FINAL_STATES:
            if not keep_status:
                locked.status = Refund.Status.UNDER_REVIEW
            locked.failure_code = code
            locked.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
            locked.save(update_fields=("status", "failure_code", "reconciliation_state"))
        if not FinancialException.objects.filter(refund=locked, code=code).exists():
            _open_exception(
                kind=kind,
                code=code,
                attempt=locked.payment_attempt,
                refund=locked,
                context=context,
            )
        return locked


def _claim_refund_submission(refund_id: UUID) -> bool:
    """Take the one chance to send this refund. True for exactly one caller, ever.

    `durable` refuses to run inside another transaction. The claim has to be on disk before the
    provider is called: if it could still roll back, the refund would look unsent and go twice.
    """
    with transaction.atomic(durable=True):
        locked = Refund.objects.select_for_update().get(id=refund_id)
        if locked.status != Refund.Status.REQUESTED:
            return False
        locked.status = Refund.Status.SUBMITTED
        locked.submitted_at = timezone.now()
        locked.save(update_fields=("status", "submitted_at"))
        return True


def _fail_rejected_refund(refund_id: UUID) -> Refund:
    """The provider refused outright, so no money moved."""
    with transaction.atomic():
        locked = _locked_with_payment(refund_id)
        if locked.status in REFUND_FINAL_STATES or locked.provider_refund_id:
            return locked
        locked.status = Refund.Status.FAILED
        locked.failure_code = "provider_refund_rejected"
        locked.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
        locked.completed_at = timezone.now()
        locked.save(
            update_fields=("status", "failure_code", "reconciliation_state", "completed_at")
        )
        _open_exception(
            kind=FinancialException.Kind.REFUND_FAILED,
            code="provider_refund_rejected",
            attempt=locked.payment_attempt,
            refund=locked,
        )
        if locked.order_id is not None:
            refresh_order_status(locked.order_id)
        return locked


def _settle_without_provider(refund: Refund, attempt: PaymentAttempt | None) -> Refund:
    """A refund of wallet money, coins or a coupon only, or one with no payment to refund."""
    if attempt is None or gateway_refund_paise(refund) > 0:
        return flag_refund_for_review(
            refund_id=refund.id,
            code="provider_payment_reference_missing",
            kind=FinancialException.Kind.REFUND_FAILED,
        )
    return _apply_refund_provider_result(
        ProviderRefund(
            provider_refund_id=f"{WALLET_REFUND_PREFIX}{refund.id}",
            provider_payment_id=attempt.provider_payment_id or f"internal:{attempt.id}",
            amount_paise=0,
            currency=refund.currency,
            status="processed",
        ),
        refund_id=refund.id,
    )


def submit_refund(*, refund_id: UUID) -> Refund:
    """Send one refund to the provider, at most once.

    The claim commits first, then the provider is called outside any transaction, then the answer
    is applied. If the answer is lost, the refund goes to review and `reconcile_refund` looks for
    it at the provider. It is never sent a second time.
    """
    refund = Refund.objects.select_related("payment_attempt").get(id=refund_id)
    if refund.status != Refund.Status.REQUESTED:
        return refund
    attempt = refund.payment_attempt
    gateway_amount = gateway_refund_paise(refund)
    if attempt is None or not attempt.provider_payment_id or gateway_amount == 0:
        return _settle_without_provider(refund, attempt)
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        from apps.stay.payment_policy import require_sandbox_provider  # noqa: PLC0415

        require_sandbox_provider(attempt.provider)
    provider = get_payment_provider(provider_code=attempt.provider)
    if not _claim_refund_submission(refund.id):
        refund.refresh_from_db()
        return refund
    try:
        provider_refund = provider.create_refund(
            provider_payment_id=attempt.provider_payment_id,
            amount_paise=gateway_amount,
            receipt=str(refund.id),
            # One key for the life of this row. A replacement refund is a new row, so a new key.
            idempotency_key=str(refund.id),
        )
    except Exception as exc:
        if isinstance(exc, PaymentProviderRejectedError):
            return _fail_rejected_refund(refund.id)
        # Anything else, expected or not: the provider may have the refund.
        logger.exception("Refund outcome unknown", extra={"refund_id": str(refund.id)})
        return flag_refund_for_review(refund_id=refund.id, code="provider_refund_ambiguous")
    return apply_known_refund_result(provider_refund, refund_id=refund.id)


def apply_known_refund_result(provider_refund: ProviderRefund, *, refund_id: UUID) -> Refund:
    """Apply an answer we asked for: keep the provider's id first, then settle the money.

    The id is saved on its own, so a failure while settling cannot lose the one thing that
    identifies the refund at the provider.
    """
    try:
        with transaction.atomic():
            locked = _locked_with_payment(refund_id)
            if (
                not locked.provider_refund_id
                and locked.status not in REFUND_FINAL_STATES
                and not _provider_refund_mismatch(locked, provider_refund)
            ):
                locked.provider_refund_id = provider_refund.provider_refund_id
                locked.status = Refund.Status.PROCESSING
                locked.save(update_fields=("provider_refund_id", "status"))
        return _apply_refund_provider_result(provider_refund, refund_id=refund_id)
    except Exception as exc:
        logger.exception("Refund answer could not be applied", extra={"refund_id": str(refund_id)})
        return flag_refund_for_review(
            refund_id=refund_id,
            code="refund_result_not_applied",
            context={
                "provider_refund_id": provider_refund.provider_refund_id,
                "provider_status": provider_refund.status,
                "error": str(exc)[:200],
            },
        )


def _provider_refund_mismatch(refund: Refund, provider_refund: ProviderRefund) -> str:
    """Name what does not match between our refund and the provider's, or "" when it is ours."""
    attempt = refund.payment_attempt
    if attempt is None:
        raise ValueError("The provider refund has no payment attempt.")
    expected_payment = attempt.provider_payment_id or f"internal:{attempt.id}"
    if refund.provider_refund_id not in ("", provider_refund.provider_refund_id):
        return "refund_id"
    if provider_refund.provider_payment_id != expected_payment:
        return "payment_id"
    if provider_refund.amount_paise != gateway_refund_paise(refund):
        return "amount"
    if provider_refund.currency != refund.currency:
        return "currency"
    if provider_refund.receipt not in ("", str(refund.id)):
        return "receipt"
    return ""


def _local_refund_id(provider_refund: ProviderRefund) -> UUID:
    """Which of our refunds a provider event is about.

    By the provider's id, or by the receipt when the event arrives before we have saved that id.
    """
    refunds = Refund.objects.filter(
        payment_attempt__provider_payment_id=provider_refund.provider_payment_id
    )
    found = refunds.filter(provider_refund_id=provider_refund.provider_refund_id).first()
    if found is None and provider_refund.receipt:
        try:
            found = refunds.filter(id=UUID(provider_refund.receipt)).first()
        except ValueError:
            found = None
    if found is None:
        raise Refund.DoesNotExist("No local refund matches the provider refund.")
    return found.id


def _still_fits(refund: Refund) -> bool:
    """Whether a refund we had written off can still be booked, after any that replaced it."""
    attempt = refund.payment_attempt
    if attempt is None:
        return False
    others = attempt.refunds.exclude(status=Refund.Status.FAILED).exclude(id=refund.id)
    committed = others.aggregate(total=Sum("amount_paise"))["total"] or 0
    if committed + refund.amount_paise > attempt.amount_paise:
        return False
    for row in refund.allocations.select_related("payment_allocation"):
        taken = (
            RefundAllocation.objects.filter(
                payment_allocation=row.payment_allocation, refund__in=others
            ).aggregate(total=Sum("amount_paise"))["total"]
            or 0
        )
        if taken + row.amount_paise > row.payment_allocation.amount_paise:
            return False
    return True


def _book_refund_allocations(refund: Refund) -> list[RefundAllocation]:
    """Add a succeeded refund to each payment allocation it covers, never past the allocation."""
    allocations = list(refund.allocations.select_for_update().select_related("payment_allocation"))
    for refund_allocation in allocations:
        payment_allocation = refund_allocation.payment_allocation
        next_refunded = payment_allocation.refunded_paise + refund_allocation.amount_paise
        if next_refunded > payment_allocation.amount_paise:
            raise ValueError("The provider refund exceeds its immutable allocation.")
        payment_allocation.refunded_paise = next_refunded
        payment_allocation.save(update_fields=("refunded_paise",))
    return allocations


def _settle_succeeded_refund(refund: Refund) -> None:
    """Book a refund the provider has processed. Runs once: the caller holds the row lock."""
    # Locked, so two refunds of one payment that succeed together both count.
    if refund.payment_attempt_id is None:
        raise ValueError("The provider refund has no payment attempt.")
    attempt = PaymentAttempt.objects.select_for_update().get(id=refund.payment_attempt_id)
    refund.payment_attempt = attempt
    allocations = _book_refund_allocations(refund)
    refund.status = Refund.Status.SUCCEEDED
    refund.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
    refund.failure_code = ""
    refund.completed_at = timezone.now()
    from .loyalty_funding import (  # noqa: PLC0415
        apply_refund_to_loyalty,
        captured_value_paise,
        return_coupon_if_fully_refunded,
    )

    apply_refund_to_loyalty(refund=refund)
    # Measured against what the payment really held: a payment that landed after its wallet share
    # and coins had gone back is fully refunded once its card money is returned.
    refunded_total = refund.amount_paise + (
        attempt.refunds.filter(status=Refund.Status.SUCCEEDED)
        .exclude(id=refund.id)
        .aggregate(total=Sum("amount_paise"))["total"]
        or 0
    )
    fully_refunded = refunded_total >= captured_value_paise(attempt)
    attempt.status = (
        PaymentAttempt.Status.REFUNDED
        if fully_refunded
        else PaymentAttempt.Status.PARTIALLY_REFUNDED
    )
    attempt.version += 1
    attempt.save(update_fields=("status", "version", "updated_at"))
    return_coupon_if_fully_refunded(attempt=attempt)
    if refund.order is not None:
        _issue_document(
            order=refund.order,
            attempt=attempt,
            kind=TaxDocument.Kind.CREDIT_NOTE,
            refund_id=refund.id,
            allocations=[item.payment_allocation for item in allocations],
            total_paise=refund.amount_paise,
            allocation_amounts={
                item.payment_allocation_id: item.amount_paise for item in allocations
            },
        )
    from apps.stay.documents import issue_stay_credit_note  # noqa: PLC0415

    issue_stay_credit_note(refund)
    if fully_refunded:
        _cancel_domain_booking_on_refund(attempt=attempt, refund=refund)
    if refund.notifies_on_completion:
        from .refund_summary import home_booking_of  # noqa: PLC0415

        if home_booking_of(refund) is not None:
            enqueue_outbox_event(
                aggregate_type="refund",
                aggregate_id=refund.id,
                event_type="refund.completed",
                idempotency_key=f"refund-completed:{refund.id}",
                payload={"refund_id": str(refund.id)},
            )


def _locked_with_payment(refund_id: UUID) -> Refund:
    """Lock a refund, and its payment first: the order every path that writes a refund uses."""
    refunds = Refund.objects.select_related("payment_attempt", "order")
    payment_id = refunds.get(id=refund_id).payment_attempt_id
    if payment_id is not None:
        PaymentAttempt.objects.select_for_update().get(id=payment_id)
    return refunds.select_for_update(of=("self",)).get(id=refund_id)


def _answer_to_finished_refund(
    refund: Refund, *, says_paid: bool, says_failed: bool
) -> Refund | None:
    """Deal with news about a refund that is already over. None means it should be booked."""
    if refund.status == Refund.Status.SUCCEEDED:
        if not says_failed:
            return refund
        return flag_refund_for_review(
            refund_id=refund.id,
            code="provider_refund_failed_after_success",
            kind=FinancialException.Kind.REFUND_FAILED,
        )
    if not says_paid:
        return refund
    fits = _still_fits(refund)
    flag_refund_for_review(
        refund_id=refund.id,
        code="provider_refund_paid_after_failure",
        context={"recorded_as_paid": fits},
    )
    return None if fits else refund


@transaction.atomic
def _apply_refund_provider_result(
    provider_refund: ProviderRefund, *, refund_id: UUID | None = None
) -> Refund:
    """Write what the provider says about a refund. The only place a refund is settled.

    Answers arrive twice, late and out of order, so each one is checked against where the refund
    already is. A succeeded refund never moves. A failed one only moves if the provider says it
    paid after all, and Operations is always told.
    """
    refund = _locked_with_payment(refund_id or _local_refund_id(provider_refund))
    mismatch = _provider_refund_mismatch(refund, provider_refund)
    if mismatch:
        return flag_refund_for_review(
            refund_id=refund.id,
            code="provider_refund_mismatch",
            kind=FinancialException.Kind.AMOUNT_MISMATCH,
            context={
                "differs": mismatch,
                "provider_refund_id": provider_refund.provider_refund_id,
                "provider_status": provider_refund.status,
                "provider_amount_paise": provider_refund.amount_paise,
            },
        )
    normalized = provider_refund.status.lower()
    says_paid = normalized in ("processed", "succeeded")
    says_failed = normalized in ("failed", "rejected")
    if refund.status in REFUND_FINAL_STATES:
        unchanged = _answer_to_finished_refund(refund, says_paid=says_paid, says_failed=says_failed)
        if unchanged is not None:
            return unchanged
    refund.provider_refund_id = provider_refund.provider_refund_id
    refund.submitted_at = refund.submitted_at or timezone.now()
    if says_paid:
        _settle_succeeded_refund(refund)
    elif says_failed:
        refund.status = Refund.Status.FAILED
        refund.failure_code = "provider_refund_failed"
        refund.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
        refund.completed_at = timezone.now()
        _open_exception(
            kind=FinancialException.Kind.REFUND_FAILED,
            code="provider_refund_failed",
            attempt=refund.payment_attempt,
            refund=refund,
        )
    else:
        refund.status = Refund.Status.PROCESSING
        refund.reconciliation_state = PaymentAttempt.ReconciliationState.PENDING
        refund.failure_code = ""
    refund.save(
        update_fields=(
            "provider_refund_id",
            "submitted_at",
            "status",
            "reconciliation_state",
            "failure_code",
            "completed_at",
        )
    )
    if refund.order_id is not None:
        refresh_order_status(refund.order_id)
    return refund

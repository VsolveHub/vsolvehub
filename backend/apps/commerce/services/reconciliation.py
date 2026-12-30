"""Inbound provider truth: the verified webhook record, and the pull-based repair sweeps.

Two directions onto the same state. The webhook half records what the provider pushed —
exactly once, content-checked — and replays it through the ordinary payment and refund commands.
The reconcile half is what runs when nothing was pushed, or what was pushed was lost: it asks the
provider for the order, the payments and the refund, and drives the local record to whatever the
answer was.

Neither half writes payment state itself. Both delegate to `payments`, `capture` and `refunds` so
that a webhook and a sweep can never disagree about what capture means.
"""

from collections.abc import Iterable
from datetime import datetime, timedelta
from uuid import UUID

from django.db import transaction
from django.utils import timezone

from apps.commerce.models import (
    FinancialException,
    PaymentAttempt,
    PaymentWebhook,
    Refund,
)
from apps.commerce.providers import (
    FakePaymentProvider,
    PaymentProviderAmbiguousError,
    PaymentProviderError,
    ProviderPayment,
    ProviderRefund,
    get_payment_provider,
)
from apps.foundation.services import enqueue_outbox_event

from .base import _open_exception
from .capture import apply_provider_payment
from .payment_summary import OPEN_PAYMENT_STATES
from .payments import create_provider_order
from .refunds import (
    _apply_refund_provider_result,
    apply_known_refund_result,
    flag_refund_for_review,
    queue_refund_submission,
)

#: Far longer than the provider timeouts, so a submission this old is not still running.
REFUND_SUBMISSION_GRACE = timedelta(minutes=10)


@transaction.atomic
def record_verified_webhook(
    *,
    provider: str,
    event_id: str,
    event_type: str,
    payload_sha256: str,
    event_data: dict[str, object],
) -> tuple[PaymentWebhook, bool]:
    webhook, created = PaymentWebhook.objects.get_or_create(
        provider=provider,
        provider_event_id=event_id,
        defaults={
            "event_type": event_type,
            "signature_verified": True,
            "payload_sha256": payload_sha256,
            "event_data": event_data,
        },
    )
    if not created and webhook.payload_sha256 != payload_sha256:
        raise ValueError("The provider event identifier was reused with different content.")
    if created:
        enqueue_outbox_event(
            aggregate_type="payment_webhook",
            aggregate_id=webhook.id,
            event_type="payment.webhook_received",
            idempotency_key=f"payment-webhook:{provider}:{event_id}",
            payload={"payment_webhook_id": str(webhook.id)},
        )
    return webhook, created


def _payment_from_event(webhook: PaymentWebhook) -> ProviderPayment:
    data = webhook.event_data
    return ProviderPayment(
        provider_payment_id=str(data["provider_payment_id"]),
        provider_order_id=str(data["provider_order_id"]),
        amount_paise=int(data["amount_paise"]),
        currency=str(data["currency"]),
        status=str(data["status"]),
        failure_reason=str(data.get("failure_reason") or ""),
    )


@transaction.atomic
def process_payment_webhook(*, webhook_id: UUID) -> PaymentWebhook:
    webhook = PaymentWebhook.objects.select_for_update().get(id=webhook_id)
    if webhook.status in (PaymentWebhook.Status.PROCESSED, PaymentWebhook.Status.IGNORED):
        return webhook
    try:
        if webhook.event_type in (
            "payment.authorized",
            "payment.captured",
            "payment.failed",
        ):
            payment = _payment_from_event(webhook)
            if webhook.provider == FakePaymentProvider.code:
                FakePaymentProvider.record_payment(
                    provider_payment_id=payment.provider_payment_id,
                    provider_order_id=payment.provider_order_id,
                    amount_paise=payment.amount_paise,
                    currency=payment.currency,
                    status=payment.status,
                )
            apply_provider_payment(payment=payment, provider_code=webhook.provider)
            webhook.status = PaymentWebhook.Status.PROCESSED
        elif webhook.event_type in ("refund.processed", "refund.failed"):
            _apply_refund_provider_result(
                ProviderRefund(
                    provider_refund_id=str(webhook.event_data["provider_refund_id"]),
                    provider_payment_id=str(webhook.event_data["provider_payment_id"]),
                    amount_paise=int(webhook.event_data["amount_paise"]),
                    currency=str(webhook.event_data["currency"]),
                    status=str(webhook.event_data["status"]),
                    receipt=str(webhook.event_data.get("receipt") or ""),
                )
            )
            webhook.status = PaymentWebhook.Status.PROCESSED
        else:
            webhook.status = PaymentWebhook.Status.IGNORED
    except (KeyError, ValueError, PaymentAttempt.DoesNotExist, Refund.DoesNotExist) as exc:
        webhook.status = PaymentWebhook.Status.FAILED
        webhook.processing_error = str(exc)[:500]
        webhook.save(update_fields=("status", "processing_error"))
        raise
    webhook.processed_at = timezone.now()
    webhook.processing_error = ""
    webhook.save(update_fields=("status", "processed_at", "processing_error"))
    return webhook


def _payments_to_apply(
    *, attempt: PaymentAttempt, payments: Iterable[ProviderPayment]
) -> list[ProviderPayment]:
    """Which of an order's payments change anything.

    Every capture, not only one: the first pays, and any other was paid by mistake and goes back.
    The payment we already recorded comes first, so it keeps paying. With no capture, the try
    that got furthest.
    """
    found = list(payments)
    captured = [payment for payment in found if payment.status == "captured"]
    if captured:
        return sorted(
            captured, key=lambda item: item.provider_payment_id != attempt.provider_payment_id
        )
    priority = {"failed": 0, "authorized": 1}
    return sorted(found, key=lambda item: priority.get(item.status, -1))[-1:]


def reconcile_payment_attempt(*, attempt_id: UUID) -> PaymentAttempt:
    attempt = PaymentAttempt.objects.get(id=attempt_id)
    if not attempt.provider_order_id:
        provider = get_payment_provider(provider_code=attempt.provider)
        try:
            matching_orders = provider.find_orders_by_receipt(receipt=str(attempt.id))
        except PaymentProviderError:
            matching_orders = ()
        if len(matching_orders) > 1:
            with transaction.atomic():
                locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
                locked.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
                locked.failure_code = "multiple_provider_orders"
                locked.version += 1
                locked.save(
                    update_fields=(
                        "reconciliation_state",
                        "failure_code",
                        "version",
                        "updated_at",
                    )
                )
                _open_exception(
                    kind=FinancialException.Kind.PROVIDER_AMBIGUITY,
                    code="multiple_provider_orders",
                    attempt=locked,
                )
                return locked
        if matching_orders:
            provider_order = matching_orders[0]
            if (
                provider_order.amount_paise != attempt.gateway_amount_paise
                or provider_order.currency != attempt.currency
            ):
                with transaction.atomic():
                    locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
                    locked.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
                    locked.failure_code = "reconciled_order_amount_mismatch"
                    locked.version += 1
                    locked.save(
                        update_fields=(
                            "reconciliation_state",
                            "failure_code",
                            "version",
                            "updated_at",
                        )
                    )
                    _open_exception(
                        kind=FinancialException.Kind.AMOUNT_MISMATCH,
                        code="reconciled_order_amount_mismatch",
                        attempt=locked,
                    )
                    return locked
            with transaction.atomic():
                locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
                locked.provider_order_id = provider_order.provider_order_id
                locked.status = PaymentAttempt.Status.CREATED
                locked.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
                locked.failure_code = ""
                locked.version += 1
                locked.save(
                    update_fields=(
                        "provider_order_id",
                        "status",
                        "reconciliation_state",
                        "failure_code",
                        "version",
                        "updated_at",
                    )
                )
                attempt = locked
        else:
            return create_provider_order(attempt_id=attempt.id)
    provider = get_payment_provider(provider_code=attempt.provider)
    try:
        payments = provider.fetch_order_payments(provider_order_id=attempt.provider_order_id)
    except PaymentProviderError:
        with transaction.atomic():
            locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
            if locked.status not in OPEN_PAYMENT_STATES:
                # Already settled: this was only a check for a second payment, and no answer says
                # nothing is wrong. The next round asks again.
                return locked
            locked.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
            locked.version += 1
            locked.save(update_fields=("reconciliation_state", "version", "updated_at"))
            _open_exception(
                kind=FinancialException.Kind.PROVIDER_AMBIGUITY,
                code="payment_reconciliation_failed",
                attempt=locked,
            )
            return locked
    for payment in _payments_to_apply(attempt=attempt, payments=payments):
        apply_provider_payment(payment=payment, provider_code=attempt.provider)
    return PaymentAttempt.objects.get(id=attempt.id)


def abandoned_submission_cutoff() -> datetime:
    """A submission claimed before this moment is no longer running: its worker is gone."""
    return timezone.now() - REFUND_SUBMISSION_GRACE


def reconcile_refund(*, refund_id: UUID) -> Refund:
    """Find out from the provider where a refund is. Never sends one a second time."""
    refund = Refund.objects.select_related("payment_attempt").get(id=refund_id)
    attempt = refund.payment_attempt
    if refund.status == Refund.Status.SUCCEEDED:
        return refund
    if refund.status == Refund.Status.REQUESTED:
        # Not sent yet, so sending it is safe. It goes in its own task, after this transaction.
        queue_refund_submission(refund_id=refund.id)
        return refund
    if attempt is None or not attempt.provider_payment_id:
        return refund
    if not refund.provider_refund_id:
        return _find_sent_refund(refund=refund, attempt=attempt)
    provider = get_payment_provider(provider_code=attempt.provider)
    try:
        provider_refund = provider.fetch_refund(provider_refund_id=refund.provider_refund_id)
    except PaymentProviderError as exc:
        return flag_refund_for_review(
            refund_id=refund.id,
            code="refund_reconciliation_failed",
            # No answer says nothing about the refund, so it stays where it was.
            keep_status=isinstance(exc, PaymentProviderAmbiguousError),
        )
    return apply_known_refund_result(provider_refund, refund_id=refund.id)


def _find_sent_refund(*, refund: Refund, attempt: PaymentAttempt) -> Refund:
    """Look for a refund whose answer we never got, by the receipt we sent with it.

    Finding nothing does not prove that no money was sent, so it stays with Operations and is not
    sent again.
    """
    if refund.status == Refund.Status.FAILED:
        return refund
    if (
        refund.status == Refund.Status.SUBMITTED
        and refund.submitted_at is not None
        and refund.submitted_at > abandoned_submission_cutoff()
    ):
        # The call may still be running.
        return refund
    provider = get_payment_provider(provider_code=attempt.provider)
    try:
        matches = provider.find_refunds_by_receipt(
            provider_payment_id=attempt.provider_payment_id, receipt=str(refund.id)
        )
    except PaymentProviderError:
        return flag_refund_for_review(refund_id=refund.id, code="refund_reconciliation_failed")
    if not matches:
        return flag_refund_for_review(refund_id=refund.id, code="provider_refund_not_found")
    if len(matches) > 1:
        return flag_refund_for_review(
            refund_id=refund.id,
            code="multiple_provider_refunds",
            context={"provider_refund_ids": [match.provider_refund_id for match in matches]},
        )
    return apply_known_refund_result(matches[0], refund_id=refund.id)

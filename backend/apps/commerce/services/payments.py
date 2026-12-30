"""Starting a charge: the locked pre-flight, the `PaymentAttempt`, and its provider order.

Everything from "the Customer pressed pay" up to the moment a provider order exists and the
Customer can be sent to the gateway. The boundary is the gateway callback: what happens once
money actually lands belongs to `capture`, not here.
"""

from datetime import datetime, timedelta
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.assignments.models import Reservation
from apps.carts.models import BookingGroup, CheckoutSession, FulfilmentUnit
from apps.commerce.models import (
    FinancialException,
    PaymentAllocation,
    PaymentAttempt,
)
from apps.commerce.providers import (
    PaymentProviderAmbiguousError,
    PaymentProviderRejectedError,
    get_payment_provider,
)
from apps.foundation.services import enqueue_outbox_event
from apps.identity.models import User
from apps.loyalty import exceptions as loyalty_exceptions
from apps.loyalty.models import CouponUse

from .base import PAYMENT_START_SAFETY_SECONDS, _open_exception
from .customer_payments import (
    NO_FUNDING,
    CustomerPayment,
    FundingRequest,
    ReferenceKind,
    load_customer_payment,
)


def _locked_payment_context(
    *, checkout_id: UUID, customer_id: UUID, expected_checkout_version: int
) -> tuple[CheckoutSession, BookingGroup, list[FulfilmentUnit], list[Reservation]]:
    checkout = (
        CheckoutSession.objects.select_for_update(of=("self",))
        .select_related("quote", "booking_group")
        .get(id=checkout_id, customer_id=customer_id)
    )
    group = checkout.booking_group
    if group is None:
        raise ValueError("Legacy singleton checkouts cannot start a group payment.")
    group = BookingGroup.objects.select_for_update().get(id=group.id)
    if checkout.version != expected_checkout_version:
        raise ValueError("The checkout changed. Refresh before starting payment.")
    if (
        checkout.status
        not in (
            CheckoutSession.Status.PARTNER_COMMITTED,
            CheckoutSession.Status.PAYMENT_PENDING,
        )
        or group.status != BookingGroup.Status.PAYMENT_PENDING
    ):
        raise ValueError("Payment is unavailable until every required Partner commits.")
    now = timezone.now()
    if checkout.expires_at <= now + timedelta(seconds=PAYMENT_START_SAFETY_SECONDS):
        raise ValueError("The Partner holds are too close to expiry to start payment.")
    units = list(group.units.select_for_update().prefetch_related("lines").order_by("position"))
    if not units:
        raise ValueError("The Booking Group has no Fulfilment Units.")
    # Live holds only. A unit whose first Partner undid an acceptance keeps that released
    # reservation as history beside the second Partner's live one; counting both read as
    # "two holds for one unit" and refused payment for a group that was fully committed.
    reservations = list(
        Reservation.objects.select_for_update()
        .filter(
            fulfilment_unit__booking_group=group,
            status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
        )
        .order_by("fulfilment_unit__position")
    )
    if (
        len(reservations) != len(units)
        or any(reservation.status != Reservation.Status.TENTATIVE for reservation in reservations)
        or min(reservation.expires_at for reservation in reservations)
        <= now + timedelta(seconds=PAYMENT_START_SAFETY_SECONDS)
    ):
        raise ValueError("Every Fulfilment Unit must have a live Partner hold before payment.")
    if sum(unit.total_paise for unit in units) != checkout.quote.total_paise:
        raise ValueError("The Fulfilment Unit totals do not reconcile to the selected quote.")
    return checkout, group, units, reservations


@transaction.atomic
def initiate_payment_attempt(
    *,
    checkout_id: UUID,
    customer_id: UUID,
    expected_checkout_version: int,
    idempotency_key: str,
    wallet_amount_paise: int = 0,
    coin_burn_amount: int = 0,
    coupon_code: str | None = None,
    expected_to_pay_paise: int | None = None,
) -> PaymentAttempt:
    checkout, group, units, reservations = _locked_payment_context(
        checkout_id=checkout_id,
        customer_id=customer_id,
        expected_checkout_version=expected_checkout_version,
    )
    active_attempt = checkout.payment_attempts.filter(
        status__in=(
            PaymentAttempt.Status.PROVIDER_PENDING,
            PaymentAttempt.Status.CREATED,
            PaymentAttempt.Status.AUTHORIZED,
        )
    ).first()
    if active_attempt is not None:
        if active_attempt.idempotency_key == idempotency_key:
            return active_attempt
        raise ValueError("A payment attempt is already active for this checkout.")

    from .loyalty_funding import reserve_payment_funding  # noqa: PLC0415 - import cycle
    from .payment_preview import quote_expected_funding  # noqa: PLC0415 - import cycle

    order_total = checkout.quote.total_paise
    # What the Customer asked for now, a blank code included, replaces what they chose at
    # checkout. A request that does not mention a coupon keeps the one chosen there.
    chosen_code = (checkout.coupon_code if coupon_code is None else coupon_code).strip().upper()
    if chosen_code or expected_to_pay_paise is not None:
        payment = load_customer_payment(
            kind=ReferenceKind.CHECKOUT, reference_id=checkout.id, customer=checkout.customer
        )
    else:
        # Categories and partners only matter to a coupon, so a payment without one skips them.
        payment = CustomerPayment(
            purpose=PaymentAttempt.Purpose.BOOKING_GROUP,
            amount_paise=order_total,
            deposit_paise=0,
            discount_parts=(),
            partner_phones=frozenset(),
        )
    # A coupon that no longer applies, or is worth something else, is refused here together with
    # the fresh amounts. The full price is charged only when the Customer asks for it.
    funding = quote_expected_funding(
        customer=checkout.customer,
        payment=payment,
        coupon_code=chosen_code,
        wallet_amount_paise=wallet_amount_paise,
        coin_burn_amount=coin_burn_amount,
        expected_to_pay_paise=expected_to_pay_paise,
    )
    if (
        chosen_code
        and chosen_code == checkout.coupon_code
        and expected_to_pay_paise is None
        and funding.coupon_discount_paise != checkout.coupon_discount_paise
    ):
        raise ValueError(
            "The saved offer changed. Refresh checkout and confirm the updated total again."
        )
    attempt = PaymentAttempt.objects.create(
        checkout=checkout,
        booking_group=group,
        quote=checkout.quote,
        idempotency_key=idempotency_key,
        provider=settings.PAYMENT_PROVIDER,
        amount_paise=order_total,
        wallet_reserved_paise=funding.wallet_paise,
        coins_burned=funding.coins,
        coin_discount_paise=funding.coin_discount_paise,
        coupon_discount_paise=funding.coupon_discount_paise,
        currency=checkout.quote.currency,
        expires_at=min(reservation.expires_at for reservation in reservations),
    )
    reserve_payment_funding(attempt=attempt, customer=checkout.customer, funding=funding)
    allocation_total = 0
    for unit in units:
        unit_lines = list(unit.lines.order_by("position"))
        if sum(line.amount_paise for line in unit_lines) != unit.total_paise:
            raise ValueError("A Fulfilment Unit does not reconcile to its immutable lines.")
        for line in unit_lines:
            PaymentAllocation.objects.create(
                payment_attempt=attempt,
                fulfilment_unit=unit,
                fulfilment_line=line,
                position=line.position,
                amount_paise=line.amount_paise,
                currency=line.currency,
                line_snapshot={
                    "kind": line.kind,
                    "code": line.code,
                    "label": line.label,
                    "quantity": line.quantity,
                    "snapshot": line.snapshot,
                },
            )
            allocation_total += line.amount_paise
    if allocation_total != attempt.amount_paise:
        raise ValueError("Payment allocations do not reconcile to the payment total.")
    checkout.status = CheckoutSession.Status.PAYMENT_PENDING
    checkout.version += 1
    # So a retry starts from the latest choice, not from the first one.
    checkout.coupon_code = chosen_code
    checkout.coupon_discount_paise = funding.coupon_discount_paise
    checkout.save(update_fields=("status", "version", "coupon_code", "coupon_discount_paise"))
    if attempt.gateway_amount_paise == 0:
        from .capture import complete_if_nothing_to_pay  # noqa: PLC0415

        complete_if_nothing_to_pay(attempt=attempt)
        return attempt
    enqueue_outbox_event(
        aggregate_type="payment_attempt",
        aggregate_id=attempt.id,
        event_type="payment_attempt.order_requested",
        idempotency_key=f"payment-order:{attempt.id}",
        payload={"payment_attempt_id": str(attempt.id)},
    )
    return attempt


def can_resume(attempt: PaymentAttempt | None) -> bool:
    """Whether the Customer can carry on with this payment, or needs a new one.

    A payment that failed or expired can never be opened again, and one that was taken and sent
    back is over too. Handing either back would leave the Customer on a payment screen that cannot
    take their money.
    """
    return attempt is not None and attempt.status in (
        PaymentAttempt.Status.PROVIDER_PENDING,
        PaymentAttempt.Status.CREATED,
        PaymentAttempt.Status.AUTHORIZED,
    )


def ensure_same_funding(attempt: PaymentAttempt, funding: FundingRequest) -> None:
    """Guard for a start function that is about to hand back a payment already in progress.

    Asking for nothing new resumes it as it is. Asking for a different coupon or coin amount is
    refused: returning the old attempt would charge an amount the customer did not agree to.
    """
    expected = funding.expected_to_pay_paise
    if expected is not None and expected != attempt.gateway_amount_paise:
        raise loyalty_exceptions.payment_already_started()
    if not funding:
        return
    held_code = (
        CouponUse.objects.filter(payment_attempt=attempt)
        .values_list("coupon__code", flat=True)
        .first()
        or ""
    )
    if (funding.coupon_code, funding.coin_burn_amount) != (held_code, attempt.coins_burned):
        raise loyalty_exceptions.payment_already_started()


@transaction.atomic
def initiate_standalone_payment_attempt(
    *,
    purpose: str,
    amount_paise: int,
    idempotency_key: str,
    currency: str = "INR",
    expires_at: datetime | None = None,
    customer: User | None = None,
    reference: tuple[ReferenceKind, UUID] | None = None,
    funding_request: FundingRequest = NO_FUNDING,
    retry_of: PaymentAttempt | None = None,
) -> PaymentAttempt:
    """Start a charge that has no `CheckoutSession` behind it.

    The generalisation of what `fulfilment.amendments.approve_scope_amendment` was already doing
    by hand: a post-cart charge still needs a `PaymentAttempt`, a provider order and the same
    reconciliation machinery, and the only thing it lacks is a cart. Extracted here when M2's
    unlock, visit plan and stage funding became the third, fourth and fifth caller — five copies
    of "create the attempt and enqueue its order" is five places for the outbox key to drift.

    The caller owns idempotency. Every M2 caller runs inside `execute_idempotent` or holds a row
    lock on the aggregate it is charging for, so a second attempt for one unlock or one plan is
    refused before it reaches here.

    A coupon and V Coins can leave nothing to pay. No provider order is requested then, and a
    caller that takes a `funding_request` must call `capture.complete_if_nothing_to_pay` once it
    has linked the attempt to what it pays for.

    `retry_of` is the earlier payment for the same thing. If that one is taken after all, its money
    goes back and the Customer sees it next to this payment.
    """
    if purpose not in PaymentAttempt.CHECKOUT_FREE_PURPOSES:
        raise ValueError("This purpose requires a Checkout.")
    if amount_paise <= 0:
        raise ValueError("A payment attempt needs a positive amount.")
    if purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        from apps.stay.payment_policy import require_sandbox_provider  # noqa: PLC0415

        require_sandbox_provider()
    funding = None
    if funding_request or funding_request.expected_to_pay_paise is not None:
        from .payment_preview import quote_expected_funding  # noqa: PLC0415 - import cycle

        if customer is None or reference is None:
            raise ValueError("A coupon or V Coins needs the customer and the payment reference.")
        kind, reference_id = reference
        payment = load_customer_payment(kind=kind, reference_id=reference_id, customer=customer)
        if (payment.purpose, payment.amount_paise) != (purpose, amount_paise):
            raise ValueError("The payment reference does not match the charge being started.")
        try:
            funding = quote_expected_funding(
                customer=customer,
                payment=payment,
                coupon_code=funding_request.coupon_code,
                coin_burn_amount=funding_request.coin_burn_amount,
                expected_to_pay_paise=funding_request.expected_to_pay_paise,
            )
        except ValueError as exc:
            raise loyalty_exceptions.funding_refused(str(exc)) from exc
    # Anchor the payment window to the persisted created_at so a caller-supplied
    # expires_at that is already in the past (or lands before created_at due to
    # clock/test skew) cannot race expire_abandoned_payment_attempts ahead of
    # provider order creation.
    attempt = PaymentAttempt.objects.create(
        checkout=None,
        retry_of=retry_of,
        purpose=purpose,
        idempotency_key=idempotency_key,
        provider=settings.PAYMENT_PROVIDER,
        amount_paise=amount_paise,
        coins_burned=funding.coins if funding else 0,
        coin_discount_paise=funding.coin_discount_paise if funding else 0,
        coupon_discount_paise=funding.coupon_discount_paise if funding else 0,
        currency=currency,
        expires_at=None,
    )
    if funding is not None and customer is not None:
        from .loyalty_funding import reserve_payment_funding  # noqa: PLC0415 - import cycle

        try:
            reserve_payment_funding(attempt=attempt, customer=customer, funding=funding)
        except ValueError as exc:
            raise loyalty_exceptions.funding_refused(str(exc)) from exc
    if expires_at is not None:
        min_expiry = attempt.created_at + timedelta(seconds=settings.M1_PAYMENT_WINDOW_SECONDS)
        attempt.expires_at = max(expires_at, min_expiry)
        attempt.save(update_fields=("expires_at",))
    if attempt.gateway_amount_paise > 0:
        enqueue_outbox_event(
            aggregate_type="payment_attempt",
            aggregate_id=attempt.id,
            event_type="payment_attempt.order_requested",
            idempotency_key=f"payment-order:{attempt.id}",
            payload={"payment_attempt_id": str(attempt.id)},
        )
    return attempt


def create_provider_order(*, attempt_id: UUID) -> PaymentAttempt:
    attempt = PaymentAttempt.objects.get(id=attempt_id)
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        from apps.stay.payment_policy import require_sandbox_provider  # noqa: PLC0415

        require_sandbox_provider(attempt.provider)
    if (
        attempt.status != PaymentAttempt.Status.PROVIDER_PENDING
        or attempt.gateway_amount_paise <= 0
    ):
        return attempt
    provider = get_payment_provider(provider_code=attempt.provider)
    try:
        provider_order = provider.create_order(
            amount_paise=attempt.gateway_amount_paise,
            currency=attempt.currency,
            receipt=str(attempt.id),
            idempotency_key=attempt.idempotency_key,
        )
    except PaymentProviderAmbiguousError:
        with transaction.atomic():
            locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
            locked.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
            locked.failure_code = "provider_order_ambiguous"
            locked.version += 1
            locked.save(
                update_fields=("reconciliation_state", "failure_code", "version", "updated_at")
            )
            _open_exception(
                kind=FinancialException.Kind.PROVIDER_AMBIGUITY,
                code="provider_order_ambiguous",
                attempt=locked,
            )
            return locked
    except PaymentProviderRejectedError:
        with transaction.atomic():
            locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
            from .loyalty_funding import release_payment_funding  # noqa: PLC0415

            release_payment_funding(attempt=locked)
            locked.status = PaymentAttempt.Status.FAILED
            locked.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
            locked.failure_code = "provider_order_rejected"
            locked.version += 1
            locked.save(
                update_fields=(
                    "status",
                    "reconciliation_state",
                    "failure_code",
                    "version",
                    "updated_at",
                )
            )
            return locked
    if (
        provider_order.amount_paise != attempt.gateway_amount_paise
        or provider_order.currency != attempt.currency
    ):
        with transaction.atomic():
            locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
            from .loyalty_funding import release_payment_funding  # noqa: PLC0415

            release_payment_funding(attempt=locked)
            locked.status = PaymentAttempt.Status.FAILED
            locked.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
            locked.failure_code = "provider_order_amount_mismatch"
            locked.version += 1
            locked.save(
                update_fields=(
                    "status",
                    "reconciliation_state",
                    "failure_code",
                    "version",
                    "updated_at",
                )
            )
            _open_exception(
                kind=FinancialException.Kind.AMOUNT_MISMATCH,
                code="provider_order_amount_mismatch",
                attempt=locked,
            )
            return locked
    with transaction.atomic():
        locked = PaymentAttempt.objects.select_for_update().get(id=attempt.id)
        if locked.status != PaymentAttempt.Status.PROVIDER_PENDING:
            return locked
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
        return locked

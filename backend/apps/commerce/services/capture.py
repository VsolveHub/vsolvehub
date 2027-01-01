"""What happens when the money lands: capacity, materialisation, and the M2 capture dispatch.

The single entry point is `apply_provider_payment` — every route to a captured payment (webhook,
reconciliation sweep, simulated capture) ends here. Below it sit the two things a capture can
mean: an M1 cart becoming an `Order` with its `Booking`s and invoice, or an M2 access/stage charge
being handed to the domain that sold it. The compensating automatic refund lives here too,
because it is what a capture without capacity turns into.
"""

from uuid import UUID

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.assignments.models import Reservation
from apps.carts.models import BookingGroup, CheckoutSession, FulfilmentUnit
from apps.carts.services import clear_booked_cart_items
from apps.commerce.models import (
    Booking,
    FinancialException,
    Order,
    PaymentAttempt,
    Refund,
    TaxDocument,
)
from apps.commerce.providers import (
    PaymentProviderRejectedError,
    ProviderPayment,
    get_payment_provider,
)
from apps.foundation.services import enqueue_outbox_event

from .base import (
    PAYMENT_FINAL_STATES,
    UNFUNDED_CAPTURE_CODE,
    _issue_document,
    _open_exception,
)
from .refund_requests import RefundRequest, request_refund


def _try_confirm_group_capacity(*, group: BookingGroup) -> bool:
    """Harden every unit's live hold, or report that the capacity is gone.

    Live holds only, one per unit. A `RELEASED` row is history — an undone acceptance, an expired
    payment window, a compensated group — and is never revived: reviving one re-books a Partner
    who has already been told the job is gone.
    """

    units = list(group.units.select_for_update().order_by("position"))
    reservations = list(
        Reservation.objects.select_for_update()
        .filter(
            fulfilment_unit__booking_group=group,
            status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
        )
        .select_related("partner")
        .order_by("fulfilment_unit__position")
    )
    if len(units) != len(reservations) or len(
        {reservation.fulfilment_unit_id for reservation in reservations}
    ) != len(units):
        return False
    try:
        with transaction.atomic():
            for reservation in reservations:
                reservation.status = Reservation.Status.CONFIRMED
                reservation.save(update_fields=("status",))
    except IntegrityError:
        return False
    return True


def _request_automatic_refund(
    *,
    attempt: PaymentAttempt,
    reason_code: str,
    amount_paise: int | None = None,
    deposit_only: bool = False,
) -> Refund:
    """Ask for a captured payment back without a person asking for it.

    ``amount_paise`` defaults to everything the payment still holds. ``deposit_only`` says the
    amount is deposit and nothing else, so it goes back in full as cash. One reason refunds one
    payment once, however often it is reported.
    """
    from .loyalty_funding import left_to_refund  # noqa: PLC0415 - import cycle

    key = f"automatic:{reason_code}:{attempt.id}"
    live = attempt.refunds.exclude(status=Refund.Status.FAILED).order_by("-created_at", "-id")
    existing = live.filter(idempotency_key__startswith=key).first()
    if existing is not None:
        return existing
    if amount_paise is None:
        amount_paise = left_to_refund(attempt).total_paise
        already_asked = live.first()
        if amount_paise == 0 and already_asked is not None:
            # Everything was already asked back for another reason.
            return already_asked
    return request_refund(
        attempt_id=attempt.id,
        request=RefundRequest(
            amount_paise=amount_paise,
            reason_code=reason_code,
            idempotency_key=key,
            deposit_only=deposit_only,
        ),
    )


def _compensate_capture(
    *,
    attempt: PaymentAttempt,
    code: str,
    kind: str,
    context: dict[str, object] | None = None,
) -> None:
    """Send back a captured payment that bought nothing, and tell Finance why.

    The money returns to where it came from: card money to the provider, and any wallet share or
    coins the payment still holds. The payment, its refund and the exception are all kept.
    """
    attempt.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
    attempt.failure_code = code
    attempt.save(update_fields=("reconciliation_state", "failure_code", "updated_at"))
    refund = _request_automatic_refund(attempt=attempt, reason_code=code)
    _open_exception(kind=kind, code=code, attempt=attempt, refund=refund, context=context)


def _compensate_duplicate(*, attempt: PaymentAttempt, original: PaymentAttempt) -> None:
    """The same thing was already paid for. The first payment stands; this one goes back."""
    attempt.duplicate_of = original
    attempt.save(update_fields=("duplicate_of", "updated_at"))
    _compensate_capture(
        attempt=attempt,
        code=DUPLICATE_CAPTURE_CODE,
        kind=FinancialException.Kind.RECONCILIATION_MISMATCH,
        context={"original_payment_attempt_id": str(original.id)},
    )


def _latest_retry(attempt: PaymentAttempt) -> PaymentAttempt | None:
    """The payment the Customer started last, when this one had been given up on."""
    latest = None
    current = attempt
    while (newer := current.retries.order_by("-created_at", "-id").first()) is not None:
        latest = current = newer
    return latest


def _compensate_unused(
    *, attempt: PaymentAttempt, code: str, context: dict[str, object] | None = None
) -> None:
    """Send back a payment for something it could not be used for.

    When the Customer had already started another payment for the same thing, this one is a repeat
    of it: they see both, and only the one that counts is in their totals.
    """
    retry = _latest_retry(attempt)
    if retry is not None and retry.status in PAYMENT_FINAL_STATES:
        _compensate_duplicate(attempt=attempt, original=retry)
        return
    if retry is not None:
        attempt.duplicate_of = retry
        attempt.save(update_fields=("duplicate_of", "updated_at"))
    _compensate_capture(
        attempt=attempt,
        code=code,
        kind=FinancialException.Kind.RECONCILIATION_MISMATCH,
        context={"purpose": attempt.purpose, **(context or {})},
    )


def _materialize_captured_group(*, attempt: PaymentAttempt) -> Order | None:
    if attempt.checkout_id is None:
        raise ValueError("Only a Booking Group payment attempt has a Checkout to materialize.")
    checkout = (
        CheckoutSession.objects.select_for_update()
        .select_related("quote")
        .get(id=attempt.checkout_id)
    )
    group_id = attempt.booking_group_id
    if group_id is None:
        raise ValueError("A captured payment has no Booking Group target.")
    group = BookingGroup.objects.select_for_update().get(id=group_id)
    existing = Order.objects.select_related("payment_attempt").filter(booking_group=group).first()
    if existing is not None:
        if existing.payment_attempt is not None and existing.payment_attempt_id != attempt.id:
            _compensate_duplicate(attempt=attempt, original=existing.payment_attempt)
            return None
        return existing
    if group.status != BookingGroup.Status.PAYMENT_PENDING:
        # The money landed after the group stopped being payable: the Customer cancelled while
        # the gateway was open, or the payment window ran out and compensation released every
        # hold and told each Partner the job was gone. Booking it now would resurrect a visit
        # nobody is coming to. Refund in full and put it in the exceptions queue instead.
        _compensate_capture(
            attempt=attempt,
            code="capture_after_terminal",
            kind=FinancialException.Kind.CAPTURE_WITHOUT_CAPACITY,
            context={"booking_group_id": str(group.id), "group_status": group.status},
        )
        return None
    if not _try_confirm_group_capacity(group=group):
        _compensate_capture(
            attempt=attempt,
            code="capture_without_capacity",
            kind=FinancialException.Kind.CAPTURE_WITHOUT_CAPACITY,
            context={"booking_group_id": str(group.id)},
        )
        return None
    order = Order.objects.create(
        checkout=checkout,
        booking_group=group,
        customer=checkout.customer,
        quote=checkout.quote,
        payment_attempt=attempt,
        total_paise=attempt.amount_paise,
        currency=attempt.currency,
    )
    # Imported here: `fulfilment` builds on `commerce`, so a module-level import would cycle.
    from apps.fulfilment.visit_notices import (  # noqa: PLC0415
        notify_customer_booking_confirmed,
        notify_partner_booking_confirmed,
    )

    reservations = {
        reservation.fulfilment_unit_id: reservation
        for reservation in Reservation.objects.filter(
            fulfilment_unit__booking_group=group,
            status=Reservation.Status.CONFIRMED,
        ).select_related("partner")
    }
    first_booking: Booking | None = None
    for unit in group.units.select_for_update().order_by("position"):
        reservation = reservations.get(unit.id)
        if reservation is None:
            raise ValueError("A confirmed Fulfilment Unit reservation is missing.")
        booking = Booking.objects.create(
            order=order,
            fulfilment_unit=unit,
            reservation=reservation,
            customer=checkout.customer,
            partner=reservation.partner,
            scheduled_start=unit.requested_start,
            estimated_duration_minutes=unit.estimated_duration_minutes,
        )
        # Paid is when the job becomes real for the Partner; until now nothing told them.
        notify_partner_booking_confirmed(booking=booking)
        first_booking = first_booking or booking
        unit.status = FulfilmentUnit.Status.BOOKED
        unit.version += 1
        unit.save(update_fields=("status", "version", "updated_at"))
    if first_booking is not None:
        # One notice per order: a multi-visit booking is one purchase to the Customer.
        notify_customer_booking_confirmed(booking=first_booking)
    group.status = BookingGroup.Status.BOOKED
    group.version += 1
    group.save(update_fields=("status", "version", "updated_at"))
    checkout.status = CheckoutSession.Status.COMPLETED
    checkout.version += 1
    checkout.save(update_fields=("status", "version"))
    # The cart has become a booking. Only the items this quote actually booked are
    # removed — anything added since, or left behind because it could not be
    # planned, is still work the Customer wants.
    clear_booked_cart_items(quote=checkout.quote)
    _issue_document(
        order=order,
        attempt=attempt,
        kind=TaxDocument.Kind.INVOICE,
        allocations=attempt.allocations.order_by("fulfilment_unit__position", "position"),
        total_paise=attempt.amount_paise,
    )
    return order


#: M2 access and stage charges, and the domain command that finishes each one. The dispatch is a
#: table rather than a chain of `if`s so that adding a purpose without wiring its completion is a
#: `KeyError` at the moment of capture rather than money taken against nothing.
M2_CAPTURE_PURPOSES = (
    PaymentAttempt.Purpose.M2_QUOTE_UNLOCK,
    PaymentAttempt.Purpose.M2_VISIT_PLAN,
    PaymentAttempt.Purpose.M2_STAGE_FUNDING,
    # A material advance is a distinct purpose and the *same* completion (`M2-BE-543`). What it
    # buys differs — goods rather than work — and that difference lives in the recovery rules and
    # the ledger, not in how a captured payment funds its stage.
    PaymentAttempt.Purpose.M2_MATERIAL_ADVANCE,
    PaymentAttempt.Purpose.M2_SCOPE_AMENDMENT,
    # A3 rate-card (revision 4). Its completion does two things at once — hardens the booking and
    # opens the engagement — for the same reason the unlock's does one: a commit boundary between
    # the money moving and the Customer getting what they paid for is a support ticket per lost
    # event.
    PaymentAttempt.Purpose.M2_BOOKING_FEE,
)

A10_CAPTURE_PURPOSES = (
    PaymentAttempt.Purpose.A10_VENDOR_SUBSCRIPTION,
    PaymentAttempt.Purpose.A10_PREMIUM_LISTING,
)


def _apply_m2_capture(*, attempt: PaymentAttempt) -> bool:
    """Hand a captured M2 charge to the domain that sold it. False when it bought nothing.

    Called **inside** `apply_provider_payment`'s transaction, deliberately. Granting the unlock
    from an outbox event instead would put a commit boundary between "the Customer's money moved"
    and "the Customer got what they paid for", and every lost event in that gap is a support
    ticket about a payment that bought nothing.

    Imported inside the function because `apps.requirements` imports this module: the dependency
    runs requirements → commerce at import time, and this is the one call that goes the other way.
    """
    from apps.requirements import (  # noqa: PLC0415 - avoids a module import cycle
        access,
        amendments,
        booking_fees,
        engagements,
    )

    if attempt.purpose == PaymentAttempt.Purpose.M2_QUOTE_UNLOCK:
        return access.complete_unlock(payment_attempt_id=attempt.id) is not None
    if attempt.purpose == PaymentAttempt.Purpose.M2_VISIT_PLAN:
        return access.complete_visit_plan(payment_attempt_id=attempt.id) is not None
    if attempt.purpose in (
        PaymentAttempt.Purpose.M2_STAGE_FUNDING,
        PaymentAttempt.Purpose.M2_MATERIAL_ADVANCE,
    ):
        return engagements.complete_stage_funding(payment_attempt_id=attempt.id) is not None
    if attempt.purpose == PaymentAttempt.Purpose.M2_SCOPE_AMENDMENT:
        return (
            amendments.complete_engagement_amendment_payment(payment_attempt_id=attempt.id)
            is not None
        )
    if attempt.purpose == PaymentAttempt.Purpose.M2_BOOKING_FEE:
        return booking_fees.complete_booking_fee(payment_attempt_id=attempt.id) is not None
    return False


def _apply_a10_capture(*, attempt: PaymentAttempt) -> bool:
    """Activate the A10 product the poster paid for. Subscription and premium are distinct.

    Both purposes used to call `complete_subscription_payment`, which left
    `A10_PREMIUM_LISTING` a dead success path. Capture of premium now sets
    `Listing.is_premium` once; replay is a no-op.
    """
    from apps.listings.services import (  # noqa: PLC0415 - avoids a module import cycle
        activate_premium_feature,
        complete_subscription_payment,
    )

    if attempt.purpose == PaymentAttempt.Purpose.A10_VENDOR_SUBSCRIPTION:
        return complete_subscription_payment(payment_attempt_id=attempt.id)
    return activate_premium_feature(payment_attempt_id=attempt.id)


def _apply_stay_capture(*, attempt: PaymentAttempt) -> bool:
    from apps.stay import monetisation, services  # noqa: PLC0415 - avoids a module import cycle

    complete = {
        PaymentAttempt.Purpose.A9_STAY_RESERVATION: services.confirm_reservation_payment,
        PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION: services.complete_stay_subscription_payment,
        PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN: monetisation.complete_contact_plan_payment,
        PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT: monetisation.complete_featured_slot_payment,
    }[PaymentAttempt.Purpose(attempt.purpose)]
    return complete(payment_attempt_id=attempt.id)


STAY_CAPTURE_PURPOSES = (
    PaymentAttempt.Purpose.A9_STAY_RESERVATION,
    PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION,
    PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN,
    PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT,
)


def _apply_standalone_capture(*, attempt: PaymentAttempt) -> bool:  # noqa: PLR0911
    """Give the Customer what a payment without a cart bought.

    Every domain answers whether the money was used. False means it bought nothing — what it was
    for was cancelled, already paid for by another payment, or priced differently — and the money
    goes back.
    """
    if attempt.purpose == PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION:
        from apps.fulfilment.amendments import (  # noqa: PLC0415
            complete_scope_amendment_payment,
        )

        return complete_scope_amendment_payment(payment_attempt_id=attempt.id) is not None
    if attempt.purpose in A10_CAPTURE_PURPOSES:
        return _apply_a10_capture(attempt=attempt)
    if attempt.purpose in STAY_CAPTURE_PURPOSES:
        return _apply_stay_capture(attempt=attempt)
    if attempt.purpose == PaymentAttempt.Purpose.WALLET_TOP_UP:
        from apps.wallet.services import complete_wallet_top_up_payment  # noqa: PLC0415

        return complete_wallet_top_up_payment(payment_attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_DEPOSIT:
        from apps.rental.services import mark_deposit_held  # noqa: PLC0415

        return mark_deposit_held(payment_attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_BOOKING:
        from apps.rental.services import complete_rental_booking_payment  # noqa: PLC0415

        return complete_rental_booking_payment(payment_attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_CHARGE:
        from apps.rental.vehicles.after import FINE_KEY, complete_fine_payment  # noqa: PLC0415
        from apps.rental.vehicles.returns import complete_charge_payment  # noqa: PLC0415

        if attempt.idempotency_key.startswith(f"{FINE_KEY}:"):
            return complete_fine_payment(payment_attempt_id=attempt.id)
        return complete_charge_payment(payment_attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_EXTENSION:
        from apps.rental.vehicles.road import complete_extension_payment  # noqa: PLC0415

        return complete_extension_payment(payment_attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.SHARED_TRIP:
        from apps.shared_trips.bookings import complete_payment  # noqa: PLC0415

        return complete_payment(payment_attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.RIDE_CAPTAIN_PASS:
        from apps.rides.services import complete_pass_payment  # noqa: PLC0415

        return complete_pass_payment(payment_attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.RIDE_DAILY_FEE:
        from apps.rides.services import complete_fee_payment  # noqa: PLC0415

        return complete_fee_payment(payment_attempt_id=attempt.id)
    return _apply_m2_capture(attempt=attempt)


def _validate_payment_amount(*, attempt: PaymentAttempt, payment: ProviderPayment) -> bool:
    if (
        payment.provider_order_id != attempt.provider_order_id
        or payment.amount_paise != attempt.gateway_amount_paise
        or payment.currency != attempt.currency
    ):
        attempt.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
        attempt.failure_code = "provider_payment_amount_mismatch"
        attempt.version += 1
        attempt.save(
            update_fields=(
                "reconciliation_state",
                "failure_code",
                "version",
                "updated_at",
            )
        )
        _open_exception(
            kind=FinancialException.Kind.AMOUNT_MISMATCH,
            code="provider_payment_amount_mismatch",
            attempt=attempt,
        )
        return False
    return True


def run_after_capture(*, attempt: PaymentAttempt) -> Order | None:
    """Give the Customer what a captured payment bought, or send the money back.

    The one place that knows the after-capture step of each purpose, shared by a payment the
    provider captured and a payment the coupon and V Coins brought to zero. It runs once, in the
    transaction that marks the payment captured.
    """
    if attempt.purpose == PaymentAttempt.Purpose.BOOKING_GROUP:
        return _materialize_captured_group(attempt=attempt)
    if not _apply_standalone_capture(attempt=attempt):
        _compensate_unused(attempt=attempt, code=UNUSED_CAPTURE_CODE)
    return None


@transaction.atomic
def complete_if_nothing_to_pay(*, attempt: PaymentAttempt) -> bool:
    """Mark a payment paid at once when the coupon and V Coins left nothing for the provider.

    Call it after the payment has been linked to what it pays for: the after-capture step finds
    that row through the attempt. Returns True if the payment was completed here.
    """
    if (
        attempt.gateway_amount_paise != 0
        or attempt.status != PaymentAttempt.Status.PROVIDER_PENDING
    ):
        return False
    from .loyalty_funding import capture_payment_funding  # noqa: PLC0415

    capture_payment_funding(attempt=attempt)
    attempt.status = PaymentAttempt.Status.CAPTURED
    attempt.captured_at = timezone.now()
    attempt.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
    attempt.version += 1
    attempt.save(
        update_fields=("status", "captured_at", "reconciliation_state", "version", "updated_at")
    )
    run_after_capture(attempt=attempt)
    return True


@transaction.atomic
def apply_provider_payment(
    *, payment: ProviderPayment, provider_code: str | None = None
) -> Order | None:
    """Apply what the provider says about one payment. Events arrive twice, late and unordered.

    Once a payment is captured its identity never changes: refunds are sent to that
    `provider_payment_id`. Later news about another try on the same order is either stale, or a
    second capture that goes back on its own record.
    """
    attempts = PaymentAttempt.objects.filter(provider_order_id=payment.provider_order_id)
    if provider_code is not None:
        attempts = attempts.filter(provider=provider_code)
    attempt = PaymentAttempt.objects.select_for_update().get(
        id=attempts.values_list("id", flat=True).get(),
    )
    if attempt.status in PAYMENT_FINAL_STATES:
        return _apply_to_paid_attempt(attempt=attempt, payment=payment)
    if payment.status == "failed" and attempt.status in (
        PaymentAttempt.Status.AUTHORIZED,
        PaymentAttempt.Status.FAILED,
    ):
        # A failure that arrives after another try went through, or a repeat of one already
        # recorded, changes nothing.
        return None
    if not _validate_payment_amount(attempt=attempt, payment=payment):
        return None
    if payment.status == "captured":
        return _apply_first_capture(attempt=attempt, payment=payment)
    if payment.status == "authorized":
        _apply_authorization(attempt=attempt, payment=payment)
    elif payment.status == "failed":
        from .loyalty_funding import release_payment_funding  # noqa: PLC0415

        release_payment_funding(attempt=attempt)
        attempt.provider_payment_id = payment.provider_payment_id
        attempt.status = PaymentAttempt.Status.FAILED
        attempt.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
        attempt.failure_code = "provider_payment_failed"
        # The provider's own words for a declined try, shown to Operations.
        attempt.failure_reason = payment.failure_reason[:240]
        attempt.version += 1
        attempt.save(update_fields=_PROVIDER_STATE_FIELDS)
    return None


_PROVIDER_STATE_FIELDS = (
    "provider_payment_id",
    "status",
    "captured_at",
    "reconciliation_state",
    "failure_code",
    "failure_reason",
    "version",
    "updated_at",
)

#: A second captured payment for something that was already paid for.
DUPLICATE_CAPTURE_CODE = "duplicate_capture"
#: A captured payment that what it was for could no longer use.
UNUSED_CAPTURE_CODE = "capture_not_applied"


def _apply_to_paid_attempt(*, attempt: PaymentAttempt, payment: ProviderPayment) -> Order | None:
    """News about a payment that was already captured. Only a second capture changes anything."""
    if payment.status == "captured" and payment.provider_payment_id != attempt.provider_payment_id:
        _record_second_capture(attempt=attempt, payment=payment)
    return Order.objects.filter(payment_attempt=attempt).first()


def _record_second_capture(*, attempt: PaymentAttempt, payment: ProviderPayment) -> None:
    """The Customer paid one provider order twice. Record the second payment and return it.

    It gets its own row because a refund goes to one provider payment, and the first payment's row
    already names the one that paid for the booking.
    """
    if PaymentAttempt.objects.filter(
        provider=attempt.provider, provider_payment_id=payment.provider_payment_id
    ).exists():
        return
    second = PaymentAttempt.objects.create(
        checkout=attempt.checkout,
        booking_group=attempt.booking_group,
        quote=attempt.quote,
        purpose=attempt.purpose,
        provider=attempt.provider,
        provider_payment_id=payment.provider_payment_id,
        amount_paise=payment.amount_paise,
        currency=payment.currency,
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
    )
    _compensate_duplicate(attempt=second, original=attempt)


def _apply_first_capture(*, attempt: PaymentAttempt, payment: ProviderPayment) -> Order | None:
    from .loyalty_funding import (  # noqa: PLC0415
        capture_payment_funding,
        retake_released_funding,
    )

    # An expired or failed attempt gave its wallet share and coins back. When what it pays for is
    # still wanted it takes them again; a closed booking is refunded in run_after_capture, and
    # that refund returns only what the payment still holds.
    still_wanted = attempt.purpose != PaymentAttempt.Purpose.BOOKING_GROUP or _group_is_payable(
        attempt
    )
    funded = retake_released_funding(attempt=attempt) if still_wanted else True
    capture_payment_funding(attempt=attempt)
    attempt.provider_payment_id = payment.provider_payment_id
    attempt.status = PaymentAttempt.Status.CAPTURED
    attempt.captured_at = timezone.now()
    attempt.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
    attempt.failure_code = ""
    attempt.failure_reason = ""
    attempt.version += 1
    attempt.save(update_fields=_PROVIDER_STATE_FIELDS)
    if not funded:
        # The card paid only the remainder, so delivering now would give away what the wallet or
        # coins were meant to pay for.
        _compensate_unused(
            attempt=attempt,
            code=UNFUNDED_CAPTURE_CODE,
            context={
                "booking_group_id": str(attempt.booking_group_id or ""),
                "wallet_reserved_paise": attempt.wallet_reserved_paise,
                "coins_burned": attempt.coins_burned,
            },
        )
        return None
    return run_after_capture(attempt=attempt)


def _apply_authorization(*, attempt: PaymentAttempt, payment: ProviderPayment) -> None:
    """The Customer's bank approved the payment, but no money has moved yet."""
    if attempt.status == PaymentAttempt.Status.FAILED and _group_is_payable(attempt):
        # Declined once, then paid inside the same Checkout. The failure gave the wallet share
        # and coins back, so they are taken again before the bank's approval is settled.
        from .loyalty_funding import retake_released_funding  # noqa: PLC0415

        if not retake_released_funding(attempt=attempt):
            return
    elif attempt.status not in (
        PaymentAttempt.Status.PROVIDER_PENDING,
        PaymentAttempt.Status.CREATED,
    ):
        return
    attempt.provider_payment_id = payment.provider_payment_id
    attempt.status = PaymentAttempt.Status.AUTHORIZED
    attempt.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
    attempt.failure_code = ""
    attempt.failure_reason = ""
    attempt.version += 1
    attempt.save(update_fields=_PROVIDER_STATE_FIELDS)
    if attempt.purpose == PaymentAttempt.Purpose.BOOKING_GROUP:
        # Settled explicitly rather than trusting the dashboard's automatic capture, which
        # nothing here can see. After commit, outside these locks: capture is a network call.
        enqueue_outbox_event(
            aggregate_type="payment_attempt",
            aggregate_id=attempt.id,
            event_type="payment_attempt.capture_requested",
            idempotency_key=f"payment-capture:{attempt.id}",
            payload={"payment_attempt_id": str(attempt.id)},
        )


def _group_is_payable(attempt: PaymentAttempt) -> bool:
    if attempt.booking_group_id is None:
        return False
    return (
        BookingGroup.objects.filter(id=attempt.booking_group_id)
        .values_list("status", flat=True)
        .first()
        == BookingGroup.Status.PAYMENT_PENDING
    )


def _group_attempt_still_payable(attempt: PaymentAttempt) -> bool:
    """An authorized group payment the platform may still settle: live attempt, payable group."""

    if attempt.status != PaymentAttempt.Status.AUTHORIZED or attempt.booking_group_id is None:
        return False
    if attempt.expires_at is not None and attempt.expires_at <= timezone.now():
        return False
    return (
        BookingGroup.objects.filter(id=attempt.booking_group_id)
        .values_list("status", flat=True)
        .get()
        == BookingGroup.Status.PAYMENT_PENDING
    )


@transaction.atomic
def _decline_capture(*, attempt_id: UUID) -> PaymentAttempt:
    """Leave an authorization uncaptured because the group can no longer be booked.

    There is no void call for an authorized Razorpay payment; an authorization that is never
    captured is released back to the Customer by the gateway on its own. Capturing it only to
    refund it would cost the Customer days of a debit and the platform a gateway fee. So the
    attempt is closed locally — funding released, `EXPIRED`, so the reconciliation sweep stops
    polling it — and Finance gets an exception naming the blocked amount. If the gateway captures
    anyway (dashboard automatic capture), that capture lands on a terminal group and is refunded
    by `_compensate_capture`.
    """

    from .loyalty_funding import release_payment_funding  # noqa: PLC0415

    attempt = PaymentAttempt.objects.select_for_update().get(id=attempt_id)
    if attempt.status != PaymentAttempt.Status.AUTHORIZED:
        return attempt
    release_payment_funding(attempt=attempt)
    attempt.status = PaymentAttempt.Status.EXPIRED
    attempt.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
    attempt.failure_code = "authorized_after_terminal"
    attempt.version += 1
    attempt.save(
        update_fields=("status", "reconciliation_state", "failure_code", "version", "updated_at")
    )
    _open_exception(
        kind=FinancialException.Kind.CAPTURE_WITHOUT_CAPACITY,
        code="authorized_not_captured",
        attempt=attempt,
        context={
            "booking_group_id": str(attempt.booking_group_id),
            "provider_payment_id": attempt.provider_payment_id,
            "amount_paise": attempt.gateway_amount_paise,
        },
    )
    return attempt


def capture_authorized_payment(*, attempt_id: UUID) -> PaymentAttempt:
    """Settle an authorized group payment, or decline to when the group is no longer payable.

    The `payment_attempt.capture_requested` outbox consumer. It reads without locks and calls the
    gateway outside them; the result goes back through `apply_provider_payment`, whose own locks
    and group check decide what the capture becomes — so a group that turns terminal between this
    check and the capture is refunded, never booked.

    An ambiguous gateway error propagates, and the outbox retries with backoff. A refusal is
    usually Razorpay saying the payment is already captured — automatic capture won the race — so
    the payment is read back and applied as the gateway now reports it.
    """

    attempt = PaymentAttempt.objects.get(id=attempt_id)
    if attempt.status != PaymentAttempt.Status.AUTHORIZED:
        return attempt
    if not _group_attempt_still_payable(attempt):
        return _decline_capture(attempt_id=attempt.id)
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        from apps.stay.payment_policy import require_sandbox_provider  # noqa: PLC0415

        require_sandbox_provider(attempt.provider)
    provider = get_payment_provider(provider_code=attempt.provider)
    try:
        payment = provider.capture_payment(
            provider_payment_id=attempt.provider_payment_id,
            amount_paise=attempt.gateway_amount_paise,
            currency=attempt.currency,
        )
    except PaymentProviderRejectedError:
        payment = provider.fetch_payment(provider_payment_id=attempt.provider_payment_id)
    apply_provider_payment(payment=payment, provider_code=attempt.provider)
    return PaymentAttempt.objects.get(id=attempt.id)

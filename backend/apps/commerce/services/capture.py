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
    RefundAllocation,
    TaxDocument,
)
from apps.commerce.providers import (
    PaymentProviderRejectedError,
    ProviderPayment,
    get_payment_provider,
)
from apps.foundation.services import enqueue_outbox_event

from .base import PAYMENT_FINAL_STATES, _issue_document, _open_exception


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
    """Request an automatic refund against a captured attempt.

    ``amount_paise`` defaults to the full attempt total (cancel / capacity-failure
    paths). Callers that refund only a deposit residual pass an explicit amount;
    refund allocations are created only for full-amount refunds because unit
    allocations are not split for standalone residual refunds. ``deposit_only`` says the
    amount is deposit and nothing else, so it goes back in full as cash.
    """
    refund_amount = attempt.amount_paise if amount_paise is None else amount_paise
    if amount_paise is None:
        from .loyalty_funding import funding_held  # noqa: PLC0415

        wallet_held, coins_held = funding_held(attempt)
        # The wallet share or coins went back when the attempt expired or failed, and its
        # payment landed later: only what the payment still holds is returned.
        if not wallet_held:
            refund_amount -= attempt.wallet_reserved_paise
        if not coins_held:
            refund_amount -= attempt.coin_discount_paise
    if refund_amount <= 0:
        raise ValueError("A positive refund amount is required.")
    idempotency_key = f"automatic:{reason_code}:{attempt.id}"
    existing = (
        attempt.refunds.filter(idempotency_key=idempotency_key)
        .exclude(status=Refund.Status.FAILED)
        .first()
    )
    if existing is not None:
        return existing
    from .loyalty_funding import split_refund_amounts  # noqa: PLC0415

    split = split_refund_amounts(
        attempt=attempt, refund_paise=refund_amount, deposit_only=deposit_only
    )
    refund = Refund.objects.create(
        payment_attempt=attempt,
        amount_paise=refund_amount,
        **split.refund_fields(),
        currency=attempt.currency,
        reason_code=reason_code,
        idempotency_key=idempotency_key,
    )
    # Unit allocations only make sense when the whole attempt is returned; a
    # deposit residual on a combined rental+deposit charge has no unit split.
    if refund_amount == attempt.amount_paise:
        for allocation in attempt.allocations.all():
            if allocation.amount_paise == 0:
                continue
            RefundAllocation.objects.create(
                refund=refund,
                payment_allocation=allocation,
                amount_paise=allocation.amount_paise,
            )
    enqueue_outbox_event(
        aggregate_type="refund",
        aggregate_id=refund.id,
        event_type="refund.submission_requested",
        idempotency_key=f"refund-submit:{refund.id}",
        payload={"refund_id": str(refund.id)},
    )
    return refund


def _refund_capture_after_terminal(*, attempt: PaymentAttempt, group: BookingGroup) -> None:
    """Return a capture that arrived for a cancelled or expired group, and record why.

    Idempotent through `_request_automatic_refund`'s key and the exception's attempt: a duplicate
    capture event replays into the same refund rather than refunding twice.
    """

    attempt.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
    attempt.failure_code = "capture_after_terminal"
    attempt.save(update_fields=("reconciliation_state", "failure_code", "updated_at"))
    refund = _request_automatic_refund(attempt=attempt, reason_code="capture_after_terminal")
    if not FinancialException.objects.filter(
        payment_attempt=attempt, code="capture_after_terminal"
    ).exists():
        _open_exception(
            kind=FinancialException.Kind.CAPTURE_WITHOUT_CAPACITY,
            code="capture_after_terminal",
            attempt=attempt,
            refund=refund,
            context={"booking_group_id": str(group.id), "group_status": group.status},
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
    existing = Order.objects.filter(booking_group=group).first()
    if existing is not None:
        return existing
    if group.status != BookingGroup.Status.PAYMENT_PENDING:
        # The money landed after the group stopped being payable: the Customer cancelled while
        # the gateway was open, or the payment window ran out and compensation released every
        # hold and told each Partner the job was gone. Booking it now would resurrect a visit
        # nobody is coming to. Refund in full and put it in the exceptions queue instead.
        _refund_capture_after_terminal(attempt=attempt, group=group)
        return None
    if not _try_confirm_group_capacity(group=group):
        attempt.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
        attempt.failure_code = "capture_without_capacity"
        attempt.save(update_fields=("reconciliation_state", "failure_code", "updated_at"))
        refund = _request_automatic_refund(
            attempt=attempt,
            reason_code="capture_without_capacity",
        )
        _open_exception(
            kind=FinancialException.Kind.CAPTURE_WITHOUT_CAPACITY,
            code="capture_without_capacity",
            attempt=attempt,
            refund=refund,
            context={"booking_group_id": str(group.id)},
        )
        return None
    order = Order.objects.create(
        checkout=checkout,
        booking_group=group,
        customer=checkout.customer,
        quote=checkout.quote,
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


def _apply_m2_capture(*, attempt: PaymentAttempt) -> None:
    """Hand a captured M2 charge to the domain that sold it.

    Called **inside** `apply_provider_payment`'s transaction, deliberately. Granting the unlock
    from an outbox event instead would put a commit boundary between "the Customer's money moved"
    and "the Customer got what they paid for", and every lost event in that gap is a support
    ticket about a payment that bought nothing.

    Imported inside the function because `apps.requirements` imports this module: the dependency
    runs requirements → commerce at import time, and this is the one call that goes the other way.
    """
    from apps.requirements import access  # noqa: PLC0415 - avoids a module import cycle

    if attempt.purpose == PaymentAttempt.Purpose.M2_QUOTE_UNLOCK:
        access.complete_unlock(payment_attempt_id=attempt.id)
    elif attempt.purpose == PaymentAttempt.Purpose.M2_VISIT_PLAN:
        access.complete_visit_plan(payment_attempt_id=attempt.id)
    elif attempt.purpose in (
        PaymentAttempt.Purpose.M2_STAGE_FUNDING,
        PaymentAttempt.Purpose.M2_MATERIAL_ADVANCE,
    ):
        from apps.requirements import engagements  # noqa: PLC0415 - same cycle

        engagements.complete_stage_funding(payment_attempt_id=attempt.id)
    elif attempt.purpose == PaymentAttempt.Purpose.M2_SCOPE_AMENDMENT:
        from apps.requirements import amendments  # noqa: PLC0415 - same cycle

        amendments.complete_engagement_amendment_payment(payment_attempt_id=attempt.id)
    elif attempt.purpose == PaymentAttempt.Purpose.M2_BOOKING_FEE:
        from apps.requirements import booking_fees  # noqa: PLC0415 - same cycle

        booking_fees.complete_booking_fee(payment_attempt_id=attempt.id)


def _apply_a10_capture(*, attempt: PaymentAttempt) -> None:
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
        complete_subscription_payment(payment_attempt_id=attempt.id)
        return
    if attempt.purpose == PaymentAttempt.Purpose.A10_PREMIUM_LISTING:
        activate_premium_feature(payment_attempt_id=attempt.id)


def _apply_wallet_capture(*, attempt: PaymentAttempt) -> None:
    from apps.wallet.services import complete_wallet_top_up_payment  # noqa: PLC0415

    complete_wallet_top_up_payment(payment_attempt_id=attempt.id)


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


def run_after_capture(*, attempt: PaymentAttempt) -> Order | None:  # noqa: PLR0911, PLR0912
    """Give the Customer what a captured payment bought. Safe to run twice.

    The one place that knows the after-capture step of each purpose, shared by a payment the
    provider captured and a payment the coupon and V Coins brought to zero.
    """
    if attempt.purpose == PaymentAttempt.Purpose.BOOKING_GROUP:
        return _materialize_captured_group(attempt=attempt)
    if attempt.purpose == PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION:
        from apps.fulfilment.amendments import (  # noqa: PLC0415
            complete_scope_amendment_payment,
        )

        complete_scope_amendment_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose in A10_CAPTURE_PURPOSES:
        _apply_a10_capture(attempt=attempt)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.WALLET_TOP_UP:
        _apply_wallet_capture(attempt=attempt)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_DEPOSIT:
        from apps.rental.services import mark_deposit_held  # noqa: PLC0415

        mark_deposit_held(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_BOOKING:
        from apps.rental.services import complete_rental_booking_payment  # noqa: PLC0415

        complete_rental_booking_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_CHARGE:
        from apps.rental.vehicles.after import FINE_KEY, complete_fine_payment  # noqa: PLC0415
        from apps.rental.vehicles.returns import complete_charge_payment  # noqa: PLC0415

        if attempt.idempotency_key.startswith(f"{FINE_KEY}:"):
            complete_fine_payment(payment_attempt_id=attempt.id)
        else:
            complete_charge_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A7_RENTAL_EXTENSION:
        from apps.rental.vehicles.road import complete_extension_payment  # noqa: PLC0415

        complete_extension_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.SHARED_TRIP:
        from apps.shared_trips.bookings import complete_payment  # noqa: PLC0415

        complete_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        from apps.stay.services import confirm_reservation_payment  # noqa: PLC0415

        confirm_reservation_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION:
        from apps.stay.services import complete_stay_subscription_payment  # noqa: PLC0415

        complete_stay_subscription_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN:
        from apps.stay.monetisation import complete_contact_plan_payment  # noqa: PLC0415

        complete_contact_plan_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT:
        from apps.stay.monetisation import complete_featured_slot_payment  # noqa: PLC0415

        complete_featured_slot_payment(payment_attempt_id=attempt.id)
        return None
    if attempt.purpose == PaymentAttempt.Purpose.RIDE_CAPTAIN_PASS:
        from apps.rides.services import complete_pass_payment  # noqa: PLC0415

        complete_pass_payment(payment_attempt_id=attempt.id)
        return None
    _apply_m2_capture(attempt=attempt)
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
    attempts = PaymentAttempt.objects.filter(provider_order_id=payment.provider_order_id)
    if provider_code is not None:
        attempts = attempts.filter(provider=provider_code)
    attempt = PaymentAttempt.objects.select_for_update().get(
        id=attempts.values_list("id", flat=True).get(),
    )
    if not _validate_payment_amount(attempt=attempt, payment=payment):
        return None
    if payment.status == "failed" and attempt.status in (
        PaymentAttempt.Status.AUTHORIZED,
        PaymentAttempt.Status.CAPTURED,
        PaymentAttempt.Status.FAILED,
    ):
        # A failure that arrives after another try went through, or a repeat of one already
        # recorded, changes nothing. Refunds go to `provider_payment_id`, so it must not move.
        return None
    # Set once a late capture was refunded because its wallet share or coins were gone.
    refunded_unfunded = attempt.failure_code == _UNFUNDED_CAPTURE_CODE
    attempt.provider_payment_id = payment.provider_payment_id
    attempt.reconciliation_state = PaymentAttempt.ReconciliationState.IN_SYNC
    attempt.failure_code = ""
    # The provider's own words for a declined try, shown to Operations; blank otherwise.
    attempt.failure_reason = payment.failure_reason[:240] if payment.status == "failed" else ""
    if payment.status == "captured":
        funded = not refunded_unfunded
        if attempt.status not in PAYMENT_FINAL_STATES:
            from .loyalty_funding import (  # noqa: PLC0415
                capture_payment_funding,
                retake_released_funding,
            )

            # An expired or failed attempt gave its wallet share and coins back. A booking that
            # is still payable takes them again; a closed one is refunded in run_after_capture,
            # and that refund returns only what the payment still holds.
            if attempt.purpose == PaymentAttempt.Purpose.BOOKING_GROUP and _group_is_payable(
                attempt
            ):
                funded = retake_released_funding(attempt=attempt)
            capture_payment_funding(attempt=attempt)
            attempt.status = PaymentAttempt.Status.CAPTURED
            attempt.captured_at = timezone.now()
            attempt.version += 1
            attempt.save(
                update_fields=(
                    "provider_payment_id",
                    "status",
                    "captured_at",
                    "reconciliation_state",
                    "failure_code",
                    "failure_reason",
                    "version",
                    "updated_at",
                )
            )
        if attempt.purpose == PaymentAttempt.Purpose.BOOKING_GROUP and not funded:
            _refund_unfunded_capture(attempt=attempt)
            return None
        return run_after_capture(attempt=attempt)
    if payment.status == "authorized" and attempt.status in (
        PaymentAttempt.Status.PROVIDER_PENDING,
        PaymentAttempt.Status.CREATED,
    ):
        attempt.status = PaymentAttempt.Status.AUTHORIZED
        attempt.version += 1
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
    elif payment.status == "failed" and attempt.status not in PAYMENT_FINAL_STATES:
        from .loyalty_funding import release_payment_funding  # noqa: PLC0415

        release_payment_funding(attempt=attempt)
        attempt.status = PaymentAttempt.Status.FAILED
        attempt.failure_code = "provider_payment_failed"
        attempt.version += 1
    attempt.save(
        update_fields=(
            "provider_payment_id",
            "status",
            "reconciliation_state",
            "failure_code",
            "failure_reason",
            "version",
            "updated_at",
        )
    )
    return None


_UNFUNDED_CAPTURE_CODE = "capture_after_funding_released"


def _group_is_payable(attempt: PaymentAttempt) -> bool:
    if attempt.booking_group_id is None:
        return False
    return (
        BookingGroup.objects.filter(id=attempt.booking_group_id)
        .values_list("status", flat=True)
        .first()
        == BookingGroup.Status.PAYMENT_PENDING
    )


def _refund_unfunded_capture(*, attempt: PaymentAttempt) -> None:
    """Refund a late capture whose wallet share or coins the Customer has since spent.

    The card paid only the remainder, so booking it would confirm a stay paid in part. The card
    money goes back and Finance gets an alert. A repeated capture event replays into the same
    refund.
    """
    if attempt.failure_code != _UNFUNDED_CAPTURE_CODE:
        attempt.reconciliation_state = PaymentAttempt.ReconciliationState.NEEDS_ATTENTION
        attempt.failure_code = _UNFUNDED_CAPTURE_CODE
        attempt.save(update_fields=("reconciliation_state", "failure_code", "updated_at"))
    refund = _request_automatic_refund(attempt=attempt, reason_code=_UNFUNDED_CAPTURE_CODE)
    if not FinancialException.objects.filter(
        payment_attempt=attempt, code=_UNFUNDED_CAPTURE_CODE
    ).exists():
        _open_exception(
            kind=FinancialException.Kind.RECONCILIATION_MISMATCH,
            code=_UNFUNDED_CAPTURE_CODE,
            attempt=attempt,
            refund=refund,
            context={
                "booking_group_id": str(attempt.booking_group_id),
                "wallet_reserved_paise": attempt.wallet_reserved_paise,
                "coins_burned": attempt.coins_burned,
            },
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
    by `_refund_capture_after_terminal`.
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

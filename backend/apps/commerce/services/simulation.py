"""The development-only door: capturing a payment by hand, with no gateway involved.

Two functions, both fail-closed, and both here rather than in `capture` so that the production
capture path never has a development branch inside it. `_standalone_attempt_belongs_to` answers
ownership for a checkout-free charge and is used only by the simulated capture that follows it.
"""

from uuid import UUID

from django.conf import settings
from django.db import transaction

from apps.commerce.models import Order, PaymentAttempt
from apps.commerce.providers import FakePaymentProvider

from .base import PAYMENT_FINAL_STATES
from .capture import _latest_retry, apply_provider_payment


def attempt_belongs_to(*, attempt: PaymentAttempt, customer_id: UUID) -> bool:
    """Whether this Customer may read or act on the attempt, checkout-free purposes included.

    The detail and reconcile reads used to answer through `checkout__customer` alone, which made
    every M2 charge — the visit plan, the unlock, the booking fee — a `404` to the very Customer
    who started it. A crew booking fee therefore could never be handed to the provider or the
    simulator from the screen that started it. Same rule the simulator already used, published.
    """
    if attempt.checkout is not None:
        return bool(attempt.checkout.customer_id == customer_id)
    return _standalone_attempt_belongs_to(attempt=attempt, customer_id=customer_id)


def _standalone_attempt_belongs_to(*, attempt: PaymentAttempt, customer_id: UUID) -> bool:  # noqa: PLR0912
    """Whose charge is a checkout-free `PaymentAttempt`?

    Deliberately **not** `@transaction.atomic`. It is three `.exists()` reads, it is only ever
    called from inside `simulate_capture`'s transaction, and a decorator here reads as though the
    transaction requirement lives on the helper — which is how `simulate_capture` came to lose its
    own. The lock belongs to the function that takes it.

    Answered from the aggregate that sold it rather than from the attempt, because the attempt
    genuinely does not know: `initiate_standalone_payment_attempt` deliberately takes no customer,
    since the aggregate on the other side already records one and a second copy is a second thing
    that can disagree.

    Imported inside the function for the reason `_apply_m2_capture` is: `apps.requirements` imports
    this module, and these two calls are the only ones going the other way.
    """
    from apps.requirements.models import (  # noqa: PLC0415 - avoids a module import cycle
        BookingFee,
        EngagementAmendment,
        EngagementStage,
        QuoteUnlock,
        VisitPlan,
    )

    purpose = attempt.purpose
    if purpose == PaymentAttempt.Purpose.M2_BOOKING_FEE:
        return BookingFee.objects.filter(
            payment_attempt=attempt, requirement__customer_id=customer_id
        ).exists()
    if purpose == PaymentAttempt.Purpose.M2_QUOTE_UNLOCK:
        return QuoteUnlock.objects.filter(
            payment_attempt=attempt, requirement__customer_id=customer_id
        ).exists()
    if purpose == PaymentAttempt.Purpose.M2_VISIT_PLAN:
        return VisitPlan.objects.filter(
            payment_attempt=attempt, requirement__customer_id=customer_id
        ).exists()
    if purpose in (
        PaymentAttempt.Purpose.M2_STAGE_FUNDING,
        PaymentAttempt.Purpose.M2_MATERIAL_ADVANCE,
    ):
        return EngagementStage.objects.filter(
            payment_attempt=attempt, engagement__customer_id=customer_id
        ).exists()
    if purpose == PaymentAttempt.Purpose.M2_SCOPE_AMENDMENT:
        return EngagementAmendment.objects.filter(
            payment_attempt=attempt, engagement__customer_id=customer_id
        ).exists()
    owned = False
    if purpose == PaymentAttempt.Purpose.A10_VENDOR_SUBSCRIPTION:
        from apps.listings.models import VendorSubscription  # noqa: PLC0415

        owned = VendorSubscription.objects.filter(
            payment_attempt=attempt, poster__user_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.A10_PREMIUM_LISTING:
        from apps.listings.models import Listing  # noqa: PLC0415

        owned = Listing.objects.filter(
            payment_attempt=attempt, poster__user_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.WALLET_TOP_UP:
        from apps.wallet.models import WalletTransaction  # noqa: PLC0415

        owned = WalletTransaction.objects.filter(
            payment_attempt=attempt, wallet__customer_id=customer_id
        ).exists()
    elif purpose in (
        PaymentAttempt.Purpose.A7_RENTAL_DEPOSIT,
        PaymentAttempt.Purpose.A7_RENTAL_BOOKING,
    ):
        from apps.rental.models import RentalDeposit  # noqa: PLC0415

        owned = RentalDeposit.objects.filter(
            payment_attempt=attempt, booking__customer_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.A7_RENTAL_CHARGE:
        from apps.rental.vehicles.models import VehicleBooking  # noqa: PLC0415

        owned = VehicleBooking.objects.filter(
            balance_attempt=attempt, booking__customer_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.A7_RENTAL_EXTENSION:
        from apps.rental.vehicles.models import RentalExtension  # noqa: PLC0415

        owned = RentalExtension.objects.filter(
            payment_attempt=attempt, rental__booking__customer_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.SHARED_TRIP:
        from apps.shared_trips.models import SharedBooking  # noqa: PLC0415

        owned = SharedBooking.objects.filter(payment_attempt=attempt, rider_id=customer_id).exists()
    elif purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        from apps.stay.models import StayReservation  # noqa: PLC0415

        owned = StayReservation.objects.filter(
            payment_attempt=attempt, customer_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION:
        from apps.stay.models import StaySubscription  # noqa: PLC0415

        owned = StaySubscription.objects.filter(
            payment_attempt=attempt, host__user_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN:
        from apps.stay.models import StayContactPass  # noqa: PLC0415

        owned = StayContactPass.objects.filter(
            payment_attempt=attempt, customer_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT:
        from apps.stay.models import StayFeaturedSlot  # noqa: PLC0415

        owned = StayFeaturedSlot.objects.filter(
            payment_attempt=attempt, host__user_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.RIDE_CAPTAIN_PASS:
        from apps.rides.models import CaptainPass  # noqa: PLC0415

        owned = CaptainPass.objects.filter(
            payment_attempt=attempt, partner__user_id=customer_id
        ).exists()
    elif purpose == PaymentAttempt.Purpose.RIDE_DAILY_FEE:
        from apps.rides.models import CaptainDailyFee  # noqa: PLC0415

        # The fees point at the newest payment, so follow a replaced one to the one after it.
        owned = CaptainDailyFee.objects.filter(
            payment_attempt=_latest_retry(attempt) or attempt, partner__user_id=customer_id
        ).exists()
    return owned


@transaction.atomic
def simulate_capture(*, attempt_id: UUID, customer_id: UUID) -> Order | None:
    """Marks a fake-provider payment captured with no gateway involved. Automated tests only.

    No endpoint exposes this: every app pays through Razorpay Checkout (test mode locally). It
    stays as the deterministic capture the backend suites drive flows with, since they must never
    call a real payment network.

    ## The decorator is load-bearing

    `select_for_update` below raises `TransactionManagementError` outside a transaction, and this
    is the outermost call — the view does not wrap it and `ATOMIC_REQUESTS` is off. The decorator
    was lost when `_standalone_attempt_belongs_to` was introduced directly above this function and
    inherited it, which turned every "Mark as paid" press into a `500`. Test suites cannot see that
    regression on their own: `django_db` runs each test inside a transaction, so the lock succeeds
    there and only a real request fails. `tests/commerce/test_simulated_capture.py` therefore takes
    the `transaction=True` database explicitly.

    ## Why this routes through `apply_provider_payment`

    It would be one line to set `attempt.status = CAPTURED` and return. That line
    would also skip confirming the reservations, creating the `Order` and its
    `Booking`s, issuing the tax document, clearing the booked cart items, and the
    `capture_without_capacity` compensation — every one of which is triggered by
    the real capture path. A stub that produces a "paid" booking nothing
    downstream agrees is paid is worse than no stub: it makes development diverge
    from production precisely where the money is.

    So this fabricates the one thing that is genuinely missing — a provider
    saying "captured" — and hands it to the same function a webhook would.

    ## Three independent locks

    The configured `PAYMENT_PROVIDER` must be the fake, which `production.py` refuses to boot
    with. Beyond that, the attempt's own provider must be `fake`, so a Razorpay attempt cannot be
    captured through here. And the attempt must belong to the caller.

    ## Checkout-free purposes

    Ownership used to run through the `CheckoutSession` alone, which made every
    checkout-free purpose — the M1 scope-amendment revision and all five M2
    charges — impossible to capture here at all. That was a real hole rather
    than a strictness: `milestones.md` proves every M2 money path with a
    provider **test** callback, and this is the door those callbacks come
    through in development, so the whole of the M2 commercial flow was
    undrivable by hand. `_standalone_attempt_belongs_to` resolves the same
    question against the aggregate that actually records a customer.
    """
    if FakePaymentProvider.code != settings.PAYMENT_PROVIDER:
        raise PermissionError("Simulated capture runs only against the fake payment provider.")

    attempt = (
        PaymentAttempt.objects.select_for_update(of=("self",))
        .select_related("checkout")
        .get(id=attempt_id)
    )
    # Ownership runs through the checkout where there is one — the attempt itself
    # carries no customer — and through the M2 aggregate that bought it where
    # there is not.
    owned = (
        attempt.checkout.customer_id == customer_id
        if attempt.checkout is not None
        else _standalone_attempt_belongs_to(attempt=attempt, customer_id=customer_id)
    )
    if not owned:
        raise PermissionError("This payment belongs to another Customer.")
    if attempt.provider != FakePaymentProvider.code:
        raise PermissionError("Only a fake-provider payment can be captured by hand.")
    if attempt.status in PAYMENT_FINAL_STATES:
        # Already settled. Idempotent by re-reading rather than by charging again.
        return Order.objects.filter(booking_group_id=attempt.booking_group_id).first()
    if not attempt.provider_order_id:
        from .payments import create_provider_order  # noqa: PLC0415 - dev-only provider handoff

        # The real browser flow waits for the outbox worker to stamp the provider order before
        # handing off to a gateway. The development shortcut is deliberately more direct: one
        # click should be enough to mark a fake payment paid, even if the worker has not run yet.
        attempt = create_provider_order(attempt_id=attempt.id)
    if not attempt.provider_order_id:
        raise ValueError("This payment has no provider order yet.")

    payment = FakePaymentProvider.record_payment(
        provider_payment_id=f"fake_pay_{attempt.id.hex}",
        provider_order_id=attempt.provider_order_id,
        amount_paise=attempt.gateway_amount_paise,
        currency=attempt.currency,
    )
    return apply_provider_payment(payment=payment, provider_code=FakePaymentProvider.code)

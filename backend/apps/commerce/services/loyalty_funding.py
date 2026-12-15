"""Checkout funding from the customer wallet and V Coins ledgers.

Coin burn is a discount. Wallet is a closed-loop reservation. The payment provider
is charged only the remainder. Burned coins are never restored.
"""

from dataclasses import dataclass

from django.db import transaction
from django.db.models import Sum
from django.db.models.functions import Coalesce

from apps.commerce.models import PaymentAttempt, Refund
from apps.identity.models import User
from apps.loyalty.services.coins import (
    InsufficientCoinsError,
    calculate_coin_burn,
    capture_coins,
    get_customer_coin_balances,
    release_coins,
    reserve_coins,
)
from apps.wallet.models import WalletTransaction
from apps.wallet.services import (
    InsufficientWalletBalanceError,
    capture_wallet,
    credit_wallet,
    get_or_create_wallet,
    release_wallet,
    reserve_wallet,
)


@dataclass(frozen=True)
class CheckoutFunding:
    wallet_paise: int
    coins: int
    discount_paise: int


def quote_checkout_funding(
    *,
    customer: User,
    order_payable_paise: int,
    wallet_amount_paise: int,
    coin_burn_amount: int,
) -> CheckoutFunding:
    """Server-side cap. Client amounts above the cap or the balance are refused."""
    if wallet_amount_paise < 0 or coin_burn_amount < 0:
        raise ValueError("Wallet and coin amounts must be zero or positive.")
    if order_payable_paise <= 0:
        raise ValueError("The order total must be positive.")

    balances = get_customer_coin_balances(customer)
    burn = calculate_coin_burn(
        order_payable_paise=order_payable_paise,
        requested_coins=coin_burn_amount,
        spendable_coins=int(balances["spendable_coins"]),
    )
    applied_coins = int(burn["applied_burn_coins"]) if coin_burn_amount else 0
    discount_paise = int(burn["discount_paise"]) if coin_burn_amount else 0
    if coin_burn_amount > applied_coins:
        raise ValueError("The requested coin burn exceeds the server cap or spendable balance.")

    remaining_paise = order_payable_paise - discount_paise
    if wallet_amount_paise > remaining_paise:
        raise ValueError("The wallet amount exceeds the amount left after coin burn.")
    if wallet_amount_paise > 0:
        wallet = get_or_create_wallet(customer)
        if wallet.available_balance_paise < wallet_amount_paise:
            raise ValueError("The wallet amount exceeds the available balance.")
    return CheckoutFunding(
        wallet_paise=wallet_amount_paise,
        coins=applied_coins,
        discount_paise=discount_paise,
    )


def _prior_refund_sums(attempt: PaymentAttempt) -> tuple[int, int, int]:
    """Return `(wallet_credit, gateway_refund, refund_amount)` from non-failed refunds."""
    if attempt.pk is None:
        return 0, 0, 0
    agg = attempt.refunds.exclude(status=Refund.Status.FAILED).aggregate(
        amount=Coalesce(Sum("amount_paise"), 0),
        wallet=Coalesce(Sum("wallet_credit_paise"), 0),
        gateway=Coalesce(Sum("gateway_refund_paise"), 0),
    )
    return int(agg["wallet"]), int(agg["gateway"]), int(agg["amount"])


def _wallet_taken_paise(attempt: PaymentAttempt) -> int:
    """What the attempt actually took from the wallet: its captured checkout debit.

    `wallet_reserved_paise` is what checkout asked for. If the attempt expired or failed before
    its payment landed, that reservation was released and the wallet gave nothing, so a refund
    must not credit it back. An unsaved attempt (pure split arithmetic) is taken at its word.
    """
    if attempt._state.adding:
        return attempt.wallet_reserved_paise
    taken = WalletTransaction.objects.filter(
        payment_attempt_id=attempt.pk,
        kind=WalletTransaction.Kind.CHECKOUT_DEBIT,
        status=WalletTransaction.Status.CAPTURED,
    ).aggregate(total=Coalesce(Sum("amount_paise"), 0))["total"]
    return min(attempt.wallet_reserved_paise, abs(int(taken)))


def split_refund_amounts(*, attempt: PaymentAttempt, refund_paise: int) -> tuple[int, int]:
    """Return `(wallet_credit_paise, gateway_refund_paise)`.

    The coin discount share of the refund is dropped. It is not cash and it is not reminted.
    Prior refunds cap wallet and gateway so integer rounding cannot over-refund the provider.
    """
    total = attempt.amount_paise
    if refund_paise <= 0 or total <= 0:
        raise ValueError("Refund split needs a positive amount.")
    prior_wallet, prior_gateway, prior_amount = _prior_refund_sums(attempt)
    if prior_amount + refund_paise > total:
        raise ValueError("The refund exceeds the payment total.")
    prior_coin = prior_amount - prior_wallet - prior_gateway
    wallet_taken = _wallet_taken_paise(attempt)
    rem_wallet = max(0, wallet_taken - prior_wallet)
    rem_gateway = attempt.gateway_amount_paise - prior_gateway
    rem_coin = attempt.coin_discount_paise - prior_coin

    if prior_amount + refund_paise == total:
        # The refund that completes the total takes exactly what is left of each share, so
        # rounding in earlier partial refunds can never shave paise off the wallet's return.
        # Whatever is neither wallet nor card (coins, or a wallet share never taken) is dropped.
        if rem_gateway < 0 or refund_paise - rem_wallet - rem_gateway < 0:
            raise ValueError("Refund split produced a negative component.")
        return rem_wallet, rem_gateway

    wallet_credit = min(rem_wallet, wallet_taken * refund_paise // total)
    remaining = refund_paise - wallet_credit
    coin_drop = min(rem_coin, attempt.coin_discount_paise * refund_paise // total, remaining)
    gateway = remaining - coin_drop
    if gateway > rem_gateway:
        coin_drop += gateway - rem_gateway
        gateway = rem_gateway
    if wallet_credit + coin_drop + gateway != refund_paise:
        coin_drop = refund_paise - wallet_credit - gateway
    if coin_drop < 0 or gateway < 0:
        raise ValueError("Refund split produced a negative component.")
    return wallet_credit, gateway


@transaction.atomic
def reserve_checkout_funding(
    *,
    attempt: PaymentAttempt,
    customer: User,
    funding: CheckoutFunding,
    retake: bool = False,
) -> None:
    if funding.wallet_paise > 0:
        wallet = get_or_create_wallet(customer)
        # A retake gets its own key: the first reservation's key already names a released row.
        key = f"checkout-retake:{attempt.id}" if retake else f"checkout-reserve:{attempt.id}"
        try:
            reserve_wallet(
                wallet=wallet,
                amount_paise=funding.wallet_paise,
                idempotency_key=key,
                payment_attempt=attempt,
            )
        except InsufficientWalletBalanceError as exc:
            raise ValueError(str(exc)) from exc
    if funding.coins > 0:
        try:
            reserve_coins(
                customer=customer,
                coins_amount=funding.coins,
                payment_attempt=attempt,
            )
        except InsufficientCoinsError as exc:
            raise ValueError(str(exc)) from exc


FUNDING_RELEASED_STATUSES = (PaymentAttempt.Status.EXPIRED, PaymentAttempt.Status.FAILED)


def retake_released_funding(*, attempt: PaymentAttempt) -> bool:
    """Reserve again the wallet share and coins an expired or failed attempt gave back.

    Called when that attempt's payment lands after all and is about to be booked. Returns False
    when the Customer no longer has them, in which case the capture must not be booked as if
    paid in full. Nothing is reserved on False: the wallet and coin parts succeed or fail as one.
    """
    if attempt.status not in FUNDING_RELEASED_STATUSES:
        return True
    if attempt.wallet_reserved_paise <= 0 and attempt.coins_burned <= 0:
        return True
    checkout = attempt.checkout
    if checkout is None:
        return False
    customer = checkout.customer
    funding = CheckoutFunding(
        wallet_paise=attempt.wallet_reserved_paise,
        coins=attempt.coins_burned,
        discount_paise=attempt.coin_discount_paise,
    )
    try:
        with transaction.atomic():
            reserve_checkout_funding(
                attempt=attempt, customer=customer, funding=funding, retake=True
            )
    except ValueError:
        return False
    return True


@transaction.atomic
def capture_checkout_funding(*, attempt: PaymentAttempt) -> None:
    reservation = (
        WalletTransaction.objects.select_for_update()
        .filter(
            payment_attempt=attempt,
            kind=WalletTransaction.Kind.CHECKOUT_DEBIT,
            status=WalletTransaction.Status.RESERVED,
        )
        .first()
    )
    if reservation is not None:
        capture_wallet(wallet=reservation.wallet, reservation_transaction_id=reservation.id)
    capture_coins(payment_attempt_id=attempt.id)


@transaction.atomic
def release_checkout_funding(*, attempt: PaymentAttempt) -> None:
    """Undo what an unpaid attempt left pending in the wallet, and give back its coins.

    For a booking that is the wallet share it reserved. For a top-up it is the credit that never
    arrived, which would otherwise stay pending in the Customer's history forever.
    """
    reservation = (
        WalletTransaction.objects.select_for_update()
        .filter(
            payment_attempt=attempt,
            kind__in=(WalletTransaction.Kind.CHECKOUT_DEBIT, WalletTransaction.Kind.TOP_UP),
            status=WalletTransaction.Status.RESERVED,
        )
        .first()
    )
    if reservation is not None:
        release_wallet(wallet=reservation.wallet, reservation_transaction_id=reservation.id)
    release_coins(payment_attempt_id=attempt.id)


def credit_refunded_wallet(*, refund: Refund) -> None:
    """Restore the wallet share of a succeeded refund. Idempotent. Coins stay burned."""
    if refund.wallet_credit_paise <= 0 or refund.payment_attempt_id is None:
        return
    attempt = PaymentAttempt.objects.select_related("checkout__customer").get(
        id=refund.payment_attempt_id
    )
    if attempt.checkout_id is None or attempt.checkout is None:
        return
    customer = attempt.checkout.customer
    wallet = get_or_create_wallet(customer)
    credit_wallet(
        wallet=wallet,
        amount_paise=refund.wallet_credit_paise,
        kind=WalletTransaction.Kind.REFUND_CREDIT,
        idempotency_key=f"wallet-refund:{refund.id}",
        payment_attempt=attempt,
        order=refund.order,
        notes="Checkout refund restored to wallet",
    )


def apply_refund_to_loyalty(*, refund: Refund) -> None:
    """Everything a succeeded refund changes on the loyalty side.

    The wallet share goes back to the wallet, and coins or referral rewards that the refunded
    booking earned are cancelled if they are still in their waiting period.
    """
    from apps.loyalty.services.holds import (  # noqa: PLC0415
        cancel_pending_rewards_for_order,
        cancel_pending_rewards_for_payment,
    )

    credit_refunded_wallet(refund=refund)
    if refund.order_id is not None:
        cancel_pending_rewards_for_order(order_id=refund.order_id)
    elif refund.payment_attempt_id is not None:
        cancel_pending_rewards_for_payment(
            payment_attempt_id=refund.payment_attempt_id, reason_code=refund.reason_code
        )

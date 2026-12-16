"""How a payment is funded: coupon first, then V Coins, then the wallet.

The payment provider is charged only the remainder. The coupon, the coins and the wallet amount
are held, captured and released together. Burned coins are never restored.
"""

from dataclasses import dataclass

from django.db import transaction
from django.db.models import Sum
from django.db.models.functions import Coalesce

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services.customer_payments import CustomerPayment, coins_allowed
from apps.identity.models import User
from apps.loyalty.services.coins import (
    InsufficientCoinsError,
    calculate_coin_burn,
    capture_coins,
    get_customer_coin_balances,
    release_coins,
    reserve_coins,
)
from apps.loyalty.services.coupons import (
    CouponQuote,
    hold_coupon,
    quote_coupon,
    release_coupon,
    use_coupon,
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
class PaymentFunding:
    payment: CustomerPayment
    wallet_paise: int
    coins: int
    coin_discount_paise: int
    coupon: CouponQuote | None

    @property
    def coupon_discount_paise(self) -> int:
        return self.coupon.discount_paise if self.coupon is not None else 0


def quote_payment_funding(
    *,
    customer: User,
    payment: CustomerPayment,
    coupon_code: str = "",
    coin_burn_amount: int = 0,
    wallet_amount_paise: int = 0,
) -> PaymentFunding:
    """Work out how `payment` would be funded. Writes nothing.

    Client amounts above the cap or the balance are refused. A refused coupon raises
    `CouponError`.
    """
    if wallet_amount_paise < 0 or coin_burn_amount < 0:
        raise ValueError("Wallet and coin amounts must be zero or positive.")
    if payment.amount_paise <= 0:
        raise ValueError("The order total must be positive.")
    if coin_burn_amount and not coins_allowed(payment.purpose):
        raise ValueError("V Coins cannot be used on this payment.")
    if wallet_amount_paise and payment.purpose != PaymentAttempt.Purpose.BOOKING_GROUP:
        raise ValueError("The wallet cannot be used on this payment.")

    coupon = (
        quote_coupon(code=coupon_code, customer=customer, payment=payment) if coupon_code else None
    )
    coupon_paise = coupon.discount_paise if coupon is not None else 0

    applied_coins = 0
    coin_discount_paise = 0
    if coin_burn_amount:
        balances = get_customer_coin_balances(customer)
        burn = calculate_coin_burn(
            order_payable_paise=payment.coin_base_paise - coupon_paise,
            requested_coins=coin_burn_amount,
            spendable_coins=int(balances["spendable_coins"]),
        )
        applied_coins = int(burn["applied_burn_coins"])
        coin_discount_paise = int(burn["discount_paise"])
    if coin_burn_amount > applied_coins:
        raise ValueError("The requested coin burn exceeds the server cap or spendable balance.")

    remaining_paise = payment.amount_paise - coupon_paise - coin_discount_paise
    if wallet_amount_paise > remaining_paise:
        raise ValueError("The wallet amount exceeds the amount left after the coupon and coins.")
    if wallet_amount_paise > 0:
        wallet = get_or_create_wallet(customer)
        if wallet.available_balance_paise < wallet_amount_paise:
            raise ValueError("The wallet amount exceeds the available balance.")
    return PaymentFunding(
        payment=payment,
        wallet_paise=wallet_amount_paise,
        coins=applied_coins,
        coin_discount_paise=coin_discount_paise,
        coupon=coupon,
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
    rem_wallet = attempt.wallet_reserved_paise - prior_wallet
    rem_gateway = attempt.gateway_amount_paise - prior_gateway
    rem_coin = attempt.coin_discount_paise - prior_coin

    wallet_credit = min(rem_wallet, attempt.wallet_reserved_paise * refund_paise // total)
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
def reserve_payment_funding(
    *,
    attempt: PaymentAttempt,
    customer: User,
    funding: PaymentFunding,
) -> None:
    if funding.coupon is not None:
        hold_coupon(
            attempt=attempt, customer=customer, payment=funding.payment, quote=funding.coupon
        )
    if funding.wallet_paise > 0:
        wallet = get_or_create_wallet(customer)
        try:
            reserve_wallet(
                wallet=wallet,
                amount_paise=funding.wallet_paise,
                idempotency_key=f"checkout-reserve:{attempt.id}",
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


@transaction.atomic
def capture_payment_funding(*, attempt: PaymentAttempt) -> None:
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
    use_coupon(payment_attempt_id=attempt.id)


@transaction.atomic
def release_payment_funding(*, attempt: PaymentAttempt) -> None:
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
        release_wallet(wallet=reservation.wallet, reservation_transaction_id=reservation.id)
    release_coins(payment_attempt_id=attempt.id)
    release_coupon(payment_attempt_id=attempt.id)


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
    from apps.loyalty.services.holds import cancel_pending_rewards_for_order  # noqa: PLC0415

    credit_refunded_wallet(refund=refund)
    if refund.order_id is not None:
        cancel_pending_rewards_for_order(order_id=refund.order_id)

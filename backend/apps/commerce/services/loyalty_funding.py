"""How a payment is funded: coupon first, then V Coins, then the wallet.

The payment provider is charged only the remainder. The coupon, the coins and the wallet amount
are held, captured and released together. A refund gives the coin share back as coins.
"""

from dataclasses import dataclass

from django.db import transaction
from django.db.models import F, Sum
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
    return_coins,
)
from apps.loyalty.services.coupons import (
    CouponQuote,
    hold_coupon,
    quote_coupon,
    release_coupon,
    return_coupon,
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


@dataclass(frozen=True)
class RefundSplit:
    """Where one refund goes. The four parts always add up to the refund's `amount_paise`."""

    wallet_paise: int
    gateway_paise: int
    coupon_paise: int
    coin_paise: int

    @property
    def cash_paise(self) -> int:
        return self.wallet_paise + self.gateway_paise

    @property
    def total_paise(self) -> int:
        return self.cash_paise + self.coupon_paise + self.coin_paise

    def refund_fields(self) -> dict[str, int]:
        """The `Refund` columns, so no refund path can store some shares and forget others."""
        return {
            "wallet_credit_paise": self.wallet_paise,
            "gateway_refund_paise": self.gateway_paise,
            "coupon_share_paise": self.coupon_paise,
            "coin_share_paise": self.coin_paise,
        }


def captured_value_paise(attempt: PaymentAttempt) -> int:
    """What a captured payment really held when its money landed.

    The bill, less any wallet share or coins that had gone back before the capture and were never
    taken again. A payment is fully refunded when refunds add up to this, not to the bill.
    """
    wallet_held, coins_held = funding_held(attempt)
    value = attempt.amount_paise
    if not wallet_held:
        value -= attempt.wallet_reserved_paise
    if not coins_held:
        value -= attempt.coin_discount_paise
    return value


def left_to_refund(attempt: PaymentAttempt) -> RefundSplit:
    """What each part of the payment still holds, after every refund that has not failed."""
    # Refunds written before the split was stored have no provider share: the whole refund went
    # to the provider.
    sent = Coalesce(F("gateway_refund_paise"), F("amount_paise") - F("wallet_credit_paise"))
    prior = attempt.refunds.exclude(status=Refund.Status.FAILED).aggregate(
        amount=Coalesce(Sum("amount_paise"), 0),
        wallet=Coalesce(Sum("wallet_credit_paise"), 0),
        gateway=Coalesce(Sum(sent), 0),
        coupon=Coalesce(Sum("coupon_share_paise"), 0),
    )
    # Worked out from the rest, so it also covers old refunds whose coin share was not stored.
    coin = prior["amount"] - prior["wallet"] - prior["gateway"] - prior["coupon"]
    wallet_held, coins_held = funding_held(attempt)
    return RefundSplit(
        wallet_paise=attempt.wallet_reserved_paise - prior["wallet"] if wallet_held else 0,
        gateway_paise=attempt.gateway_amount_paise - prior["gateway"],
        coupon_paise=attempt.coupon_discount_paise - prior["coupon"],
        coin_paise=attempt.coin_discount_paise - coin if coins_held else 0,
    )


def funding_held(attempt: PaymentAttempt) -> tuple[bool, bool]:
    """Whether the payment still holds its wallet share and its coins (reserved or spent).

    An attempt that expired or failed gave both back. If its payment lands later and nothing
    took them again, a refund must not return them a second time. A part counts as given back
    only when its released record exists and nothing holds it again.
    """
    from apps.loyalty.models import CoinTransaction  # noqa: PLC0415

    if attempt._state.adding or not (attempt.wallet_reserved_paise or attempt.coins_burned):
        return True, True
    wallet_rows = WalletTransaction.objects.filter(
        payment_attempt=attempt, kind=WalletTransaction.Kind.CHECKOUT_DEBIT
    )
    wallet_held = not (
        wallet_rows.filter(status=WalletTransaction.Status.RELEASED).exists()
        and not wallet_rows.filter(
            status__in=(WalletTransaction.Status.RESERVED, WalletTransaction.Status.CAPTURED)
        ).exists()
    )
    coin_rows = CoinTransaction.objects.filter(
        payment_attempt=attempt,
        kind__in=(CoinTransaction.Kind.RESERVE, CoinTransaction.Kind.BURN),
    )
    coins_held = not (
        coin_rows.filter(status=CoinTransaction.Status.RELEASED).exists()
        and not coin_rows.filter(
            status__in=(CoinTransaction.Status.RESERVED, CoinTransaction.Status.CAPTURED)
        ).exists()
    )
    return wallet_held, coins_held


def retake_released_funding(*, attempt: PaymentAttempt) -> bool:
    """Hold again the wallet share and coins an expired or failed attempt gave back.

    Called when that attempt's payment lands after all and what it pays for is still wanted.
    Returns False when the Customer no longer has them; then nothing is held, and the capture
    must be refunded rather than delivered as if paid in full.
    """
    wallet_held, coins_held = funding_held(attempt)
    if wallet_held and coins_held:
        return True
    customer = _funding_customer(attempt)
    try:
        with transaction.atomic():
            if not wallet_held:
                reserve_wallet(
                    wallet=get_or_create_wallet(customer),
                    amount_paise=attempt.wallet_reserved_paise,
                    # Its own key: the first reservation's key names the released row.
                    idempotency_key=f"checkout-retake:{attempt.id}",
                    payment_attempt=attempt,
                )
            if not coins_held:
                reserve_coins(
                    customer=customer, coins_amount=attempt.coins_burned, payment_attempt=attempt
                )
    except (InsufficientWalletBalanceError, InsufficientCoinsError):
        return False
    return True


def _funding_customer(attempt: PaymentAttempt) -> User:
    """Whose wallet and coins this payment used, from the record of taking them."""
    from apps.loyalty.models import CoinTransaction  # noqa: PLC0415

    coins = (
        CoinTransaction.objects.select_related("customer").filter(payment_attempt=attempt).first()
    )
    if coins is not None:
        return coins.customer
    return (
        WalletTransaction.objects.select_related("wallet__customer")
        .filter(payment_attempt=attempt)
        .order_by("created_at")[0]
        .wallet.customer
    )


def split_refund_amounts(
    *, attempt: PaymentAttempt, refund_paise: int, deposit_only: bool = False
) -> RefundSplit:
    """Split a refund between the wallet, the provider, the coupon and the coins.

    Brief: `docs/coupons-vcoins/README.md` section 2.8. The coupon and coin shares are in
    proportion, rounded down to the paisa and to the whole coin. Cash takes the remainder, capped
    at what the card and the wallet still hold. The refund that empties the payment takes exactly
    what is left of each part, so rounding never strands a paisa.

    `deposit_only` is a refund of a deposit and nothing else: all cash, because no coupon or
    coins ever came off it.
    """
    total = attempt.amount_paise
    if refund_paise <= 0 or total <= 0:
        raise ValueError("Refund split needs a positive amount.")
    left = left_to_refund(attempt)
    if refund_paise > left.total_paise:
        raise ValueError("The refund exceeds the payment total.")
    if refund_paise == left.total_paise:
        return left

    coupon = coin = 0
    if not deposit_only:
        coupon = min(left.coupon_paise, attempt.coupon_discount_paise * refund_paise // total)
        if attempt.coins_burned:
            coins = attempt.coins_burned * refund_paise // total
            coin = min(left.coin_paise, coins * attempt.coin_discount_paise // attempt.coins_burned)
    short = refund_paise - coupon - coin - left.cash_paise
    if short > 0:
        if deposit_only:
            raise ValueError("The payment no longer holds enough cash to return the deposit.")
        # Earlier rounding already paid out this cash, so the coupon and coins absorb it.
        more_coupon = min(short, left.coupon_paise - coupon)
        coupon += more_coupon
        coin += short - more_coupon

    cash = refund_paise - coupon - coin
    wallet = min(left.wallet_paise, cash, attempt.wallet_reserved_paise * refund_paise // total)
    wallet += max(0, cash - wallet - left.gateway_paise)
    return RefundSplit(
        wallet_paise=wallet, gateway_paise=cash - wallet, coupon_paise=coupon, coin_paise=coin
    )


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
            # For a top-up this is the credit that never arrived; a payment that lands later
            # still credits it (`complete_wallet_top_up_payment` accepts a released row).
            kind__in=(WalletTransaction.Kind.CHECKOUT_DEBIT, WalletTransaction.Kind.TOP_UP),
            status=WalletTransaction.Status.RESERVED,
        )
        .first()
    )
    if reservation is not None:
        release_wallet(wallet=reservation.wallet, reservation_transaction_id=reservation.id)
    release_coins(payment_attempt_id=attempt.id)
    release_coupon(payment_attempt_id=attempt.id)


def credit_refunded_wallet(*, refund: Refund) -> None:
    """Restore the wallet share of a succeeded refund. Idempotent."""
    if refund.wallet_credit_paise <= 0 or refund.payment_attempt_id is None:
        return
    attempt = PaymentAttempt.objects.get(id=refund.payment_attempt_id)
    wallet = get_or_create_wallet(_funding_customer(attempt))
    credit_wallet(
        wallet=wallet,
        amount_paise=refund.wallet_credit_paise,
        kind=WalletTransaction.Kind.REFUND_CREDIT,
        idempotency_key=f"wallet-refund:{refund.id}",
        payment_attempt=attempt,
        order=refund.order,
        notes="Checkout refund restored to wallet",
    )


def _return_coin_share(*, refund: Refund) -> None:
    attempt = refund.payment_attempt
    if attempt is None or refund.coin_share_paise <= 0 or attempt.coin_discount_paise <= 0:
        return
    before = (
        attempt.refunds.filter(status=Refund.Status.SUCCEEDED)
        .exclude(id=refund.id)
        .aggregate(total=Coalesce(Sum("coin_share_paise"), 0))["total"]
    )

    def coins_in(share_paise: int) -> int:
        return share_paise * attempt.coins_burned // attempt.coin_discount_paise

    # From running totals, so parts of a coin spread over several refunds still add up.
    coins = coins_in(before + refund.coin_share_paise) - coins_in(before)
    refund.coins_returned = return_coins(payment_attempt_id=attempt.id, coins=coins)
    refund.save(update_fields=("coins_returned",))


def return_coupon_if_fully_refunded(*, attempt: PaymentAttempt) -> None:
    """The whole payment went back and nothing was kept, so the code can be used again."""
    if attempt.status == PaymentAttempt.Status.REFUNDED:
        return_coupon(payment_attempt_id=attempt.id)


def apply_refund_to_loyalty(*, refund: Refund) -> None:
    """Everything a succeeded refund changes on the loyalty side. Call once, as it succeeds.

    The wallet share goes back to the wallet and the coin share goes back as coins. Coins or
    referral rewards that the refunded booking earned are cancelled if they are still in their
    waiting period.
    """
    from apps.loyalty.services.holds import cancel_pending_rewards_for_order  # noqa: PLC0415

    credit_refunded_wallet(refund=refund)
    _return_coin_share(refund=refund)
    if refund.order_id is not None:
        cancel_pending_rewards_for_order(order_id=refund.order_id)

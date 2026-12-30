"""The pay box: what a payment would come to with a coupon, V Coins and the wallet.

Brief: `docs/coupons-vcoins/README.md` section 2.9 and task 7. The clients show these numbers and
do no money maths of their own. The split comes from `quote_payment_funding`, the same function
payment start uses, so the preview and the charge cannot disagree.
"""

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from apps.carts.models import BookingGroup
from apps.commerce.models import PaymentAttempt
from apps.identity.models import User
from apps.loyalty import exceptions as loyalty_exceptions
from apps.loyalty.models import CouponUse
from apps.loyalty.services.coins import calculate_coin_burn, get_customer_coin_balances
from apps.loyalty.services.coupons import quote_coupon
from apps.wallet.services import get_or_create_wallet

from .customer_payments import (
    CustomerPayment,
    ReferenceKind,
    coins_allowed,
    load_customer_payment,
)
from .loyalty_funding import PaymentFunding, quote_payment_funding


def build_payment_preview(
    *,
    customer: User,
    payment: CustomerPayment,
    coupon_code: str = "",
    use_coins: bool = False,
    use_wallet: bool = False,
    started: PaymentAttempt | None = None,
) -> dict[str, Any]:
    """Every line of the pay box for `payment`. Holds nothing and reserves nothing.

    A refused coupon is not an error here: it comes back as `coupon_error` and the rest of the
    box is worked out without it.

    `started` is a payment the customer already started for this reference. The box then shows
    what that payment holds, and the switches are ignored: its coupon is already counted against
    the customer's uses, so checking it again would refuse their own coupon.
    """
    if started is not None:
        return _started_preview(customer=customer, payment=payment, attempt=started)
    code = coupon_code.strip().upper()
    coupon = None
    coupon_error = None
    if code:
        try:
            coupon = quote_coupon(code=code, customer=customer, payment=payment)
        except loyalty_exceptions.CouponError as exc:
            coupon_error = {"code": exc.error_code, "message": exc.safe_message}
    coupon_paise = coupon.discount_paise if coupon is not None else 0

    balances = get_customer_coin_balances(customer)
    spendable_coins = int(balances["spendable_coins"])
    coins_ok = coins_allowed(payment.purpose)
    usable_coins = saving_paise = 0
    if coins_ok and spendable_coins:
        burn = calculate_coin_burn(
            order_payable_paise=payment.coin_base_paise - coupon_paise,
            requested_coins=spendable_coins,
            spendable_coins=spendable_coins,
        )
        usable_coins = int(burn["applied_burn_coins"])
        saving_paise = int(burn["discount_paise"])

    is_fixed_price_booking = payment.purpose == PaymentAttempt.Purpose.BOOKING_GROUP
    wallet_balance_paise = 0
    wallet_paise = 0
    if is_fixed_price_booking:
        wallet_balance_paise = max(0, get_or_create_wallet(customer).available_balance_paise)
        if use_wallet:
            left = payment.amount_paise - coupon_paise - (saving_paise if use_coins else 0)
            wallet_paise = min(wallet_balance_paise, left)

    funding = quote_payment_funding(
        customer=customer,
        payment=payment,
        coupon_code=code if coupon is not None else "",
        coin_burn_amount=usable_coins if use_coins else 0,
        wallet_amount_paise=wallet_paise,
    )

    return {
        **_price_lines(payment),
        "payment_attempt_id": None,
        "coupon": (
            {"code": code, "discount_paise": funding.coupon_discount_paise}
            if coupon is not None
            else None
        ),
        "coupon_error": coupon_error,
        "coins": {
            "allowed": coins_ok,
            "usable_coins": usable_coins,
            "saving_paise": saving_paise,
            "applied_coins": funding.coins,
            "discount_paise": funding.coin_discount_paise,
            **_waiting_coins(balances),
        },
        "wallet": {
            "allowed": is_fixed_price_booking,
            "balance_paise": wallet_balance_paise,
            "applied_paise": funding.wallet_paise,
        },
        "to_pay_paise": (
            payment.amount_paise
            - funding.coupon_discount_paise
            - funding.coin_discount_paise
            - funding.wallet_paise
        ),
    }


_PAYMENT_IN_PROGRESS = (
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.AUTHORIZED,
)


@dataclass(frozen=True, slots=True)
class PendingPayment:
    """What a booking that is not paid yet will ask the customer for."""

    bill_paise: int
    coupon_code: str
    coupon_discount_paise: int
    #: Why the coupon chosen at checkout no longer applies. Then `to_pay_paise` is without it.
    coupon_error: str
    #: Set once a payment has started: the amounts are what that payment holds.
    payment_attempt_id: UUID | None
    to_pay_paise: int
    currency: str


def pending_payment(*, group: BookingGroup) -> PendingPayment | None:
    """The amount to show before a booking is paid. None once there is nothing left to pay.

    A payment in progress is the truth, because its coupon and coins are held for it. Until then
    the coupon chosen at checkout is checked again: it may have run out since.
    """
    checkout = getattr(group, "checkout", None)
    if checkout is None or group.status not in BookingGroup.AWAITING_PAYMENT_STATUSES:
        return None
    # Read through `all()`, so a page of bookings can load every attempt in one query.
    attempt = next(
        (
            attempt
            for attempt in checkout.payment_attempts.all()
            if group.status == BookingGroup.Status.PAYMENT_PENDING
            and attempt.status in _PAYMENT_IN_PROGRESS
        ),
        None,
    )
    bill_paise = group.quote.total_paise
    code = checkout.coupon_code.strip().upper()
    discount = 0
    error = ""
    if attempt is not None:
        use = getattr(attempt, "coupon_use", None)
        code = str(use.rule_snapshot.get("code", "")) if use is not None else ""
        discount = attempt.coupon_discount_paise
    elif code:
        payment = load_customer_payment(
            kind=ReferenceKind.CHECKOUT, reference_id=checkout.id, customer=group.customer
        )
        try:
            discount = quote_coupon(
                code=code, customer=group.customer, payment=payment
            ).discount_paise
        except loyalty_exceptions.CouponError as exc:
            error = exc.safe_message
    return PendingPayment(
        bill_paise=bill_paise,
        coupon_code=code,
        coupon_discount_paise=discount,
        coupon_error=error,
        payment_attempt_id=attempt.id if attempt is not None else None,
        to_pay_paise=attempt.gateway_amount_paise if attempt else bill_paise - discount,
        currency=group.quote.currency,
    )


def _price_lines(payment: CustomerPayment) -> dict[str, Any]:
    """The bill in parts: `price + taxes_and_fee + deposit = amount`."""
    price_paise = payment.discount_base_paise(None) or payment.coin_base_paise
    return {
        "amount_paise": payment.amount_paise,
        "price_paise": price_paise,
        "taxes_and_fee_paise": payment.coin_base_paise - price_paise,
        "deposit_paise": payment.deposit_paise,
        "lines": payment.lines,
    }


def _waiting_coins(balances: dict[str, Any]) -> dict[str, Any]:
    return {
        "spendable_coins": int(balances["spendable_coins"]),
        "pending_coins": int(balances["pending_coins"]),
        "next_unlock_coins": int(balances["next_pending_coins"]),
        "next_unlock_at": balances["next_pending_available_at"],
    }


def _started_preview(
    *, customer: User, payment: CustomerPayment, attempt: PaymentAttempt
) -> dict[str, Any]:
    held_code = (
        CouponUse.objects.filter(payment_attempt=attempt)
        .values_list("coupon__code", flat=True)
        .first()
    )
    is_fixed_price_booking = payment.purpose == PaymentAttempt.Purpose.BOOKING_GROUP
    return {
        **_price_lines(payment),
        "payment_attempt_id": attempt.id,
        "coupon": (
            {"code": held_code, "discount_paise": attempt.coupon_discount_paise}
            if held_code is not None
            else None
        ),
        "coupon_error": None,
        "coins": {
            "allowed": coins_allowed(payment.purpose),
            "usable_coins": attempt.coins_burned,
            "saving_paise": attempt.coin_discount_paise,
            "applied_coins": attempt.coins_burned,
            "discount_paise": attempt.coin_discount_paise,
            **_waiting_coins(get_customer_coin_balances(customer)),
        },
        "wallet": {
            "allowed": is_fixed_price_booking,
            "balance_paise": (
                max(0, get_or_create_wallet(customer).available_balance_paise)
                if is_fixed_price_booking
                else 0
            ),
            "applied_paise": attempt.wallet_reserved_paise,
        },
        "to_pay_paise": attempt.gateway_amount_paise,
    }


def quote_expected_funding(
    *,
    customer: User,
    payment: CustomerPayment,
    coupon_code: str = "",
    coin_burn_amount: int = 0,
    wallet_amount_paise: int = 0,
    expected_to_pay_paise: int | None = None,
) -> PaymentFunding:
    """`quote_payment_funding`, for a payment that is about to start.

    When the client says what it showed the customer (`expected_to_pay_paise`), anything that
    would make the charge differ is refused with the fresh preview, so the customer never pays an
    amount they did not see.
    """

    def changed() -> loyalty_exceptions.CouponError:
        return loyalty_exceptions.preview_changed(
            build_payment_preview(
                customer=customer,
                payment=payment,
                coupon_code=coupon_code,
                use_coins=coin_burn_amount > 0,
                use_wallet=wallet_amount_paise > 0,
            )
        )

    try:
        funding = quote_payment_funding(
            customer=customer,
            payment=payment,
            coupon_code=coupon_code,
            coin_burn_amount=coin_burn_amount,
            wallet_amount_paise=wallet_amount_paise,
        )
    except (loyalty_exceptions.CouponError, ValueError) as exc:
        if expected_to_pay_paise is None:
            raise
        raise changed() from exc
    to_pay_paise = (
        payment.amount_paise
        - funding.coupon_discount_paise
        - funding.coin_discount_paise
        - funding.wallet_paise
    )
    if expected_to_pay_paise is not None and to_pay_paise != expected_to_pay_paise:
        raise changed()
    return funding

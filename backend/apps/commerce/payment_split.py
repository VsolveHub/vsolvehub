"""How an Order was paid using wallet money, V Coins and online payment.

The receipt and PDF share this breakdown. V Coins fund the full bill, including its unchanged
tax. The legacy `coin_discount_paise` field records coin funding. `paid_paise` remains wallet
plus online for API compatibility. Receipts display the Order total as the total paid.
"""

from dataclasses import dataclass
from uuid import UUID

from apps.commerce.models import Order, PaymentAttempt
from apps.commerce.services.base import PAYMENT_FINAL_STATES


@dataclass(frozen=True, slots=True)
class PaymentSplit:
    coins_used: int
    coin_discount_paise: int
    wallet_paise: int
    online_paise: int
    coupon_paise: int = 0

    @property
    def paid_paise(self) -> int:
        return self.wallet_paise + self.online_paise

    @property
    def is_online_only(self) -> bool:
        """Nothing but an online payment: there is no split to explain."""
        return self.wallet_paise == 0 and self.coin_discount_paise == 0


def order_payment_split(order: Order) -> PaymentSplit | None:
    """The split of the payment that paid for this Order, or None when none is recorded.

    The payment is chosen as refunds choose it (`services.refunds.request_unit_refund`).
    """
    attempt = (
        order.checkout.payment_attempts.filter(status__in=PAYMENT_FINAL_STATES)
        .order_by("-captured_at")
        .first()
    )
    if attempt is None:
        return None
    return PaymentSplit(
        coins_used=attempt.coins_burned,
        coin_discount_paise=attempt.coin_discount_paise,
        wallet_paise=attempt.wallet_reserved_paise,
        online_paise=attempt.gateway_amount_paise,
        coupon_paise=attempt.coupon_discount_paise,
    )


def order_total_paid_paise(order: Order) -> int:
    """What the Customer paid: the bill less the coupon. The Order total is the bill before it."""
    split = order_payment_split(order)
    return order.total_paise - (split.coupon_paise if split is not None else 0)


def payment_coupon(payment_attempt_id: UUID | None) -> tuple[int, str]:
    """What a coupon took off one payment, and its code as it was when it was used."""
    from apps.loyalty.models import CouponUse  # noqa: PLC0415 - loyalty builds on commerce

    if payment_attempt_id is None:
        return 0, ""
    discount = (
        PaymentAttempt.objects.filter(id=payment_attempt_id)
        .values_list("coupon_discount_paise", flat=True)
        .first()
    )
    if not discount:
        return 0, ""
    use = CouponUse.objects.filter(payment_attempt_id=payment_attempt_id).first()
    return discount, str(use.rule_snapshot.get("code", "")) if use else ""

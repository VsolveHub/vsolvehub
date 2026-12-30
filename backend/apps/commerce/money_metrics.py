"""What each money figure in Operations means. Every total, tab, report and export counts here.

    bill value      = coupon funded + V Coins used + wallet used + online collected
    customer paid   = bill value - coupon funded
    gross reversal  = cash refunded + V Coins restored + the coupon share that was reversed
    net customer    = customer paid - cash refunded - V Coins restored

A payment counts once it was captured, whatever happened to it later: a refund never makes the
payment itself disappear. A payment taken twice for the same thing (`duplicate_of`) is left out
together with its refund. So are wallet top-ups, whose money is counted when it is spent: use
`top_ups_paise` to show them on their own.
"""

from dataclasses import dataclass

from django.db import models
from django.db.models.functions import Coalesce

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services.base import UNFUNDED_CAPTURE_CODE
from apps.commerce.services.loyalty_funding import funding_held

#: The part of a refund that is money, to the wallet and online. Older refunds were all online.
REFUND_CASH = models.F("wallet_credit_paise") + Coalesce(
    models.F("gateway_refund_paise"), models.F("amount_paise") - models.F("wallet_credit_paise")
)


@dataclass(frozen=True, slots=True)
class MoneyMetrics:
    payments: int = 0
    bill_value: int = 0
    coupon_funded: int = 0
    customer_paid: int = 0
    #: V Coins, at the value they paid.
    coins_used: int = 0
    wallet_used: int = 0
    online_collected: int = 0
    #: Money that reached the customer, in their wallet or through the provider.
    cash_refunded: int = 0
    wallet_refunded: int = 0
    online_refunded: int = 0
    #: V Coins put back, at the value they had paid.
    coins_restored: int = 0
    coupon_reversed: int = 0
    gross_reversal: int = 0
    #: Money we owe back that has not arrived, including refunds that failed.
    outstanding_refund: int = 0

    @property
    def net_customer_payment(self) -> int:
        return self.customer_paid - self.cash_refunded - self.coins_restored

    @property
    def coupon_cost(self) -> int:
        return self.coupon_funded - self.coupon_reversed

    @property
    def coin_cost(self) -> int:
        return self.coins_used - self.coins_restored


def counted_payments(
    attempts: models.QuerySet[PaymentAttempt] | None = None,
) -> models.QuerySet[PaymentAttempt]:
    """The captured payments among ``attempts`` (all of them by default) that totals count."""
    rows = PaymentAttempt.objects.filter(captured_at__isnull=False, duplicate_of__isnull=True)
    rows = rows.exclude(purpose=PaymentAttempt.Purpose.WALLET_TOP_UP)
    if attempts is None:
        return rows
    # A subquery, so the caller's joins, ordering and annotations cannot multiply a payment.
    return rows.filter(id__in=attempts.order_by().values("id"))


def top_ups_paise(attempts: models.QuerySet[PaymentAttempt]) -> int:
    """Money added to wallets by the captured top-ups in ``attempts``."""
    rows = PaymentAttempt.objects.filter(
        id__in=attempts.order_by().values("id"),
        captured_at__isnull=False,
        purpose=PaymentAttempt.Purpose.WALLET_TOP_UP,
    )
    return int(rows.aggregate(v=_sum("amount_paise"))["v"])


def _sum(expression: str | models.expressions.Combinable, **filters: object) -> Coalesce:
    condition = models.Q(**filters) if filters else None
    return Coalesce(
        models.Sum(expression, filter=condition),
        models.Value(0),
        output_field=models.BigIntegerField(),
    )


#: Marks the late captures whose wallet money or coins may already have gone back.
LANDED_UNFUNDED = models.Exists(
    Refund.objects.filter(payment_attempt=models.OuterRef("pk"), reason_code=UNFUNDED_CAPTURE_CODE)
)


def funding_not_taken(attempt: PaymentAttempt) -> tuple[int, int]:
    """Wallet money and coin value of a late capture that had already gone back."""
    wallet_held, coins_held = funding_held(attempt)
    return (
        0 if wallet_held else attempt.wallet_reserved_paise,
        0 if coins_held else attempt.coin_discount_paise,
    )


def payments_missing_funding(
    paid: models.QuerySet[PaymentAttempt],
) -> list[tuple[PaymentAttempt, int, int]]:
    """Each late capture in ``paid`` with the wallet money and coins it never held. Very few."""
    return [(item, *funding_not_taken(item)) for item in paid.filter(LANDED_UNFUNDED)]


def refund_metrics(refunds: models.QuerySet[Refund]) -> MoneyMetrics:
    """The refund figures of ``refunds`` alone; every payment figure stays zero."""
    done = Refund.Status.SUCCEEDED
    row = Refund.objects.filter(
        id__in=refunds.order_by().values("id"), replaced_by__isnull=True
    ).aggregate(
        cash=_sum(REFUND_CASH, status=done),
        wallet=_sum("wallet_credit_paise", status=done),
        coins=_sum("coin_share_paise", status=done),
        coupon=_sum("coupon_share_paise", status=done),
        gross=_sum("amount_paise", status=done),
        every_cash=_sum(REFUND_CASH),
    )
    return MoneyMetrics(
        cash_refunded=row["cash"],
        wallet_refunded=row["wallet"],
        online_refunded=row["cash"] - row["wallet"],
        coins_restored=row["coins"],
        coupon_reversed=row["coupon"],
        gross_reversal=row["gross"],
        outstanding_refund=row["every_cash"] - row["cash"],
    )


def money_metrics(attempts: models.QuerySet[PaymentAttempt] | None = None) -> MoneyMetrics:
    """Every figure for the payments in ``attempts``, with whatever was refunded on them since."""
    paid = counted_payments(attempts)
    row = paid.aggregate(
        n=models.Count("id"),
        bill=_sum("amount_paise"),
        coupon=_sum("coupon_discount_paise"),
        coins=_sum("coin_discount_paise"),
        wallet=_sum("wallet_reserved_paise"),
    )
    missing = payments_missing_funding(paid)
    no_wallet = sum(wallet for _attempt, wallet, _coins in missing)
    no_coins = sum(coins for _attempt, _wallet, coins in missing)
    bill = row["bill"] - no_wallet - no_coins
    coins = row["coins"] - no_coins
    wallet = row["wallet"] - no_wallet
    refunded = refund_metrics(Refund.objects.filter(payment_attempt__in=paid))
    return MoneyMetrics(
        payments=row["n"],
        bill_value=bill,
        coupon_funded=row["coupon"],
        customer_paid=bill - row["coupon"],
        coins_used=coins,
        wallet_used=wallet,
        online_collected=bill - row["coupon"] - coins - wallet,
        cash_refunded=refunded.cash_refunded,
        wallet_refunded=refunded.wallet_refunded,
        online_refunded=refunded.online_refunded,
        coins_restored=refunded.coins_restored,
        coupon_reversed=refunded.coupon_reversed,
        gross_reversal=refunded.gross_reversal,
        outstanding_refund=refunded.outstanding_refund,
    )

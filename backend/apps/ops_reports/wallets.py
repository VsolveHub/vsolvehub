"""Operations view of customer wallets: what the platform holds, who holds it, what is stuck.

Read only. Balances are never stored: every figure here is summed from the wallet ledger, so the
columns of one row always reconcile:

    added + refunded + other credits - spent = available + on hold
"""

from datetime import timedelta
from typing import Any, Final

from django.conf import settings
from django.db.models import Count, Exists, F, Max, OuterRef, Q, QuerySet, Subquery, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.commerce.models import Booking, FinancialException
from apps.identity.models import User
from apps.wallet.models import WalletAccount, WalletTransaction

from .customers import customer_search

_Kind = WalletTransaction.Kind
_Status = WalletTransaction.Status

#: After a top-up's window ends, the sweep needs a few runs to close it. Only later is it stuck.
_STUCK_GRACE: Final = timedelta(minutes=5)

_PENDING = Q(kind=_Kind.TOP_UP, status=_Status.RESERVED)
_FAILED = Q(kind=_Kind.TOP_UP, status=_Status.RELEASED)
_ADDED = Q(kind=_Kind.TOP_UP, status=_Status.CAPTURED)
_SPENT = Q(kind=_Kind.CHECKOUT_DEBIT, status=_Status.CAPTURED)
_ON_HOLD = Q(status=_Status.RESERVED, amount_paise__lt=0)

#: Wallet list filters. `attention` is the only one that means "somebody must look".
WALLET_FILTERS: Final = ("all", "positive", "zero", "on_hold", "pending", "failed", "attention")


def needs_attention() -> Q:
    """Top-ups a person must look at: not credited, and either long overdue or in dispute.

    An ordinary pending top-up is a customer still paying, so being pending is not enough.
    """
    window = timedelta(seconds=settings.WALLET_TOP_UP_WINDOW_SECONDS)
    overdue = _PENDING & Q(created_at__lt=timezone.now() - window - _STUCK_GRACE)
    disputed = Q(
        Exists(
            FinancialException.objects.filter(
                payment_attempt=OuterRef("payment_attempt"),
                status=FinancialException.Status.OPEN,
            )
        ),
        kind=_Kind.TOP_UP,
        status__in=(_Status.RESERVED, _Status.RELEASED),
    )
    return overdue | disputed


def _total(**ledger: Any) -> Coalesce:
    """Sum of one wallet's ledger rows matching `ledger`."""
    rows = Q(**{f"transactions__{lookup}": value for lookup, value in ledger.items()})
    return Coalesce(Sum("transactions__amount_paise", filter=rows), 0)


def _has(condition: Q) -> Exists:
    return Exists(WalletTransaction.objects.filter(condition, wallet=OuterRef("pk")))


def wallet_directory(*, query: str = "", state: str = "all") -> QuerySet[WalletAccount, Any]:
    """Every wallet with its totals, narrowed by name or phone and by one of `WALLET_FILTERS`."""
    captured = _Status.CAPTURED
    rows = WalletAccount.objects.select_related("customer").annotate(
        total_paise=_total(status=captured),
        on_hold_paise=-_total(status=_Status.RESERVED, amount_paise__lt=0),
        added_paise=_total(status=captured, kind=_Kind.TOP_UP),
        spent_paise=-_total(status=captured, kind=_Kind.CHECKOUT_DEBIT),
        refunded_paise=_total(status=captured, kind=_Kind.REFUND_CREDIT),
        last_activity_at=Max("transactions__created_at"),
    )
    rows = rows.annotate(
        available_paise=F("total_paise") - F("on_hold_paise"),
        # Referral rewards and manual changes: whatever is left once the named columns are out.
        other_credits_paise=F("total_paise")
        + F("spent_paise")
        - F("added_paise")
        - F("refunded_paise"),
    )
    query = query.strip()
    if query:
        rows = rows.filter(customer__in=User.objects.filter(customer_search(query)))
    conditions: dict[str, Q | Exists] = {
        "positive": Q(total_paise__gt=0),
        "zero": Q(total_paise=0),
        "on_hold": Q(on_hold_paise__gt=0),
        "pending": _has(_PENDING),
        "failed": _has(_FAILED),
        "attention": _has(needs_attention()),
    }
    return rows if state == "all" else rows.filter(conditions[state])


def wallet_summary() -> dict[str, int]:
    """The numbers above the list. "This month" is the calendar month in local time."""
    month_start = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    this_month = Q(created_at__gte=month_start)
    ledger = WalletTransaction.objects.all()

    def measure(condition: Q) -> tuple[int, int, int]:
        row = ledger.filter(condition).aggregate(
            paise=Coalesce(Sum("amount_paise"), 0),
            payments=Count("id"),
            customers=Count("wallet", distinct=True),
        )
        return abs(int(row["paise"])), int(row["payments"]), int(row["customers"])

    total_paise = ledger.filter(status=_Status.CAPTURED).aggregate(
        paise=Coalesce(Sum("amount_paise"), 0)
    )["paise"]
    added_paise, _, added_customers = measure(_ADDED & this_month)
    spent_paise, _, spent_customers = measure(_SPENT & this_month)
    on_hold_paise, _, on_hold_customers = measure(_ON_HOLD)
    pending_paise, pending_payments, _ = measure(_PENDING)
    attention_paise, attention_payments, _ = measure(needs_attention())
    return {
        "total_paise": int(total_paise),
        "funded_customers": wallet_directory(state="positive").count(),
        "added_this_month_paise": added_paise,
        "added_this_month_customers": added_customers,
        "spent_this_month_paise": spent_paise,
        "spent_this_month_customers": spent_customers,
        "on_hold_paise": on_hold_paise,
        "on_hold_customers": on_hold_customers,
        "pending_paise": pending_paise,
        "pending_payments": pending_payments,
        "attention_paise": attention_paise,
        "attention_payments": attention_payments,
    }


def customer_wallet_history(customer: User) -> QuerySet[WalletTransaction, Any]:
    """Every ledger entry of one customer, with the booking it paid for and who adjusted it."""
    visits = Booking.objects.filter(
        order__booking_group=OuterRef("payment_attempt__booking_group")
    ).order_by("scheduled_start", "id")
    return (
        WalletTransaction.objects.filter(wallet__customer=customer)
        .select_related("payment_attempt", "adjusted_by")
        .annotate(
            booking_id=Subquery(visits.values("id")[:1]),
            is_stuck=Exists(WalletTransaction.objects.filter(needs_attention(), pk=OuterRef("pk"))),
        )
    )


#: What a failed top-up says when the provider gave no reason of its own.
_FAILURE_TEXT: Final = {
    "payment_attempt_expired": "Not paid in time",
    "provider_order_rejected": "Razorpay refused the payment request",
    "provider_order_amount_mismatch": "Amount did not match Razorpay",
    "provider_payment_amount_mismatch": "Amount did not match Razorpay",
    "provider_payment_failed": "The payment was declined",
}


def top_up_failure_reason(txn: WalletTransaction) -> str:
    """Why a top-up is not credited, or blank. A declined try can still be retried and paid."""
    attempt = txn.payment_attempt
    if txn.kind != _Kind.TOP_UP or txn.status == _Status.CAPTURED or attempt is None:
        return ""
    return attempt.failure_reason or _FAILURE_TEXT.get(attempt.failure_code, "")

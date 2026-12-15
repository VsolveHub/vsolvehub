"""Operations view of V Coins and referrals: how many there are, who has them, where they stand.

Read only. Earning, spending and paying stay in `apps.loyalty.services`.
"""

from datetime import timedelta
from typing import Any, Final

from django.db.models import Count, Exists, OuterRef, Q, QuerySet, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.identity.models import User
from apps.loyalty.models import CoinGrant, CoinTransaction, ReferralAttribution, ReferralReward
from apps.loyalty.services.coins import get_active_burn_policy

from .customers import customer_search

_Status = CoinGrant.Status

#: The same "soon" customers see on their own coins page.
_EXPIRING_WITHIN: Final = timedelta(days=30)

#: Coins list filters.
COIN_FILTERS: Final = ("all", "usable", "waiting", "expiring")


def _expiring(prefix: str = "") -> Q:
    now = timezone.now()
    return Q(
        **{
            f"{prefix}status": _Status.UNLOCKED,
            f"{prefix}spendable_coins__gt": 0,
            f"{prefix}expires_at__gt": now,
            f"{prefix}expires_at__lte": now + _EXPIRING_WITHIN,
        }
    )


def coin_directory(*, query: str = "", state: str = "all") -> QuerySet[User, Any]:
    """Every customer who was ever given coins, with their totals across all of them."""
    usable = Q(coin_grants__status=_Status.UNLOCKED)
    waiting = Q(coin_grants__status__in=(_Status.PENDING, _Status.PROMISED))
    rows = User.objects.filter(Exists(CoinGrant.objects.filter(customer=OuterRef("pk")))).annotate(
        usable_coins=Coalesce(Sum("coin_grants__spendable_coins", filter=usable), 0),
        waiting_coins=Coalesce(Sum("coin_grants__locked_coins", filter=waiting), 0),
        used_coins=Coalesce(Sum("coin_grants__burned_coins"), 0),
        expired_coins=Coalesce(Sum("coin_grants__expired_coins"), 0),
        expiring_coins=Coalesce(
            Sum("coin_grants__spendable_coins", filter=_expiring("coin_grants__")), 0
        ),
    )
    query = query.strip()
    if query:
        rows = rows.filter(customer_search(query))
    conditions = {
        "usable": Q(usable_coins__gt=0),
        "waiting": Q(waiting_coins__gt=0),
        "expiring": Q(expiring_coins__gt=0),
    }
    return rows if state == "all" else rows.filter(conditions[state])


def coin_summary() -> dict[str, int]:
    """The numbers above the coins list. "This month" is the calendar month in local time."""
    month_start = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    def measure(condition: Q, field: str) -> tuple[int, int]:
        row = CoinGrant.objects.filter(condition).aggregate(
            coins=Coalesce(Sum(field), 0), customers=Count("customer", distinct=True)
        )
        return int(row["coins"]), int(row["customers"])

    usable, usable_customers = measure(
        Q(status=_Status.UNLOCKED, spendable_coins__gt=0), "spendable_coins"
    )
    waiting, waiting_customers = measure(
        Q(status__in=(_Status.PENDING, _Status.PROMISED), locked_coins__gt=0), "locked_coins"
    )
    expiring, expiring_customers = measure(_expiring(), "spendable_coins")
    # Coins cancelled by a refund or taken back by Operations were not given in the end.
    given, given_customers = measure(
        Q(created_at__gte=month_start) & ~Q(status__in=(_Status.CANCELLED, _Status.REVERSED)),
        "coins_amount",
    )
    used = CoinTransaction.objects.filter(
        kind=CoinTransaction.Kind.BURN,
        status=CoinTransaction.Status.CAPTURED,
        created_at__gte=month_start,
    ).aggregate(coins=Coalesce(Sum("amount"), 0), customers=Count("customer", distinct=True))
    return {
        "usable_coins": usable,
        "usable_customers": usable_customers,
        "usable_value_paise": usable * get_active_burn_policy().coin_value_paise,
        "waiting_coins": waiting,
        "waiting_customers": waiting_customers,
        "expiring_coins": expiring,
        "expiring_customers": expiring_customers,
        "given_this_month_coins": given,
        "given_this_month_customers": given_customers,
        "used_this_month_coins": -int(used["coins"]),
        "used_this_month_customers": int(used["customers"]),
    }


def referral_summary() -> dict[str, int]:
    """How many invited friends are at each step, and what paid referrals have cost."""
    status = ReferralAttribution.Status
    counts = ReferralAttribution.objects.aggregate(
        joined=Count("id"),
        waiting=Count("id", filter=Q(status=status.PENDING)),
        on_the_way=Count("id", filter=Q(status=status.QUALIFIED)),
        paid=Count("id", filter=Q(status=status.REWARDED)),
        rejected=Count("id", filter=Q(status=status.INELIGIBLE)),
        reversed=Count("id", filter=Q(status=status.REVERSED)),
    )
    paid = ReferralReward.objects.filter(attribution__status=status.REWARDED).aggregate(
        paid_coins=Coalesce(Sum("coins_amount"), 0),
        paid_wallet_paise=Coalesce(Sum("wallet_paise"), 0),
    )
    return {**counts, **paid}

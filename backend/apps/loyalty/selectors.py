"""What a Customer reads about their V Coins: what a visit earned, and the words for each line of
their coin history.

Read-only: nothing here creates, moves or releases coins (that is `services/coins.py`).
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from uuid import UUID

from django.db.models import Prefetch
from django.utils import timezone

from apps.carts.models import FulfilmentUnitLine
from apps.loyalty.models import CoinBurnPolicy, CoinGrant, CoinTransaction

# ---------------------------------------------------------------------------
# What one visit earned
# ---------------------------------------------------------------------------

CoinsRewardStatus = Literal["WAITING", "READY", "EARNED", "CANCELLED"]

_WAITING = frozenset({CoinGrant.Status.PENDING, CoinGrant.Status.PROMISED})


@dataclass(frozen=True, slots=True)
class CoinsReward:
    coins: int
    status: CoinsRewardStatus
    #: When waiting coins can be used; null when ready, cancelled, or no date is known yet.
    usable_from: datetime | None
    #: What `coins` are worth at checkout under the active burn policy; null when none is set.
    worth_paise: int | None


def coins_reward_for_booking(*, customer_id: UUID, booking_id: UUID) -> CoinsReward | None:
    """The coins this booking earned its Customer, or None when it earned none.

    Only that Customer's grants: a grant for the same booking id that belongs to someone else is
    never shown.

    - READY: some coins can be spent now (UNLOCKED), even if others are still waiting.
    - WAITING: none can be spent yet; some are in their waiting period (PENDING) or locked
      (PROMISED).
    - EARNED: the coins were earned and have since been spent or have expired.
    - CANCELLED: every grant was cancelled because the booking was refunded. `coins` is then the
      total that was cancelled (only PENDING grants are cancelled, so nothing was spent yet).

    Grants Operations reversed are left out: that was not a refund, and the page must not say so.
    """

    grants = list(
        CoinGrant.objects.filter(
            customer_id=customer_id,
            source_type=CoinGrant.SourceType.BOOKING,
            source_id=booking_id,
        )
        .exclude(status=CoinGrant.Status.REVERSED)
        .only("coins_amount", "status", "available_at")
    )
    if not grants:
        return None

    live = [grant for grant in grants if grant.status != CoinGrant.Status.CANCELLED]
    if not live:
        return CoinsReward(
            coins=sum(grant.coins_amount for grant in grants),
            status="CANCELLED",
            usable_from=None,
            worth_paise=None,
        )

    coins = sum(grant.coins_amount for grant in live)
    worth = _worth_paise(coins)
    if any(grant.status == CoinGrant.Status.UNLOCKED for grant in live):
        return CoinsReward(coins=coins, status="READY", usable_from=None, worth_paise=worth)

    waiting = [grant for grant in live if grant.status in _WAITING]
    if not waiting:
        return CoinsReward(coins=coins, status="EARNED", usable_from=None, worth_paise=worth)

    dates = [grant.available_at for grant in waiting if grant.available_at is not None]
    return CoinsReward(
        coins=coins,
        status="WAITING",
        usable_from=min(dates) if dates else None,
        worth_paise=worth,
    )


def _worth_paise(coins: int) -> int | None:
    """Coins times the active policy's coin value: the most they can take off a booking."""
    coin_value = (
        CoinBurnPolicy.objects.filter(is_active=True)
        .order_by("-effective_from")
        .values_list("coin_value_paise", flat=True)
        .first()
    )
    return None if coin_value is None else coins * coin_value


# ---------------------------------------------------------------------------
# The words for each line of the coin history
# ---------------------------------------------------------------------------
#
# `CoinTransaction.notes` is written for Operations ("Granted via rule: <internal rule name>") and
# stays theirs. Customers get `description`: what the coins were for, in their words.

#: Words that depend only on what happened to the coins.
_KIND_WORDS: dict[str, str] = {
    CoinTransaction.Kind.BURN: "Used on a booking",
    CoinTransaction.Kind.RELEASE: "Returned to your balance",
    CoinTransaction.Kind.RETURN: "Returned (booking refunded)",
    CoinTransaction.Kind.EXPIRE: "Expired",
    CoinTransaction.Kind.CANCEL: "Cancelled (booking refunded)",
    CoinTransaction.Kind.REVERSE: "Reversed by V Solve Hub",
    CoinTransaction.Kind.ADJUSTMENT: "From V Solve Hub",
}

#: A hold at checkout: still held, or given back when the payment failed or expired. A captured
#: hold is no longer a RESERVE row (it becomes BURN), so neither says "used".
_RESERVE_WORDS: dict[str, str] = {
    CoinTransaction.Status.RESERVED: "Held for a booking",
    CoinTransaction.Status.RELEASED: "Held, then returned to your balance",
}

#: Words for coins earned, by what earned them. BOOKING is named after the visit instead.
_SOURCE_WORDS: dict[str, str] = {
    CoinGrant.SourceType.REFERRAL: "Referral reward",
    CoinGrant.SourceType.SIGNUP: "Welcome coins",
    CoinGrant.SourceType.MANUAL_OPS: "From V Solve Hub",
    CoinGrant.SourceType.BOOKING: "Booking reward",
    CoinGrant.SourceType.ENGAGEMENT: "Project reward",
    CoinGrant.SourceType.RENTAL_COMPLETED: "Rental reward",
    CoinGrant.SourceType.STAY_CHECKED_OUT: "Stay reward",
}

_FALLBACK = "V Coins"


def coin_transaction_descriptions(transactions: Iterable[CoinTransaction]) -> dict[UUID, str]:
    """One description per transaction, for one page of history.

    Expects `grant` already selected. Bookings and their service lines are read in one batch for
    the whole page, never one query per row.
    """

    rows = list(transactions)
    booking_ids = {
        row.grant.source_id
        for row in rows
        if row.grant is not None
        and row.grant.source_type == CoinGrant.SourceType.BOOKING
        and row.grant.source_id is not None
    }
    booking_words = _booking_words(booking_ids)

    return {row.id: _describe(row, booking_words) for row in rows}


def _describe(row: CoinTransaction, booking_words: dict[UUID, str]) -> str:
    if row.kind == CoinTransaction.Kind.ADJUSTMENT and row.amount < 0:
        return "Removed by V Solve Hub"
    if row.kind == CoinTransaction.Kind.RESERVE:
        return _RESERVE_WORDS.get(row.status, _RESERVE_WORDS[CoinTransaction.Status.RESERVED])
    if row.kind in _KIND_WORDS:
        return _KIND_WORDS[row.kind]
    earned = _earned_words(row, booking_words)
    # The same grant first shows as earned, then again when it unlocks: say which is which, so
    # one reward never reads as two.
    return f"Ready to use · {earned}" if row.kind == CoinTransaction.Kind.UNLOCK else earned


def _earned_words(row: CoinTransaction, booking_words: dict[UUID, str]) -> str:
    grant = row.grant
    if grant is None:
        return _FALLBACK
    if grant.source_type == CoinGrant.SourceType.BOOKING and grant.source_id in booking_words:
        return booking_words[grant.source_id]
    return _SOURCE_WORDS.get(grant.source_type, _FALLBACK)


def _booking_words(booking_ids: set[UUID]) -> dict[UUID, str]:
    """The visit's first service and its day, such as "Fan installation, 4 Aug"."""

    if not booking_ids:
        return {}
    from apps.commerce.models import Booking  # noqa: PLC0415 - commerce imports loyalty

    service_lines = Prefetch(
        "fulfilment_unit__lines",
        queryset=FulfilmentUnitLine.objects.filter(kind="SERVICE").order_by("position"),
    )
    bookings = (
        Booking.objects.filter(id__in=booking_ids)
        .select_related("fulfilment_unit")
        .prefetch_related(service_lines)
        .only("id", "scheduled_start", "fulfilment_unit")
    )

    words: dict[UUID, str] = {}
    for booking in bookings:
        unit = booking.fulfilment_unit
        lines = list(unit.lines.all()) if unit is not None else []
        service = lines[0].label if lines and lines[0].label else "Your visit"
        day = timezone.localtime(booking.scheduled_start)
        words[booking.id] = f"{service}, {day.day} {day:%b}"
    return words

"""What a Customer earns for one visit, as the visit page shows it.

Read-only: it never creates, moves or releases coins (that is `coins.py`).
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from uuid import UUID

from apps.loyalty.models import CoinGrant

CoinsRewardStatus = Literal["WAITING", "READY", "CANCELLED"]

_WAITING = frozenset({CoinGrant.Status.PENDING, CoinGrant.Status.PROMISED})
_CANCELLED = frozenset({CoinGrant.Status.CANCELLED, CoinGrant.Status.REVERSED})


@dataclass(frozen=True, slots=True)
class CoinsReward:
    coins: int
    status: CoinsRewardStatus
    #: When waiting coins can be used; null when ready, cancelled, or no date is known yet.
    usable_from: datetime | None


def coins_reward_for_booking(*, customer_id: UUID, booking_id: UUID) -> CoinsReward | None:
    """The coins this booking earned its Customer, or None when it earned none.

    Only that Customer's grants: a grant for the same booking id that belongs to someone else is
    never shown.

    - WAITING: some coins are still in their waiting period (PENDING) or locked (PROMISED).
    - READY: the coins were earned (UNLOCKED, or since spent or expired).
    - CANCELLED: every grant was cancelled or reversed, such as after a refund. `coins` is then the
      total that was cancelled, so the page can say what was lost.
    """

    grants = list(
        CoinGrant.objects.filter(
            customer_id=customer_id,
            source_type=CoinGrant.SourceType.BOOKING,
            source_id=booking_id,
        ).only("coins_amount", "status", "available_at")
    )
    if not grants:
        return None

    live = [grant for grant in grants if grant.status not in _CANCELLED]
    if not live:
        return CoinsReward(
            coins=sum(grant.coins_amount for grant in grants), status="CANCELLED", usable_from=None
        )

    waiting = [grant for grant in live if grant.status in _WAITING]
    coins = sum(grant.coins_amount for grant in live)
    if not waiting:
        return CoinsReward(coins=coins, status="READY", usable_from=None)

    dates = [grant.available_at for grant in waiting if grant.available_at is not None]
    return CoinsReward(coins=coins, status="WAITING", usable_from=min(dates) if dates else None)

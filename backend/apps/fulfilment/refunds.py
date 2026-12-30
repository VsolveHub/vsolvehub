"""Shared refund computation for cancellation, reschedule and partial-work settlement.

Money never gets a second path: every refund here is the existing `commerce.Refund` /
`commerce.RefundAllocation` / `commerce.PaymentAllocation` machinery, sized against whatever
amount the caller has already computed (a fee-ladder deduction, or an unperformed-work amount)
and split across a Fulfilment Unit's live allocations the same way regardless of which command
triggered it.

One Fulfilment Unit can hold allocations on more than one `PaymentAttempt` — the checkout
capture pays for the original scope, and an authorized `ScopeAmendment`'s revision payment adds
its own. A `Refund` names exactly one attempt, because that attempt is the provider payment the
money is physically returned through, so refunds are raised **per attempt**: never one Refund
allocated across two payments, which would either ask a provider to return more than its payment
was worth or mark money returned that never moved.
"""

from dataclasses import dataclass
from uuid import UUID

from apps.carts.models import FulfilmentUnit
from apps.commerce.models import Booking, PaymentAttempt, Refund
from apps.commerce.services.loyalty_funding import split_refund_amounts
from apps.commerce.services.refund_requests import (
    RefundableParts,
    RefundRequest,
    group_by_payment,
    refundable_allocations,
    request_refund,
)


def refundable_unit_allocations(
    *, unit: FulfilmentUnit, for_update: bool = True
) -> RefundableParts:
    """Every payment line of this visit that can still go back, the oldest payment first.

    A refund smaller than the visit's total so comes out of the original capture before it
    touches a later payment for extra work. The preview a Customer reads and the refund that
    follows use this one answer; only the refund takes the locks (`for_update`).
    """
    return refundable_allocations(unit_ids=[unit.id], for_update=for_update)


def _amount_per_attempt(
    parts: RefundableParts, amount_paise: int
) -> list[tuple[PaymentAttempt, RefundableParts, int]]:
    """How much of a refund comes out of each payment, oldest first."""

    remaining = min(amount_paise, sum(available for _allocation, available in parts))
    result: list[tuple[PaymentAttempt, RefundableParts, int]] = []
    for attempt, attempt_parts in group_by_payment(parts):
        take = min(remaining, sum(available for _allocation, available in attempt_parts))
        if take <= 0:
            break
        result.append((attempt, attempt_parts, take))
        remaining -= take
    return result


@dataclass(frozen=True, slots=True)
class RefundPreview:
    """Where a refund would go, worked out by the same split the refund itself uses."""

    online_paise: int = 0
    wallet_paise: int = 0
    #: V Coins given back. Ones that expire before the refund is processed are not.
    coins: int = 0
    #: The part a coupon paid. Never paid out.
    coupon_share_paise: int = 0

    @property
    def cash_paise(self) -> int:
        return self.online_paise + self.wallet_paise


def preview_refund(parts: RefundableParts, amount_paise: int) -> RefundPreview:
    online = wallet = coins = coupon = 0
    for attempt, _parts, take in _amount_per_attempt(parts, amount_paise):
        split = split_refund_amounts(attempt=attempt, refund_paise=take)
        online += split.gateway_paise
        wallet += split.wallet_paise
        coupon += split.coupon_paise
        if attempt.coin_discount_paise:
            coins += split.coin_paise * attempt.coins_burned // attempt.coin_discount_paise
    return RefundPreview(
        online_paise=online, wallet_paise=wallet, coins=coins, coupon_share_paise=coupon
    )


def cash_back_paise(parts: RefundableParts, amount_paise: int) -> int:
    """The money a refund of `amount_paise` would return, without its coupon and coin shares."""

    return preview_refund(parts, amount_paise).cash_paise


def create_partial_refunds(
    *,
    booking: Booking,
    unit: FulfilmentUnit,
    refund_amount_paise: int,
    reason_code: str,
    requested_by_id: UUID,
    idempotency_key: str,
) -> list[Refund]:
    """Cap the request at what remains refundable and return it, one `Refund` per attempt.

    Returns an empty list rather than a zero-amount `Refund` row.

    **A replay returns `[]`, not the refunds the first call raised.** Refunds already on their way
    are subtracted from what is refundable, so once the first call's rows exist nothing is left.
    A caller must not read `[]` as "nothing was ever refunded": the `BookingStatusHistory` context
    holds the real ids. A refund the provider refused frees its money again, and the next call
    replaces it.

    The same idempotency key is safe across payments: it is scoped to one of them.
    """

    parts = refundable_unit_allocations(unit=unit)
    if not parts or refund_amount_paise <= 0:
        return []
    return [
        request_refund(
            attempt_id=attempt.id,
            request=RefundRequest(
                amount_paise=take,
                reason_code=reason_code,
                idempotency_key=idempotency_key,
                requested_by_id=requested_by_id,
                order=booking.order,
                parts=attempt_parts,
            ),
        )
        for attempt, attempt_parts, take in _amount_per_attempt(parts, refund_amount_paise)
    ]

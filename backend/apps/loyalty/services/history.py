"""Customer-facing words for each line of the V Coins history.

`CoinTransaction.notes` is written for Operations ("Granted via rule: <internal rule name>") and
stays theirs. Customers get `description`: what the coins were for, in their words.
"""

from collections.abc import Iterable
from uuid import UUID

from django.db.models import Prefetch
from django.utils import timezone

from apps.carts.models import FulfilmentUnitLine
from apps.loyalty.models import CoinGrant, CoinTransaction

#: Words that depend only on what happened to the coins.
_KIND_WORDS: dict[str, str] = {
    CoinTransaction.Kind.RESERVE: "Used on a booking",
    CoinTransaction.Kind.BURN: "Used on a booking",
    CoinTransaction.Kind.RELEASE: "Returned to your balance",
    CoinTransaction.Kind.EXPIRE: "Expired",
    CoinTransaction.Kind.CANCEL: "Cancelled (booking refunded)",
    CoinTransaction.Kind.REVERSE: "Reversed by V Solve Hub",
    CoinTransaction.Kind.ADJUSTMENT: "From V Solve Hub",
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
    if row.kind in _KIND_WORDS:
        return _KIND_WORDS[row.kind]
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

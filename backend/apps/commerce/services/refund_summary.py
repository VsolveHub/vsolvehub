"""What a Customer is told about the refund of a scheduled home booking.

One place turns `Refund`, `RefundAllocation` and `PaymentAllocation` rows into an answer per visit,
so the booking page, the visit page, the receipt and the "refund processed" notice cannot
disagree. It only reads. It never works out what a refund should have been: every amount comes
from money that was actually allocated or refunded, and where the records do not say, neither do
we.

A visit can have several refunds: one per payment (the booking, then extra work approved during
the visit), a replacement for one that failed, or a later goodwill refund.
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from uuid import UUID

from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.carts.models import BookingGroup, FulfilmentUnit
from apps.commerce.models import (
    Booking,
    Order,
    PaymentAllocation,
    PaymentAttempt,
    Refund,
    RefundAllocation,
)

from .base import PAYMENT_FINAL_STATES
from .refunds import REFUND_IN_FLIGHT_STATES, WALLET_REFUND_PREFIX

#: The payments of a home-service booking: the booking itself, and extra work during the visit.
HOME_BOOKING_PURPOSES = (
    PaymentAttempt.Purpose.BOOKING_GROUP,
    PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION,
)

#: What we promise the Customer. A refund still on its way after this is shown as delayed.
REFUND_WORKING_DAYS = 7

_PARTIAL_COMPLETION = "partial_completion"
_SATURDAY = 5


class RefundState(models.TextChoices):
    NONE = "NONE", "Nothing to refund"
    IN_PROGRESS = "IN_PROGRESS", "Refund in progress"
    PROCESSED = "PROCESSED", "Refund processed"
    DELAYED = "DELAYED", "Refund delayed"
    NO_REFUND = "NO_REFUND", "No refund"
    UNAVAILABLE = "UNAVAILABLE", "Refund details not on record"


class KeptReason(models.TextChoices):
    CANCELLATION_FEE = "CANCELLATION_FEE", "Cancellation fee"
    WORK_DONE = "WORK_DONE", "Work that was done"


#: The state shown for a booking with several visits: the one most worth knowing about.
_PRECEDENCE = (
    RefundState.DELAYED,
    RefundState.IN_PROGRESS,
    RefundState.PROCESSED,
    RefundState.UNAVAILABLE,
    RefundState.NO_REFUND,
)


@dataclass(frozen=True, slots=True)
class RefundShare:
    """The part of one refund that belongs to one visit (`unit_id` None: to no visit)."""

    refund: Refund
    unit_id: UUID | None
    amount_paise: int
    original_paise: int
    wallet_paise: int
    coupon_paise: int
    coins_paise: int
    coins_returned: int

    @property
    def cash_paise(self) -> int:
        return self.original_paise + self.wallet_paise


@dataclass(frozen=True, slots=True)
class RefundReference:
    refund_id: str
    amount_paise: int
    processed_at: datetime | None


@dataclass(frozen=True, slots=True)
class RefundDetail:
    status: RefundState
    currency: str
    fulfilment_unit_id: UUID | None = None
    #: What this visit was billed, before any refund. Zero when it is not on record.
    billed_paise: int = 0
    #: Money going back: `original_paise` plus `wallet_paise`. Never includes coupon or coins.
    refund_paise: int = 0
    #: The part of `refund_paise` that has been processed.
    processed_paise: int = 0
    original_paise: int = 0
    wallet_paise: int = 0
    coins_paise: int = 0
    coins_returned: int = 0
    coupon_paise: int = 0
    #: What was really kept. None when something was kept and the records do not say why.
    kept_paise: int | None = 0
    kept_reason: KeptReason | None = None
    initiated_at: datetime | None = None
    processed_at: datetime | None = None
    references: tuple[RefundReference, ...] = ()


@dataclass(frozen=True, slots=True)
class RefundSummary:
    booking_group_id: UUID
    status: RefundState
    visits: tuple[RefundDetail, ...] = ()
    #: A refund of a payment that never became a booking, so it belongs to no visit.
    unassigned: RefundDetail | None = None


@dataclass(slots=True)
class _GroupRefunds:
    shares: dict[UUID | None, list[RefundShare]] = field(default_factory=dict)
    billed: dict[UUID, int] = field(default_factory=dict)


def _parts(refund: Refund) -> list[int]:
    """Original payment, wallet, coupon and coin shares. Old refunds have no stored split."""
    gateway = refund.gateway_refund_paise
    if gateway is None:
        gateway = refund.amount_paise - refund.wallet_credit_paise
    return [
        gateway,
        refund.wallet_credit_paise,
        refund.coupon_share_paise,
        refund.coin_share_paise,
    ]


def _share_out(refund: Refund, amounts: Sequence[tuple[UUID | None, int]]) -> list[RefundShare]:
    """Split a refund across the visits it covers, in proportion and exact to the paisa."""
    left = _parts(refund)
    coins_left = refund.coins_returned
    amount_left = sum(amount for _unit_id, amount in amounts)
    shares: list[RefundShare] = []
    for unit_id, amount in amounts:
        target = sum(left) * amount // amount_left
        mine = [part * amount // amount_left for part in left]
        for index, part in enumerate(left):
            # Rounding down leaves a few paise; they come out of the parts that still have some.
            extra = min(target - sum(mine), part - mine[index])
            mine[index] += extra
        coins = coins_left * amount // amount_left
        left = [part - taken for part, taken in zip(left, mine, strict=True)]
        coins_left -= coins
        amount_left -= amount
        original, wallet, coupon, coins_value = mine
        shares.append(
            RefundShare(refund, unit_id, amount, original, wallet, coupon, coins_value, coins)
        )
    return shares


def _load(group: BookingGroup) -> _GroupRefunds:
    """Every payment and refund of the booking, in three queries however many visits it has."""
    found = _GroupRefunds()
    for unit_id, amount in PaymentAllocation.objects.filter(
        fulfilment_unit__booking_group=group,
        payment_attempt__status__in=PAYMENT_FINAL_STATES,
    ).values_list("fulfilment_unit_id", "amount_paise"):
        found.billed[unit_id] = found.billed.get(unit_id, 0) + amount

    refunds: dict[UUID, Refund] = {}
    amounts: dict[UUID, dict[UUID | None, int]] = defaultdict(dict)
    rows = (
        RefundAllocation.objects.filter(payment_allocation__fulfilment_unit__booking_group=group)
        .select_related("refund", "payment_allocation")
        .order_by("payment_allocation__fulfilment_unit_id", "id")
    )
    for row in rows:
        refunds[row.refund_id] = row.refund
        unit_id = row.payment_allocation.fulfilment_unit_id
        per_unit = amounts[row.refund_id]
        per_unit[unit_id] = per_unit.get(unit_id, 0) + row.amount_paise
    unallocated = Refund.objects.filter(
        Q(payment_attempt__booking_group=group) | Q(order__booking_group=group),
        payment_attempt__purpose__in=HOME_BOOKING_PURPOSES,
        allocations__isnull=True,
    )
    for refund in unallocated:
        refunds[refund.id] = refund
        amounts[refund.id] = {None: refund.amount_paise}

    for refund in sorted(refunds.values(), key=_age):
        for share in _share_out(refund, list(amounts[refund.id].items())):
            found.shares.setdefault(share.unit_id, []).append(share)
    return found


def _age(refund: Refund) -> tuple[datetime, str]:
    return refund.created_at, str(refund.id)


def _counted(shares: Iterable[RefundShare]) -> list[RefundShare]:
    """The refunds that say where the money is now: a failed one that was replaced says nothing."""
    counted: list[RefundShare] = []
    failed: dict[UUID | None, RefundShare] = {}
    for share in sorted(shares, key=lambda item: _age(item.refund)):
        attempt_id = share.refund.payment_attempt_id
        if share.refund.status == Refund.Status.FAILED:
            # A retry that failed too stands for the same money.
            failed[attempt_id] = share
            continue
        previous = failed.get(attempt_id)
        if previous is not None and share.amount_paise >= previous.amount_paise:
            del failed[attempt_id]
        counted.append(share)
    return sorted([*counted, *failed.values()], key=lambda item: _age(item.refund))


def _due_by(started: datetime) -> date:
    """The last day of the promised time, counting Monday to Friday."""
    day = timezone.localdate(started)
    left = REFUND_WORKING_DAYS
    while left:
        day += timedelta(days=1)
        if day.weekday() < _SATURDAY:
            left -= 1
    return day


def _is_late(refund: Refund, today: date) -> bool:
    if refund.status in (Refund.Status.FAILED, Refund.Status.UNDER_REVIEW):
        return True
    return refund.status in REFUND_IN_FLIGHT_STATES and today > _due_by(refund.created_at)


def _state(counted: Sequence[RefundShare], today: date) -> RefundState:
    """Only an unfinished refund can be late. A processed one stays processed."""
    if any(_is_late(share.refund, today) for share in counted):
        return RefundState.DELAYED
    if any(share.refund.status in REFUND_IN_FLIGHT_STATES for share in counted):
        return RefundState.IN_PROGRESS
    return RefundState.PROCESSED


def customer_refund_reference(refund_id: UUID) -> str:
    """What a Customer reads out to support. Its end is the end of the ID Operations sees."""
    return f"VSH-RF-{refund_id.hex[-8:].upper()}"


def _reference(share: RefundShare) -> RefundReference | None:
    """Our reference, once the provider has confirmed it sent the money back."""
    refund = share.refund
    if (
        refund.status != Refund.Status.SUCCEEDED
        or share.original_paise <= 0
        or not refund.provider_refund_id
        or refund.provider_refund_id.startswith(WALLET_REFUND_PREFIX)
    ):
        return None
    return RefundReference(
        refund_id=customer_refund_reference(refund.id),
        amount_paise=share.original_paise,
        processed_at=refund.completed_at,
    )


def _refund_detail(
    *,
    counted: Sequence[RefundShare],
    currency: str,
    today: date,
    unit_id: UUID | None = None,
    billed_paise: int = 0,
    kept: tuple[int | None, KeptReason | None] = (0, None),
) -> RefundDetail:
    state = _state(counted, today)
    processed = [share for share in counted if share.refund.status == Refund.Status.SUCCEEDED]
    finished = [share.refund.completed_at for share in processed if share.refund.completed_at]
    references = [_reference(share) for share in counted]
    return RefundDetail(
        status=state,
        currency=currency,
        fulfilment_unit_id=unit_id,
        billed_paise=billed_paise,
        refund_paise=sum(share.cash_paise for share in counted),
        processed_paise=sum(share.cash_paise for share in processed),
        original_paise=sum(share.original_paise for share in counted),
        wallet_paise=sum(share.wallet_paise for share in counted),
        coins_paise=sum(share.coins_paise for share in counted),
        coins_returned=sum(share.coins_returned for share in counted),
        coupon_paise=sum(share.coupon_paise for share in counted),
        kept_paise=kept[0],
        kept_reason=kept[1],
        initiated_at=min(share.refund.created_at for share in counted),
        processed_at=(max(finished) if state == RefundState.PROCESSED and finished else None),
        references=tuple(item for item in references if item is not None),
    )


def _cancellation_context(booking: Booking) -> dict[str, object] | None:
    """What the cancel command recorded about this visit, or None if it was not cancelled."""
    if booking.status != Booking.Status.CANCELLED:
        return None
    rows = [
        row for row in booking.status_history.all() if row.to_status == Booking.Status.CANCELLED
    ]
    return dict(rows[-1].context or {}) if rows else {}


def _policy_fee_paise(context: dict[str, object] | None) -> int:
    fee = (context or {}).get("fee_paise")
    return fee if isinstance(fee, int) else 0


def _kept(
    *, kept_paise: int, context: dict[str, object] | None, counted: Sequence[RefundShare]
) -> tuple[int | None, KeptReason | None]:
    """What was really kept, and why. More than the fee on record is not called a fee."""
    if kept_paise <= 0:
        return 0, None
    if context is None and any(
        share.refund.reason_code == _PARTIAL_COMPLETION for share in counted
    ):
        return kept_paise, KeptReason.WORK_DONE
    if kept_paise <= _policy_fee_paise(context):
        return kept_paise, KeptReason.CANCELLATION_FEE
    return None, None


def _visit_detail(
    *, unit: FulfilmentUnit, booking: Booking | None, loaded: _GroupRefunds, today: date
) -> RefundDetail:
    counted = _counted(loaded.shares.get(unit.id, ()))
    billed = loaded.billed.get(unit.id, 0)
    context = _cancellation_context(booking) if booking is not None else None
    kept = _kept(
        kept_paise=billed - sum(share.amount_paise for share in counted),
        context=context,
        counted=counted,
    )
    if counted:
        return _refund_detail(
            counted=counted,
            currency=unit.currency,
            today=today,
            unit_id=unit.id,
            billed_paise=billed,
            kept=kept,
        )
    state = RefundState.NONE
    if context is not None:
        # No refund rows is not the same as "no refund". Only the cancel command saying that it
        # raised none, and a fee that covers the bill, proves there was nothing to give back.
        settled = context.get("refund_ids") == [] and kept[1] == KeptReason.CANCELLATION_FEE
        unrecorded = billed > 0 or (not loaded.billed and None not in loaded.shares)
        if settled:
            state = RefundState.NO_REFUND
        elif unrecorded:
            state = RefundState.UNAVAILABLE
    return RefundDetail(
        status=state,
        currency=unit.currency,
        fulfilment_unit_id=unit.id,
        billed_paise=billed,
        kept_paise=kept[0] if state == RefundState.NO_REFUND else 0,
        kept_reason=kept[1] if state == RefundState.NO_REFUND else None,
    )


def refund_summary(*, group: BookingGroup, now: datetime | None = None) -> RefundSummary:
    """The refund of each visit of a scheduled booking. Instant bookings report nothing."""
    if group.booking_mode != BookingGroup.BookingMode.SCHEDULED:
        return RefundSummary(booking_group_id=group.id, status=RefundState.NONE)
    today = timezone.localdate(now or timezone.now())
    loaded = _load(group)
    units = list(group.units.order_by("position", "id"))
    bookings = {
        booking.fulfilment_unit_id: booking
        for booking in Booking.objects.filter(
            fulfilment_unit__booking_group=group
        ).prefetch_related("status_history")
    }
    visits = tuple(
        _visit_detail(unit=unit, booking=bookings.get(unit.id), loaded=loaded, today=today)
        for unit in units
    )
    loose = _counted(loaded.shares.get(None, ()))
    unassigned = (
        _refund_detail(counted=loose, currency=loose[0].refund.currency, today=today)
        if loose
        else None
    )
    states = {visit.status for visit in visits}
    if unassigned is not None:
        states.add(unassigned.status)
    return RefundSummary(
        booking_group_id=group.id,
        status=next((state for state in _PRECEDENCE if state in states), RefundState.NONE),
        visits=visits,
        unassigned=unassigned,
    )


# --- the "refund processed" notice ----------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class RefundOutcome:
    """Every refund that together answers one event, such as one cancelled visit."""

    #: The first refund of the outcome. It never changes, so it names the outcome.
    anchor_id: UUID
    unit_ids: tuple[UUID, ...]
    is_processed: bool
    original_paise: int
    wallet_paise: int
    coins_returned: int


def scheduled_group_of(refund: Refund) -> BookingGroup | None:
    """The scheduled home booking a refund belongs to, or None for every other product."""
    attempt = refund.payment_attempt
    if attempt is None or attempt.purpose not in HOME_BOOKING_PURPOSES:
        return None
    group = attempt.booking_group
    if group is None and refund.order_id is not None:
        order = Order.objects.select_related("booking_group").get(id=refund.order_id)
        group = order.booking_group
    if group is None or group.booking_mode != BookingGroup.BookingMode.SCHEDULED:
        return None
    return group


def _is_settled(shares: Sequence[RefundShare], at: datetime) -> bool:
    """Whether everything these refunds owed had been paid by then."""
    return all(
        share.refund.status == Refund.Status.SUCCEEDED
        and share.refund.completed_at is not None
        and share.refund.completed_at <= at
        for share in _counted(shares)
    )


def _outcome_of(shares: Sequence[RefundShare], refund_id: UUID) -> list[RefundShare]:
    """The run of one visit's refunds that `refund_id` is part of.

    Refunds raised together, and a replacement for a failed one, are the same outcome. A refund
    raised after everything before it was paid starts a new one.
    """
    run: list[RefundShare] = []
    for share in shares:
        if run and _is_settled(run, share.refund.created_at):
            if any(item.refund.id == refund_id for item in run):
                return run
            run = []
        run.append(share)
    return run if any(item.refund.id == refund_id for item in run) else []


def refund_outcome(*, group: BookingGroup, refund_id: UUID) -> RefundOutcome:
    """The whole outcome one refund is part of, over every visit and payment it touches."""
    by_unit = _load(group).shares
    runs: dict[UUID | None, dict[UUID, RefundShare]] = defaultdict(dict)
    seen: set[UUID] = set()
    waiting = [refund_id]
    while waiting:
        current = waiting.pop()
        if current in seen:
            continue
        seen.add(current)
        for unit_id, shares in by_unit.items():
            for share in _outcome_of(shares, current):
                runs[unit_id][share.refund.id] = share
                waiting.append(share.refund.id)
    if not runs:
        raise Refund.DoesNotExist("The refund does not belong to this booking.")
    counted = [share for run in runs.values() for share in _counted(run.values())]
    first = min((share.refund for run in runs.values() for share in run.values()), key=_age)
    return RefundOutcome(
        anchor_id=first.id,
        unit_ids=tuple(unit_id for unit_id in runs if unit_id is not None),
        is_processed=all(share.refund.status == Refund.Status.SUCCEEDED for share in counted),
        original_paise=sum(share.original_paise for share in counted),
        wallet_paise=sum(share.wallet_paise for share in counted),
        coins_returned=sum(share.coins_returned for share in counted),
    )

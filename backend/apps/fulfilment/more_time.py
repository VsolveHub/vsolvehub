"""Running late: the partner says when they can come, and the Customer decides whether to wait.

Owner-approved on 1 December 2026, after a smoke test where a partner late for a 9:00 visit found
the job locked at 10:30 with nothing to do but phone support. The industry practice is not to lock
a late professional out but to tell the Customer honestly and let them choose — wait, a new time
for free, or cancel with a full refund. The start code at the door stays the real check.

## The ask

From the moment "On my way" opens until the partner reaches the door, they may say how late they
will be: steps of `M1_MORE_TIME_STEP_MINUTES` up to `M1_MORE_TIME_MAX_MINUTES`, counted from the
end of the arrival window the Customer was promised (or from now, once that has passed), at most
`M1_MORE_TIME_MAX_ASKS` times per visit, and never past the point the end-of-day no-show settles
the visit (`visit_clock.no_show_due_at`).

* **Told** (`TOLD`): the new time still fits inside the visit's arrival gate. The Customer hears
  it and need not answer.
* **Asked** (`PENDING`): it does not fit. The Customer has `M1_MORE_TIME_REPLY_MINUTES` to say
  yes — in the app, on the website, or in one tap from the message's status link. A yes sets
  `Booking.arrival_extended_until`, which keeps the gate open (`gates.booking_gates`). Silence
  closes the ask (`EXPIRED`), the gate stays shut and the partner is told to call.

Either way the visit is now late (`late_declared_at`), so cancelling or moving it is free.

## What it means for the partner (no money fines)

* Said before the visit's start time: nothing — telling early is what we want.
* Said after it: a late mark (`VISIT_LATE`), the same one silent lateness gets.
* Handing the job back after the start time is a late mark too, never a missed job
  (`recovery_services.release_booking_partner`). Staying silent until the end of the day is the
  missed job (`visit_clock.settle_partner_no_show`).

## Operations

`operations_give_more_time` records a time agreed with the Customer on the phone: allowed at once,
with the operator and their note on the record.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.carts.models import FulfilmentUnit
from apps.cases.models import OperationsCase
from apps.cases.services import open_case
from apps.commerce.models import Booking
from apps.fulfilment.exceptions import BookingCommandInvalidApiError
from apps.fulfilment.gates import booking_gates
from apps.fulfilment.models import MoreTimeBlock, MoreTimeRequest
from apps.fulfilment.services import (
    BookingCommand,
    guard_booking_version,
    locked_booking_context,
    record_transition,
)
from apps.fulfilment.visit_clock import no_show_due_at
from apps.fulfilment.visit_notices import (
    notify_customer_checking_on_partner,
    notify_customer_more_time_request,
    notify_customer_running_late,
    notify_partner_more_time_allowed,
    notify_partner_more_time_expired,
    notify_partner_set_off_now,
)
from apps.identity.models import User
from apps.partners.models import PartnerStandingEvent
from apps.partners.standing import record_event

__all__ = [
    "MoreTimeBlock",
    "MoreTimeOption",
    "MoreTimeState",
    "allow_more_time",
    "ask_for_more_time",
    "close_pending_more_time",
    "expire_more_time_requests",
    "more_time_state",
    "nudge_partners_not_on_the_way",
    "operations_give_more_time",
    "operations_more_time_options",
    "record_late_mark",
]

_NOT_REACHED = (Booking.Status.CONFIRMED, Booking.Status.EN_ROUTE)

#: Same rule as the "time to leave" reminder: a visit booked within this long of its start was
#: taken by its partner moments ago, and nudging them or the Customer would only be noise.
_NUDGE_MIN_LEAD = timedelta(hours=2)


_REFUSALS: dict[str, str] = {
    MoreTimeBlock.NOT_LIVE: "Only a visit you have not reached yet can be given more time.",
    MoreTimeBlock.NOT_YET: "You can say you are running late once On my way opens.",
    MoreTimeBlock.WAITING_FOR_CUSTOMER: (
        "You have already asked. We are waiting for the customer to answer."
    ),
    MoreTimeBlock.NO_ASKS_LEFT: (
        "You have already asked for more time on this visit. Call the customer, or hand the "
        "job back."
    ),
    MoreTimeBlock.TOO_LATE_TODAY: (
        "It is too late today to ask for more time. Hand the job back so the customer can pick a "
        "new time."
    ),
}


@dataclass(frozen=True, slots=True)
class MoreTimeOption:
    minutes: int
    arrive_by: datetime
    #: Whether the Customer must agree: the new time is past what the visit's gate allows.
    needs_customer_ok: bool


@dataclass(frozen=True, slots=True)
class MoreTimeState:
    """What the partner's job screen shows about running late."""

    #: `None` when the partner can ask now.
    blocked: str | None
    options: tuple[MoreTimeOption, ...]
    asks_left: int
    #: The ask the Customer has not answered yet, if any.
    pending: MoreTimeRequest | None
    #: The most recent ask that is settled (told, allowed, expired, ...), if any.
    latest: MoreTimeRequest | None

    @property
    def can_ask(self) -> bool:
        return self.blocked is None


def _promised_arrival_end(booking: Booking, unit: FulfilmentUnit) -> datetime:
    return booking.scheduled_start + timedelta(minutes=unit.arrival_window_minutes)


def _steps() -> list[int]:
    step = max(1, settings.M1_MORE_TIME_STEP_MINUTES)
    return list(range(step, settings.M1_MORE_TIME_MAX_MINUTES + 1, step))


def _options(
    *, booking: Booking, unit: FulfilmentUnit, now: datetime
) -> tuple[MoreTimeOption, ...]:
    gates = booking_gates(booking, unit, now)
    base = max(now, _promised_arrival_end(booking, unit))
    settles_at = no_show_due_at(unit=unit)
    grace = timedelta(minutes=settings.M1_MORE_TIME_GRACE_MINUTES)
    options: list[MoreTimeOption] = []
    for minutes in _steps():
        arrive_by = base + timedelta(minutes=minutes)
        if arrive_by + grace > settles_at:
            break
        options.append(
            MoreTimeOption(
                minutes=minutes,
                arrive_by=arrive_by,
                needs_customer_ok=arrive_by + grace > gates.arrival_closes_at,
            )
        )
    return tuple(options)


def operations_more_time_options(
    *, booking: Booking, unit: FulfilmentUnit, now: datetime | None = None
) -> tuple[MoreTimeOption, ...]:
    """The later times Operations can agree for the Customer: not limited by the partner's asks."""

    if booking.status not in _NOT_REACHED or booking.arrived_at is not None:
        return ()
    return _options(booking=booking, unit=unit, now=now or timezone.now())


def more_time_state(
    *, booking: Booking, unit: FulfilmentUnit, now: datetime | None = None
) -> MoreTimeState:
    """Whether, and how, the partner can say they are running late — read, never written.

    Reads `booking.more_time_requests.all()`, so a caller serving many visits prefetches it.
    """

    now = now or timezone.now()
    requests = sorted(
        booking.more_time_requests.all(), key=lambda row: row.created_at, reverse=True
    )
    pending = next((row for row in requests if row.status == MoreTimeRequest.Status.PENDING), None)
    latest = next((row for row in requests if row.status != MoreTimeRequest.Status.PENDING), None)
    asked = sum(1 for row in requests if row.asked_by == MoreTimeRequest.AskedBy.PARTNER)
    asks_left = max(0, settings.M1_MORE_TIME_MAX_ASKS - asked)

    blocked: str | None = None
    options: tuple[MoreTimeOption, ...] = ()
    if booking.status not in _NOT_REACHED or booking.arrived_at is not None:
        blocked = MoreTimeBlock.NOT_LIVE
    elif now < booking_gates(booking, unit, now).en_route_opens_at:
        blocked = MoreTimeBlock.NOT_YET
    elif pending is not None:
        blocked = MoreTimeBlock.WAITING_FOR_CUSTOMER
    elif asks_left == 0:
        blocked = MoreTimeBlock.NO_ASKS_LEFT
    else:
        options = _options(booking=booking, unit=unit, now=now)
        if not options:
            blocked = MoreTimeBlock.TOO_LATE_TODAY
    return MoreTimeState(
        blocked=blocked, options=options, asks_left=asks_left, pending=pending, latest=latest
    )


def record_late_mark(*, booking: Booking, reason: str) -> None:
    """The partner's one late mark for this visit (`VISIT_LATE`); a second call changes nothing."""

    record_event(
        partner=booking.partner,
        kind=PartnerStandingEvent.Kind.VISIT_LATE,
        source_kind="booking",
        source_id=booking.id,
        reason=reason,
    )


def close_pending_more_time(*, booking: Booking, status: str, now: datetime | None = None) -> int:
    """Close an unanswered ask the visit has moved past: moved, cancelled or handed back."""

    return MoreTimeRequest.objects.filter(
        booking=booking, status=MoreTimeRequest.Status.PENDING
    ).update(status=status, answered_at=now or timezone.now())


def _save_late(booking: Booking, *, now: datetime, extend_to: datetime | None = None) -> None:
    fields = ["version", "updated_at"]
    if booking.late_declared_at is None:
        booking.late_declared_at = now
        fields.append("late_declared_at")
    if extend_to is not None and (
        booking.arrival_extended_until is None or booking.arrival_extended_until < extend_to
    ):
        booking.arrival_extended_until = extend_to
        fields.append("arrival_extended_until")
    booking.version += 1
    booking.save(update_fields=fields)


@transaction.atomic
def ask_for_more_time(
    *,
    booking_id: UUID,
    partner_id: UUID,
    minutes: int,
    expected_version: int,
    idempotency_key: str = "",
    now: datetime | None = None,
) -> MoreTimeRequest:
    """The partner says how late they will be. Tells or asks the Customer; never cancels."""

    _group, unit, booking = locked_booking_context(booking_id)
    if booking.partner_id != partner_id:
        raise PermissionError("This visit belongs to another partner.")
    guard_booking_version(booking, expected_version)
    now = now or timezone.now()
    state = more_time_state(booking=booking, unit=unit, now=now)
    if state.blocked is not None:
        raise BookingCommandInvalidApiError(reason=_REFUSALS[state.blocked])
    option = next((choice for choice in state.options if choice.minutes == minutes), None)
    if option is None:
        raise BookingCommandInvalidApiError(reason="Pick one of the times offered.")

    told_early = now < booking.scheduled_start
    request = MoreTimeRequest.objects.create(
        booking=booking,
        asked_by=MoreTimeRequest.AskedBy.PARTNER,
        actor=booking.partner.user,
        minutes=minutes,
        arrive_by=option.arrive_by,
        status=(
            MoreTimeRequest.Status.PENDING
            if option.needs_customer_ok
            else MoreTimeRequest.Status.TOLD
        ),
        expires_at=(
            now + timedelta(minutes=settings.M1_MORE_TIME_REPLY_MINUTES)
            if option.needs_customer_ok
            else None
        ),
    )
    _save_late(booking, now=now)
    record_transition(
        booking=booking,
        actor=booking.partner.user,
        command=BookingCommand.REQUEST_MORE_TIME,
        from_status=booking.status,
        to_status=booking.status,
        reason="partner_running_late",
        idempotency_key=idempotency_key,
        context={
            "more_time_request_id": str(request.id),
            "arrive_by": option.arrive_by.isoformat(),
            "needs_customer_ok": option.needs_customer_ok,
            "told_before_start": told_early,
        },
    )
    if not told_early:
        record_late_mark(booking=booking, reason="Said they were running late after the start time")
    if option.needs_customer_ok and request.expires_at is not None:
        notify_customer_more_time_request(
            booking=booking,
            arrive_by=option.arrive_by,
            reply_by=request.expires_at,
            key=str(request.id),
        )
    else:
        notify_customer_running_late(
            booking=booking, arrive_by=option.arrive_by, key=str(request.id)
        )
    return request


@transaction.atomic
def allow_more_time(
    *,
    request_id: UUID,
    customer_id: UUID | None = None,
    tracking_code: str | None = None,
    now: datetime | None = None,
) -> MoreTimeRequest:
    """The Customer says "Yes, I will wait": the partner's way in stays open until the new time.

    From the signed-in app or website (`customer_id`), or in one tap from the status link the
    message carried (`tracking_code`). Waiting moves no money and commits the Customer to
    nothing — they can still move or cancel the visit free, and work begins only with their start
    code — which is why it is the one thing the status link can do without signing in.

    Raises `MoreTimeRequest.DoesNotExist` for an ask that is not theirs, so a guessed id learns
    nothing. A second "yes" returns the first.
    """

    booking_id = (
        MoreTimeRequest.objects.filter(id=request_id).values_list("booking_id", flat=True).first()
    )
    if booking_id is None:
        raise MoreTimeRequest.DoesNotExist
    group, _unit, booking = locked_booking_context(booking_id)
    if customer_id is not None and booking.customer_id != customer_id:
        raise MoreTimeRequest.DoesNotExist
    if tracking_code is not None and (
        not group.tracking_code or group.tracking_code != tracking_code.strip().upper()
    ):
        raise MoreTimeRequest.DoesNotExist
    if customer_id is None and tracking_code is None:
        raise MoreTimeRequest.DoesNotExist

    request = MoreTimeRequest.objects.select_for_update().get(id=request_id)
    if request.status == MoreTimeRequest.Status.ALLOWED:
        return request
    now = now or timezone.now()
    if request.status != MoreTimeRequest.Status.PENDING:
        raise BookingCommandInvalidApiError(
            reason="This question has closed. Open your booking to see where it stands."
        )
    if booking.status not in _NOT_REACHED or booking.arrived_at is not None:
        raise BookingCommandInvalidApiError(reason="This visit has already moved on.")
    if request.expires_at is not None and now >= request.expires_at:
        raise BookingCommandInvalidApiError(
            reason=(
                "The time to answer has passed. You can still wait, pick a new time for free, or "
                "cancel for a full refund."
            )
        )

    request.status = MoreTimeRequest.Status.ALLOWED
    request.answered_at = now
    request.answered_via = (
        MoreTimeRequest.AnsweredVia.APP
        if customer_id is not None
        else MoreTimeRequest.AnsweredVia.STATUS_LINK
    )
    request.save(update_fields=("status", "answered_at", "answered_via"))
    _save_late(booking, now=now, extend_to=request.arrive_by)
    record_transition(
        booking=booking,
        actor=booking.customer if customer_id is not None else None,
        command=BookingCommand.ALLOW_MORE_TIME,
        from_status=booking.status,
        to_status=booking.status,
        reason="customer_will_wait",
        context={
            "more_time_request_id": str(request.id),
            "arrive_by": request.arrive_by.isoformat(),
            "answered_via": request.answered_via,
        },
    )
    notify_partner_more_time_allowed(
        booking=booking, arrive_by=request.arrive_by, key=str(request.id)
    )
    return request


@transaction.atomic
def operations_give_more_time(
    *,
    booking_id: UUID,
    operator: User,
    minutes: int,
    reason: str,
    expected_version: int,
    idempotency_key: str = "",
    now: datetime | None = None,
) -> MoreTimeRequest:
    """Operations records a later time the Customer agreed to on the phone.

    Not limited by the partner's asks or by an unanswered one, which it replaces: the call is the
    answer. The note is required, because it is the only record of what the Customer said.
    """

    if not reason.strip():
        raise BookingCommandInvalidApiError(
            reason="Say how the customer agreed — for example, 'Customer agreed on a call'."
        )
    _group, unit, booking = locked_booking_context(booking_id)
    guard_booking_version(booking, expected_version)
    now = now or timezone.now()
    if booking.status not in _NOT_REACHED or booking.arrived_at is not None:
        raise BookingCommandInvalidApiError(reason=_REFUSALS[MoreTimeBlock.NOT_LIVE])
    option = next(
        (
            choice
            for choice in _options(booking=booking, unit=unit, now=now)
            if choice.minutes == minutes
        ),
        None,
    )
    if option is None:
        raise BookingCommandInvalidApiError(
            reason="That time is not available for this visit. Pick a shorter one."
        )

    close_pending_more_time(booking=booking, status=MoreTimeRequest.Status.WITHDRAWN, now=now)
    request = MoreTimeRequest.objects.create(
        booking=booking,
        asked_by=MoreTimeRequest.AskedBy.OPERATIONS,
        actor=operator,
        minutes=minutes,
        arrive_by=option.arrive_by,
        reason=reason.strip()[:240],
        status=MoreTimeRequest.Status.ALLOWED,
        answered_at=now,
        answered_via=MoreTimeRequest.AnsweredVia.OPERATIONS,
    )
    _save_late(booking, now=now, extend_to=option.arrive_by)
    record_transition(
        booking=booking,
        actor=operator,
        command=BookingCommand.ALLOW_MORE_TIME,
        from_status=booking.status,
        to_status=booking.status,
        reason=reason.strip()[:240],
        idempotency_key=idempotency_key,
        context={
            "more_time_request_id": str(request.id),
            "arrive_by": option.arrive_by.isoformat(),
            "answered_via": MoreTimeRequest.AnsweredVia.OPERATIONS,
        },
    )
    if now >= booking.scheduled_start:
        record_late_mark(booking=booking, reason="Late; Operations agreed a new time")
    notify_partner_more_time_allowed(
        booking=booking, arrive_by=option.arrive_by, key=str(request.id)
    )
    notify_customer_running_late(booking=booking, arrive_by=option.arrive_by, key=str(request.id))
    return request


def expire_more_time_requests(*, now: datetime | None = None) -> int:
    """Close unanswered asks: quietly when the visit moved on, with a word to the partner on time.

    Returns how many asks ran out of time.
    """

    now = now or timezone.now()
    MoreTimeRequest.objects.filter(status=MoreTimeRequest.Status.PENDING).exclude(
        booking__status__in=_NOT_REACHED
    ).update(status=MoreTimeRequest.Status.WITHDRAWN, answered_at=now)
    due = MoreTimeRequest.objects.filter(
        status=MoreTimeRequest.Status.PENDING, expires_at__lte=now
    ).select_related("booking__partner", "booking__fulfilment_unit")
    expired = 0
    for request in due.iterator(chunk_size=100):
        closed = MoreTimeRequest.objects.filter(
            id=request.id, status=MoreTimeRequest.Status.PENDING
        ).update(status=MoreTimeRequest.Status.EXPIRED, answered_at=now)
        if closed:
            notify_partner_more_time_expired(booking=request.booking, key=str(request.id))
            expired += 1
    return expired


def nudge_partners_not_on_the_way(*, now: datetime | None = None) -> int:
    """Prevention, for visits booked well ahead whose partner has not set off.

    `M1_SET_OFF_REMINDER_MINUTES` before the start: a firm reminder to the partner. At the start:
    Operations is asked to call them, and the Customer hears that we are checking. A partner who
    already said they are running late is left alone — they told us. Returns how many visits were
    nudged.
    """

    now = now or timezone.now()
    reminder = timedelta(minutes=settings.M1_SET_OFF_REMINDER_MINUTES)
    candidates = (
        Booking.objects.filter(
            status=Booking.Status.CONFIRMED,
            fulfilment_unit__isnull=False,
            scheduled_start__gt=now - timedelta(hours=1),
            scheduled_start__lte=now + reminder,
        )
        .exclude(more_time_requests__isnull=False)
        .select_related("partner", "fulfilment_unit")
    )
    nudged = 0
    for booking in candidates.iterator(chunk_size=100):
        if booking.scheduled_start - booking.created_at < _NUDGE_MIN_LEAD:
            continue
        if booking.scheduled_start > now:
            notify_partner_set_off_now(booking=booking)
        else:
            open_case(
                kind=OperationsCase.Kind.LATE_NO_SHOW,
                summary="The visit is starting and the professional has not set off. Call them.",
                detail=(
                    "If they cannot make it, ask them to say how late they will be, or to hand "
                    "the job back so the customer can pick a new time."
                ),
                booking_id=booking.id,
                idempotency_key=f"not-on-the-way:{booking.id}:{booking.scheduled_start:%Y%m%d%H%M}",
            )
            notify_customer_checking_on_partner(booking=booking)
        nudged += 1
    return nudged

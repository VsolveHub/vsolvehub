"""A booking's public status link: `https://www.vsolvehub.com/t?c=<code>` (and `/t/<code>`).

The query form is what the messages send: Airtel's DLT whitelists a dynamic link by a fixed part
ending in "?" (`notifications.channel_plan.STATUS_CTA`). The path form opens the same page.

Every customer booking message on WhatsApp and SMS carries this link
(`notifications.channel_plan.STATUS_LINK`), so a Customer can see where their booking stands from
the message itself, signed in or not, on any phone — the way a courier or ride-tracking link works.

## What the page may show

Anyone holding the link sees the page, and links get forwarded. So it shows what the messages
already said and nothing more: each visit's service, its day and arrival window, where it stands,
and the professional's first name. Never the address, a phone number, the start code or what was
paid. Doing anything to the booking — paying, cancelling, rescheduling, confirming the work — needs
the Customer signed in, on the booking page the status page links to.

**One exception: "Yes, I will wait."** When a late professional asks for more time
(`fulfilment.more_time`), the Customer has minutes to answer, often from the message on a phone
that is not signed in. Waiting moves no money and commits them to nothing — they can still move or
cancel the visit free, and work begins only with their start code — so the page can take that one
answer, for that one open question, by its id.

## The code

`BookingGroup.tracking_code`: ten characters from a 32-letter alphabet without 0/O or 1/I (so a
code read out over the phone cannot be misheard), about 50 bits — far beyond guessing at the
endpoint's rate limit. It is made the first time a message needs it (`booking_tracking_code`) and
then kept, so every message about one booking carries the same link.

## When it stops working

`TRACKING_LINK_DAYS` after the booking ended — every visit finished or cancelled — the code answers
exactly as a code that never existed does. An old link is not a standing window onto somebody's
history.
"""

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final
from uuid import UUID

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.carts.models import BookingGroup, FulfilmentUnit
from apps.commerce.models import Booking

__all__ = [
    "TRACKING_CODE_ALPHABET",
    "TRACKING_CODE_LENGTH",
    "TRACKING_LINK_DAYS",
    "TrackedBooking",
    "TrackedQuestion",
    "TrackedVisit",
    "VisitStage",
    "booking_tracking_code",
    "tracked_booking",
]

TRACKING_CODE_ALPHABET: Final[str] = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
TRACKING_CODE_LENGTH: Final[int] = 10
#: How long after a booking ends its link keeps working.
TRACKING_LINK_DAYS: Final[int] = 7
_ATTEMPTS: Final[int] = 5


class VisitStage:
    """Where one visit stands, in the words the status page uses. The client words each one."""

    AWAITING_PAYMENT: Final[str] = "AWAITING_PAYMENT"
    FINDING_PROFESSIONAL: Final[str] = "FINDING_PROFESSIONAL"
    BOOKED: Final[str] = "BOOKED"
    LATE: Final[str] = "LATE"
    ON_THE_WAY: Final[str] = "ON_THE_WAY"
    ARRIVED: Final[str] = "ARRIVED"
    IN_PROGRESS: Final[str] = "IN_PROGRESS"
    WORK_DONE: Final[str] = "WORK_DONE"
    COMPLETED: Final[str] = "COMPLETED"
    UNDER_REVIEW: Final[str] = "UNDER_REVIEW"
    CANCELLED: Final[str] = "CANCELLED"
    #: The professional handed the visit back too late for a search: the Customer picks a new
    #: time or a refund, signed in.
    NEEDS_YOUR_CHOICE: Final[str] = "NEEDS_YOUR_CHOICE"

    ALL: Final[tuple[str, ...]] = (
        AWAITING_PAYMENT,
        FINDING_PROFESSIONAL,
        BOOKED,
        LATE,
        ON_THE_WAY,
        ARRIVED,
        IN_PROGRESS,
        WORK_DONE,
        COMPLETED,
        UNDER_REVIEW,
        CANCELLED,
        NEEDS_YOUR_CHOICE,
    )
    #: A visit in one of these is over; a booking whose visits are all over has ended.
    ENDED: Final[frozenset[str]] = frozenset({COMPLETED, CANCELLED})


_BOOKING_STAGES: Final[dict[str, str]] = {
    Booking.Status.CONFIRMED: VisitStage.BOOKED,
    Booking.Status.EN_ROUTE: VisitStage.ON_THE_WAY,
    Booking.Status.ARRIVED: VisitStage.ARRIVED,
    Booking.Status.IN_PROGRESS: VisitStage.IN_PROGRESS,
    Booking.Status.COMPLETION_SUBMITTED: VisitStage.WORK_DONE,
    Booking.Status.COMPLETED: VisitStage.COMPLETED,
    Booking.Status.PARTIALLY_COMPLETED: VisitStage.COMPLETED,
    Booking.Status.DISPUTED: VisitStage.UNDER_REVIEW,
    Booking.Status.RECOVERY_REQUIRED: VisitStage.FINDING_PROFESSIONAL,
    Booking.Status.ABORTED: VisitStage.CANCELLED,
    Booking.Status.CANCELLED: VisitStage.CANCELLED,
}

_UNIT_STAGES: Final[dict[str, str]] = {
    FulfilmentUnit.Status.PLANNED: VisitStage.FINDING_PROFESSIONAL,
    FulfilmentUnit.Status.MATCHING: VisitStage.FINDING_PROFESSIONAL,
    FulfilmentUnit.Status.HELD: VisitStage.AWAITING_PAYMENT,
    FulfilmentUnit.Status.PAYMENT_PENDING: VisitStage.AWAITING_PAYMENT,
    FulfilmentUnit.Status.BOOKED: VisitStage.BOOKED,
    FulfilmentUnit.Status.RECOVERY_REQUIRED: VisitStage.FINDING_PROFESSIONAL,
    FulfilmentUnit.Status.CANCELLED: VisitStage.CANCELLED,
    FulfilmentUnit.Status.FAILED: VisitStage.CANCELLED,
    FulfilmentUnit.Status.COMPLETED: VisitStage.COMPLETED,
    FulfilmentUnit.Status.PARTIALLY_COMPLETED: VisitStage.COMPLETED,
    FulfilmentUnit.Status.DISPUTED: VisitStage.UNDER_REVIEW,
}


@dataclass(frozen=True, slots=True)
class TrackedQuestion:
    """A late professional's "can you wait until …?", open for the Customer to answer."""

    request_id: UUID
    arrive_by: datetime
    answer_by: datetime | None


@dataclass(frozen=True, slots=True)
class TrackedVisit:
    """One visit as the public status page shows it."""

    service: str
    starts_at: datetime
    arrival_window_minutes: int
    stage: str
    #: The professional's first name, once one is booked; never more of them than that.
    professional_first_name: str | None
    #: The later time the professional said, or the Customer agreed to, while not yet arrived.
    arriving_by: datetime | None = None
    #: The professional's open question, if they asked for more time than the visit allows.
    question: TrackedQuestion | None = None


@dataclass(frozen=True, slots=True)
class TrackedBooking:
    booking_group_id: UUID
    visits: tuple[TrackedVisit, ...]


def _new_code() -> str:
    return "".join(secrets.choice(TRACKING_CODE_ALPHABET) for _ in range(TRACKING_CODE_LENGTH))


def booking_tracking_code(group_id: UUID) -> str:
    """This booking's status-link code, made now if it has none yet. Safe to call concurrently."""

    existing = (
        BookingGroup.objects.filter(id=group_id).values_list("tracking_code", flat=True).first()
    )
    if existing:
        return existing
    for _attempt in range(_ATTEMPTS):
        code = _new_code()
        try:
            with transaction.atomic():
                group = (
                    BookingGroup.objects.select_for_update().only("tracking_code").get(id=group_id)
                )
                if group.tracking_code:
                    return group.tracking_code
                group.tracking_code = code
                group.save(update_fields=("tracking_code",))
                return code
        except IntegrityError:
            # Another booking already holds this code (one in 10^15); draw again.
            continue
    raise RuntimeError("Could not make a unique booking tracking code.")


def _normalised(code: str) -> str | None:
    value = code.strip().upper()
    if len(value) != TRACKING_CODE_LENGTH or any(c not in TRACKING_CODE_ALPHABET for c in value):
        return None
    return value


def _service_label(unit: FulfilmentUnit) -> str:
    labels = [
        line.label
        for line in sorted(unit.lines.all(), key=lambda line: line.position)
        if line.kind == "SERVICE" and line.label
    ]
    if not labels:
        return "Home visit"
    return labels[0] if len(labels) == 1 else f"{labels[0]} + {len(labels) - 1} more"


def _first_name(booking: Booking) -> str | None:
    name = (booking.partner.display_name or "").strip()
    return name.split()[0] if name else None


def _visit(unit: FulfilmentUnit, booking: Booking | None) -> TrackedVisit:
    if booking is None:
        return TrackedVisit(
            service=_service_label(unit),
            starts_at=unit.requested_start,
            arrival_window_minutes=unit.arrival_window_minutes,
            stage=_UNIT_STAGES.get(unit.status, VisitStage.FINDING_PROFESSIONAL),
            professional_first_name=None,
        )
    stage = _BOOKING_STAGES.get(booking.status, VisitStage.BOOKED)
    if stage == VisitStage.BOOKED and booking.late_declared_at is not None:
        stage = VisitStage.LATE
    if (
        booking.status == Booking.Status.RECOVERY_REQUIRED
        and booking.customer_choice_until is not None
    ):
        stage = VisitStage.NEEDS_YOUR_CHOICE
    arriving_by, question = _running_late(booking)
    return TrackedVisit(
        service=_service_label(unit),
        starts_at=booking.scheduled_start,
        arrival_window_minutes=unit.arrival_window_minutes,
        stage=stage,
        professional_first_name=(
            None
            if stage in (VisitStage.CANCELLED, VisitStage.NEEDS_YOUR_CHOICE)
            else _first_name(booking)
        ),
        arriving_by=arriving_by,
        question=question,
    )


def _running_late(booking: Booking) -> tuple[datetime | None, TrackedQuestion | None]:
    if booking.status not in (Booking.Status.CONFIRMED, Booking.Status.EN_ROUTE):
        return None, None
    requests = list(booking.more_time_requests.all())
    said = [row.arrive_by for row in requests if row.status in ("TOLD", "ALLOWED")]
    pending = next((row for row in requests if row.status == "PENDING"), None)
    question = (
        None
        if pending is None
        else TrackedQuestion(
            request_id=pending.id, arrive_by=pending.arrive_by, answer_by=pending.expires_at
        )
    )
    return (max(said) if said else None), question


def tracked_booking(code: str, *, now: datetime | None = None) -> TrackedBooking | None:
    """What the status page shows for `code`, or `None` for an unknown or expired code."""

    normalised = _normalised(code)
    if normalised is None:
        return None
    group = BookingGroup.objects.filter(tracking_code=normalised).first()
    if group is None:
        return None
    units = list(
        FulfilmentUnit.objects.filter(booking_group=group)
        .prefetch_related("lines")
        .order_by("position")
    )
    bookings = {
        booking.fulfilment_unit_id: booking
        for booking in Booking.objects.filter(fulfilment_unit__in=units)
        .select_related("partner")
        .prefetch_related("more_time_requests")
    }
    visits = tuple(_visit(unit, bookings.get(unit.id)) for unit in units)
    if not visits:
        return None
    if all(visit.stage in VisitStage.ENDED for visit in visits):
        ended_at = max(
            [unit.updated_at for unit in units]
            + [booking.updated_at for booking in bookings.values()]
        )
        if (now or timezone.now()) - ended_at > timedelta(days=TRACKING_LINK_DAYS):
            return None
    return TrackedBooking(booking_group_id=group.id, visits=visits)

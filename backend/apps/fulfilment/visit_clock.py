"""The clock every booked home visit runs on, so no visit is left looking "Booked" forever.

Owner-approved on 30 November 2026. Before this, a visit whose professional never came stayed
`CONFIRMED` indefinitely: the lateness sweep only stamped `late_declared_at` and told nobody, and
both apps went on showing a visit from three weeks ago as booked.

1. **The evening before** (`M1_CONFIRM_TOMORROW_LOCAL_HOUR`): the partner is asked to confirm
   they will go, or to release the job while there is time to find someone else
   (`ask_partners_to_confirm_tomorrow`).
2. **`M1_UNCONFIRMED_VISIT_FLAG_HOURS` before, still unconfirmed**: Operations is asked to call
   the partner (`tasks.sweep_unacknowledged_assignments`).
3. **Start + arrival window + grace**: declared late (`services.declare_booking_late`), and now
   both sides are told — the Customer may wait, reschedule free or cancel with a full refund; the
   partner must set off or release.
4. **End of the visit's local day, never arrived**: cancelled as a partner no-show with a full
   refund and no fee (`settle_partner_no_show`), with a standing event, the owner's consequence
   (5 missed in a row: no instant jobs for 2 days; `partners.standing`), an Operations case, and
   both sides told.
5. **Arrived or started `M1_VISIT_STUCK_AFTER_HOURS` ago, no report**: an Operations case and a
   reminder to the partner; never closed automatically, because work may have been done and
   money may be owed (`flag_stuck_visits`).

## Why there is no automatic replacement for a late visit

The replacement engine staffs a visit at its booked time and stops trying once that time is near
(`replacement._replacement_deadline`); for a visit already late it can only cancel. Finding
somebody for *now* needs the start moved, and that is the Customer's call: "Reschedule for free"
on the late notice does exactly that, through the existing reschedule path.
"""

from datetime import date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.carts.models import FulfilmentUnit
from apps.cases.models import OperationsCase
from apps.cases.services import open_case
from apps.commerce.models import Booking, Refund
from apps.fulfilment.cancellation.cancel import _release_booking_reservation
from apps.fulfilment.exceptions import BookingCommandInvalidApiError
from apps.fulfilment.refunds import create_partial_refunds, refundable_unit_allocations
from apps.fulfilment.services import (
    BookingCommand,
    apply_transition,
    guard_booking_version,
    locked_booking_context,
    record_transition,
)
from apps.fulfilment.visit_notices import (
    notify_partner_confirm_tomorrow,
    notify_partner_report_due,
    notify_visit_no_show,
)
from apps.partners.models import PartnerProfile, PartnerStandingEvent
from apps.partners.standing import NoShowConsequence, record_event, visit_no_show_consequence

__all__ = [
    "PARTNER_NO_SHOW",
    "ask_partners_to_confirm_tomorrow",
    "confirm_attendance",
    "flag_stuck_visits",
    "no_show_due_at",
    "no_show_due_bookings",
    "settle_partner_no_show",
    "standing_sentence",
]

#: The refund reason, history trigger and cancellation code for a visit nobody came to. Finance
#: reads it apart from "the Customer changed their mind" and "nobody could be found".
PARTNER_NO_SHOW = "partner_no_show"

_NOT_STARTED = (Booking.Status.CONFIRMED, Booking.Status.EN_ROUTE)
_STARTED = (Booking.Status.ARRIVED, Booking.Status.IN_PROGRESS)


def _local_day(at: datetime, zone: ZoneInfo) -> date:
    return at.astimezone(zone).date()


def no_show_due_at(*, unit: FulfilmentUnit) -> datetime:
    """When a visit nobody started is settled as a no-show.

    The end of the visit's own day in its area's timezone, but never sooner than
    `M1_NO_SHOW_MIN_HOURS_AFTER_LATE` after it was due to be declared late — a 10 pm visit still
    gets a real wait before midnight closes it.
    """

    zone = ZoneInfo(unit.service_area.timezone)
    end_of_day = datetime.combine(
        _local_day(unit.requested_start, zone) + timedelta(days=1), time.min, tzinfo=zone
    )
    late_at = unit.requested_start + timedelta(
        minutes=unit.arrival_window_minutes + settings.M1_LATE_ARRIVAL_GRACE_MINUTES
    )
    return max(end_of_day, late_at + timedelta(hours=settings.M1_NO_SHOW_MIN_HOURS_AFTER_LATE))


def _pause_date(at: datetime) -> str:
    local = timezone.localtime(at)
    return f"{local.day} {local:%b}"


def standing_sentence(consequence: NoShowConsequence) -> str:
    """What this missed visit means for the partner, in one or two plain sentences."""

    in_a_row = consequence.missed_in_a_row
    if consequence.needs_review and consequence.pause_until is not None:
        return (
            f"You have missed {in_a_row} booked jobs in a row. Our team will review your "
            f"account, and you will not get instant jobs until "
            f"{_pause_date(consequence.pause_until)}."
        )
    if consequence.pause_until is not None:
        return (
            f"You have missed {in_a_row} booked jobs in a row, so you will not get instant jobs "
            f"until {_pause_date(consequence.pause_until)}."
        )
    return (
        f"Missed jobs in a row: {in_a_row} of {settings.M1_NO_SHOW_PAUSE_AT}. At "
        f"{settings.M1_NO_SHOW_PAUSE_AT}, you will not get instant jobs for "
        f"{settings.M1_NO_SHOW_PAUSE_DAYS} days. Going to your next booked job starts the count "
        f"again."
    )


def _apply_consequence(*, booking: Booking, consequence: NoShowConsequence) -> None:
    partner = booking.partner
    if consequence.pause_until is not None:
        current = partner.instant_paused_until
        if current is None or current < consequence.pause_until:
            PartnerProfile.objects.filter(id=partner.id).update(
                instant_paused_until=consequence.pause_until
            )
    if consequence.needs_review:
        open_case(
            kind=OperationsCase.Kind.LATE_NO_SHOW,
            severity=OperationsCase.Severity.HIGH,
            summary=(
                f"Review this partner: {consequence.missed_in_a_row} booked visits missed in a row"
            ),
            detail=(
                "Paused from instant and same-day offers automatically. Decide whether the "
                "account should be suspended."
            ),
            partner_id=partner.id,
            idempotency_key=f"no-show-review:{partner.id}:{booking.id}",
        )


@transaction.atomic
def settle_partner_no_show(
    *, booking_id: UUID, now: datetime | None = None
) -> tuple[Booking, list[Refund]]:
    """Nobody came by the end of the visit's day: cancel it and refund the Customer in full.

    Only this visit, like `replacement.settle_unstaffable_booking`: the other visits of the order
    are other partners' work. No fee — this is not the Customer's decision — so the cancellation
    fee ladder is not consulted. Idempotent: a visit that is no longer waiting for its partner, or
    not yet due, is returned untouched with no refunds.
    """

    group, unit, booking = locked_booking_context(booking_id)
    now = now or timezone.now()
    if booking.status not in _NOT_STARTED or booking.arrived_at is not None:
        return booking, []
    if now < no_show_due_at(unit=unit):
        return booking, []
    refund_paise = sum(amount for _allocation, amount in refundable_unit_allocations(unit=unit))
    refunds = create_partial_refunds(
        booking=booking,
        unit=unit,
        refund_amount_paise=refund_paise,
        reason_code=PARTNER_NO_SHOW,
        requested_by_id=booking.customer_id,
        idempotency_key=f"{PARTNER_NO_SHOW}:{booking.id}",
    )
    reason = "The professional did not come, so the visit was cancelled and refunded in full."
    booking = apply_transition(
        group=group,
        unit=unit,
        booking=booking,
        to_status=Booking.Status.CANCELLED,
        command=BookingCommand.CANCEL,
        actor=None,
        reason=reason,
        idempotency_key=f"{PARTNER_NO_SHOW}:{booking.id}",
        context={
            "trigger": PARTNER_NO_SHOW,
            "fee_paise": 0,
            "refund_paise": refund_paise,
            "refund_ids": [str(refund.id) for refund in refunds],
        },
        extra_booking_fields={"cancelled_at": now, "cancellation_reason": reason},
    )
    _release_booking_reservation(booking)
    record_event(
        partner=booking.partner,
        kind=PartnerStandingEvent.Kind.VISIT_NO_SHOW,
        source_kind="booking",
        source_id=booking.id,
        reason=(
            "Did not come to the visit due "
            f"{timezone.localtime(booking.scheduled_start):%d %b %H:%M}"
        ),
        occurred_at=now,
    )
    consequence = visit_no_show_consequence(partner=booking.partner, at=now)
    _apply_consequence(booking=booking, consequence=consequence)
    open_case(
        kind=OperationsCase.Kind.LATE_NO_SHOW,
        summary="The professional did not come; the visit was cancelled and refunded in full",
        booking_id=booking.id,
        idempotency_key=f"no-show-case:{booking.id}",
    )
    notify_visit_no_show(
        booking=booking,
        refund_paise=sum(refund.cash_paise for refund in refunds),
        standing=standing_sentence(consequence),
    )
    return booking, refunds


def no_show_due_bookings(*, now: datetime | None = None) -> list[UUID]:
    """Every visit nobody started whose day is over, for the sweep to settle one by one."""

    now = now or timezone.now()
    candidates = (
        Booking.objects.filter(
            status__in=_NOT_STARTED,
            arrived_at__isnull=True,
            fulfilment_unit__isnull=False,
            # Cheap first cut: nothing can be due before the minimum wait after lateness.
            scheduled_start__lt=now - timedelta(hours=settings.M1_NO_SHOW_MIN_HOURS_AFTER_LATE),
        )
        .select_related("fulfilment_unit__service_area")
        .order_by("scheduled_start")
    )
    return [
        booking.id
        for booking in candidates.iterator(chunk_size=100)
        if booking.fulfilment_unit is not None
        and now >= no_show_due_at(unit=booking.fulfilment_unit)
    ]


def flag_stuck_visits(*, now: datetime | None = None) -> int:
    """One Operations case and one partner reminder per visit started and never reported."""

    now = now or timezone.now()
    stuck = Booking.objects.filter(
        status__in=_STARTED,
        arrived_at__isnull=False,
        arrived_at__lte=now - timedelta(hours=settings.M1_VISIT_STUCK_AFTER_HOURS),
    ).select_related("partner", "fulfilment_unit")
    flagged = 0
    for booking in stuck.iterator(chunk_size=100):
        open_case(
            kind=OperationsCase.Kind.PARTIAL_WORK,
            summary=(
                f"Visit started {settings.M1_VISIT_STUCK_AFTER_HOURS}+ hours ago with no "
                "completion report"
            ),
            detail="Call the partner, then the customer, and settle what was done.",
            booking_id=booking.id,
            idempotency_key=f"stuck-visit:{booking.id}",
        )
        notify_partner_report_due(booking=booking)
        flagged += 1
    return flagged


def ask_partners_to_confirm_tomorrow(*, now: datetime | None = None) -> int:
    """From the evening before, ask each partner with a visit tomorrow to confirm they will go.

    Once per visit (the notice's idempotency key), and never for a visit already confirmed. A visit
    booked after the evening's hour is asked about straight away, on the next sweep.
    """

    now = now or timezone.now()
    candidates = Booking.objects.filter(
        status=Booking.Status.CONFIRMED,
        assignment_acknowledged_at__isnull=True,
        fulfilment_unit__isnull=False,
        scheduled_start__gt=now,
        scheduled_start__lte=now + timedelta(hours=48),
    ).select_related("partner", "fulfilment_unit__service_area")
    asked = 0
    for booking in candidates.iterator(chunk_size=100):
        unit = booking.fulfilment_unit
        if unit is None:
            continue
        zone = ZoneInfo(unit.service_area.timezone)
        local_now = now.astimezone(zone)
        if local_now.hour < settings.M1_CONFIRM_TOMORROW_LOCAL_HOUR:
            continue
        if _local_day(booking.scheduled_start, zone) != local_now.date() + timedelta(days=1):
            continue
        notify_partner_confirm_tomorrow(booking=booking)
        asked += 1
    return asked


@transaction.atomic
def confirm_attendance(
    *, booking_id: UUID, partner_id: UUID, expected_version: int, idempotency_key: str = ""
) -> Booking:
    """The partner says "Yes, I'll be there" for a visit they hold.

    Sets `assignment_acknowledged_at` once (a second tap changes nothing) and clears
    `needs_redispatch`, so a visit Operations was about to chase drops off their list the moment
    the partner answers. A partner who cannot go uses the existing release instead.
    """

    _group, _unit, booking = locked_booking_context(booking_id)
    if booking.partner_id != partner_id:
        raise PermissionError("This visit belongs to another partner.")
    if booking.status != Booking.Status.CONFIRMED:
        raise BookingCommandInvalidApiError(
            reason="Only a booked visit that has not started can be confirmed."
        )
    if booking.assignment_acknowledged_at is not None:
        return booking
    guard_booking_version(booking, expected_version)
    booking.assignment_acknowledged_at = timezone.now()
    booking.needs_redispatch = False
    booking.version += 1
    booking.save(
        update_fields=("assignment_acknowledged_at", "needs_redispatch", "version", "updated_at")
    )
    record_transition(
        booking=booking,
        actor=booking.partner.user,
        command=BookingCommand.CONFIRM_ATTENDANCE,
        from_status=booking.status,
        to_status=booking.status,
        reason="partner_confirmed_attendance",
        idempotency_key=idempotency_key,
    )
    return booking

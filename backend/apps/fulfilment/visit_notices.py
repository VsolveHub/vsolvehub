"""What each side is told as a booked visit moves, so nobody has to keep the app open to find out.

Every notice here is an in-app notice: it lands in the feed, and `apps.mobile` copies it to the
person's phone and browser. Each carries an idempotency key, so a replayed command or a second
sweep never says the same thing twice.

- The Partner hears when a booking is paid for and therefore real, the evening before a visit
  (asked to confirm they will go), for a visit booked well ahead when it is time to leave, when
  they are late, when a job they missed was cancelled, and when a started visit has no report.
- The Customer hears when their professional sets off, arrives, and reports the work done — the
  last one is the prompt to confirm it, which until now nothing sent — and when the professional
  is late, never comes, or the booking is cancelled with a refund.

Customer notices target the `BOOKING_GROUP`, which is what gives their WhatsApp and SMS copies
the booking's status link (`notifications.channel_router`); partner notices target the `BOOKING`.
"""

import logging
from datetime import datetime, timedelta
from uuid import UUID

from django.conf import settings
from django.utils import timezone

from apps.commerce.models import Booking
from apps.notifications.services import request_notification

__all__ = [
    "notify_customer_booking_cancelled",
    "notify_customer_booking_confirmed",
    "notify_customer_of_visit_step",
    "notify_partner_booking_confirmed",
    "notify_partner_confirm_tomorrow",
    "notify_partner_report_due",
    "notify_visit_late",
    "notify_visit_no_show",
    "rupees",
    "send_time_to_leave_reminders",
]

logger = logging.getLogger(__name__)

#: A visit booked at least this far ahead gets a "time to leave" reminder. One booked for the
#: next hour was accepted moments ago; reminding that Partner would only repeat the offer.
_REMINDER_MIN_LEAD = timedelta(hours=2)

_CUSTOMER_STEP_TEMPLATES: dict[str, str] = {
    str(Booking.Status.EN_ROUTE): "customer_visit_en_route",
    str(Booking.Status.ARRIVED): "customer_visit_arrived",
    str(Booking.Status.COMPLETION_SUBMITTED): "customer_visit_work_submitted",
}


_NOON = 12


def _clock(at: datetime) -> str:
    local = timezone.localtime(at)
    hour = local.hour % _NOON or _NOON
    return f"{hour}:{local.minute:02d} {'am' if local.hour < _NOON else 'pm'}"


def _when(at: datetime) -> str:
    local = timezone.localtime(at)
    return f"{local:%a} {local.day} {local:%b}, {_clock(at)}"


def rupees(paise: int) -> str:
    """An amount as the messages write it after "₹" or "Rs": "2,500" or "460.50"."""

    whole, rest = divmod(paise, 100)
    return f"{whole:,}" if rest == 0 else f"{whole:,}.{rest:02d}"


def _service_label(booking: Booking) -> str:
    unit = booking.fulfilment_unit
    if unit is None:
        return "your visit"
    first = unit.lines.filter(kind="SERVICE").order_by("position").first()
    return first.label if first is not None and first.label else "your visit"


def _partner_name(booking: Booking) -> str:
    name = (booking.partner.display_name or "").strip()
    return name.split()[0] if name else "Your professional"


def _notify(
    *,
    recipient_id: UUID,
    purpose: str,
    audience: str,
    template_code: str,
    context: dict[str, str],
    idempotency_key: str,
) -> None:
    """Notices never block the command that triggered them."""

    try:
        request_notification(
            recipient_id=recipient_id,
            purpose=purpose,
            channel="IN_APP",
            audience=audience,
            template_code=template_code,
            context=context,
            idempotency_key=idempotency_key,
        )
    except Exception:
        logger.exception(
            "visit_notice_failed",
            extra={"template_code": template_code, "idempotency_key": idempotency_key},
        )


def notify_customer_of_visit_step(*, booking: Booking) -> None:
    """Tell the Customer their visit moved: on the way, arrived, or work reported done."""

    template_code = _CUSTOMER_STEP_TEMPLATES.get(str(booking.status))
    unit = booking.fulfilment_unit
    if template_code is None or unit is None:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.visit_progress",
        audience="CUSTOMER",
        template_code=template_code,
        context={
            "partner_name": _partner_name(booking),
            "service": _service_label(booking),
            "target_kind": "BOOKING_GROUP",
            "target_id": str(unit.booking_group_id),
        },
        idempotency_key=f"visit-step:{booking.id}:{booking.status}",
    )


def notify_partner_booking_confirmed(*, booking: Booking) -> None:
    """The Customer paid: the job is real. Sent once per Booking."""

    if booking.partner.user_id is None:
        return
    _notify(
        recipient_id=booking.partner.user_id,
        purpose="partner.booking_confirmed",
        audience="PARTNER",
        template_code="partner_booking_confirmed",
        context={
            "service": _service_label(booking),
            "when": _when(booking.scheduled_start),
            "target_kind": "BOOKING",
            "target_id": str(booking.id),
        },
        idempotency_key=f"booking-confirmed:{booking.id}",
    )


def notify_customer_booking_confirmed(*, booking: Booking) -> None:
    """The payment was captured and the visit is booked. Sent once per order, for its first visit.

    Until this existed the Customer learned their booking was confirmed only by looking at it.
    Called from the capture path, so it can only follow money the provider confirmed.
    """

    unit = booking.fulfilment_unit
    if unit is None:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.confirmed",
        audience="CUSTOMER",
        template_code="customer_booking_confirmed",
        context={
            "service": _service_label(booking),
            "partner_name": _partner_name(booking),
            "when": _when(booking.scheduled_start),
            "target_kind": "BOOKING_GROUP",
            "target_id": str(unit.booking_group_id),
        },
        idempotency_key=f"customer-booking-confirmed:{booking.order_id}",
    )


def send_time_to_leave_reminders(*, now: datetime | None = None) -> int:
    """Remind Partners of advance visits once the "On my way" step opens.

    Run by beat every few minutes. A Booking is reminded once: the idempotency key makes a
    second sweep over the same window a no-op.
    """

    now = now or timezone.now()
    opens = timedelta(minutes=settings.M1_EN_ROUTE_OPENS_MINUTES)
    due = (
        Booking.objects.filter(
            status=Booking.Status.CONFIRMED,
            partner__isnull=False,
            scheduled_start__gt=now,
            scheduled_start__lte=now + opens,
        )
        .select_related("partner", "fulfilment_unit")
        .order_by("scheduled_start")
    )
    sent = 0
    for booking in due.iterator(chunk_size=100):
        if booking.scheduled_start - booking.created_at < _REMINDER_MIN_LEAD:
            continue
        if booking.partner.user_id is None:
            continue
        _notify(
            recipient_id=booking.partner.user_id,
            purpose="partner.visit_time_to_leave",
            audience="PARTNER",
            template_code="partner_visit_time_to_leave",
            context={
                "service": _service_label(booking),
                "time": _clock(booking.scheduled_start),
                "target_kind": "BOOKING",
                "target_id": str(booking.id),
            },
            idempotency_key=f"visit-time-to-leave:{booking.id}",
        )
        sent += 1
    return sent


def _customer_target(booking: Booking) -> dict[str, str] | None:
    unit = booking.fulfilment_unit
    if unit is None:
        return None
    return {"target_kind": "BOOKING_GROUP", "target_id": str(unit.booking_group_id)}


def _partner_target(booking: Booking) -> dict[str, str]:
    return {"target_kind": "BOOKING", "target_id": str(booking.id)}


def notify_visit_late(*, booking: Booking) -> None:
    """Declared late: the Customer hears their options, the Partner is told to move."""

    target = _customer_target(booking)
    if target is not None:
        _notify(
            recipient_id=booking.customer_id,
            purpose="booking.visit_late",
            audience="CUSTOMER",
            template_code="customer_visit_late",
            context={
                "partner_name": _partner_name(booking),
                "service": _service_label(booking),
                **target,
            },
            idempotency_key=f"visit-late:{booking.id}",
        )
    if booking.partner.user_id is not None:
        _notify(
            recipient_id=booking.partner.user_id,
            purpose="partner.visit_late",
            audience="PARTNER",
            template_code="partner_visit_late",
            context={
                "service": _service_label(booking),
                "time": _clock(booking.scheduled_start),
                **_partner_target(booking),
            },
            idempotency_key=f"partner-visit-late:{booking.id}",
        )


def notify_customer_booking_cancelled(*, booking: Booking, refund_paise: int) -> None:
    """A paid visit was cancelled with money going back. Nothing is sent without a refund."""

    target = _customer_target(booking)
    if target is None or refund_paise <= 0:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.cancelled",
        audience="CUSTOMER",
        template_code="customer_booking_cancelled",
        context={
            "service": _service_label(booking),
            "refund_amount": rupees(refund_paise),
            **target,
        },
        idempotency_key=f"booking-cancelled:{booking.id}",
    )


def notify_visit_no_show(*, booking: Booking, refund_paise: int, standing: str) -> None:
    """Nobody came: the Customer hears it was cancelled and refunded, the Partner that they did.

    `standing` is the sentence saying what this miss means for the Partner
    (`visit_clock.standing_sentence`).
    """

    target = _customer_target(booking)
    if target is not None:
        _notify(
            recipient_id=booking.customer_id,
            purpose="booking.visit_no_show",
            audience="CUSTOMER",
            template_code="customer_visit_no_show",
            context={
                "service": _service_label(booking),
                "refund_amount": rupees(refund_paise),
                **target,
            },
            idempotency_key=f"visit-no-show:{booking.id}",
        )
    if booking.partner.user_id is not None:
        _notify(
            recipient_id=booking.partner.user_id,
            purpose="partner.job_missed",
            audience="PARTNER",
            template_code="partner_job_missed",
            context={
                "service": _service_label(booking),
                "when": _when(booking.scheduled_start),
                "standing": standing,
                **_partner_target(booking),
            },
            idempotency_key=f"partner-job-missed:{booking.id}",
        )


def notify_partner_confirm_tomorrow(*, booking: Booking) -> None:
    """The evening before: ask the Partner to confirm they will go, or release the job in time."""

    if booking.partner.user_id is None:
        return
    _notify(
        recipient_id=booking.partner.user_id,
        purpose="partner.visit_confirm_tomorrow",
        audience="PARTNER",
        template_code="partner_visit_confirm_tomorrow",
        context={
            "service": _service_label(booking),
            "time": _clock(booking.scheduled_start),
            **_partner_target(booking),
        },
        idempotency_key=f"visit-confirm-tomorrow:{booking.id}",
    )


def notify_partner_report_due(*, booking: Booking) -> None:
    """A visit was started hours ago and never reported: the Partner is asked to finish it."""

    if booking.partner.user_id is None:
        return
    _notify(
        recipient_id=booking.partner.user_id,
        purpose="partner.visit_report_due",
        audience="PARTNER",
        template_code="partner_visit_report_due",
        context={"service": _service_label(booking), **_partner_target(booking)},
        idempotency_key=f"visit-report-due:{booking.id}",
    )

"""What each side is told as a booked visit moves, so nobody has to keep the app open to find out.

Every notice here is an in-app notice: it lands in the feed, and `apps.mobile` copies it to the
person's phone and browser. Each carries an idempotency key, so a replayed command or a second
sweep never says the same thing twice.

- The Partner hears when a booking is paid for and therefore real, the evening before a visit
  (asked to confirm they will go), for a visit booked well ahead when it is time to leave, when
  they are late, when a job they missed was cancelled, and when a started visit has no report.
- The Customer hears when their professional sets off, arrives, and reports the work done — the
  last one is the prompt to confirm it, which until now nothing sent — and when the professional
  is late, never comes, or the booking is cancelled with a refund, and once more when that
  refund has been processed.

Customer notices target the `BOOKING_GROUP`, which is what gives their WhatsApp and SMS copies
the booking's status link (`notifications.channel_router`); partner notices target the `BOOKING`.
"""

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from uuid import UUID

from django.conf import settings
from django.utils import timezone

from apps.carts.models import FulfilmentUnitLine
from apps.commerce.models import Booking, Refund
from apps.commerce.services.payment_summary import payment_summary
from apps.commerce.services.refund_summary import (
    RefundOutcome,
    home_booking_of,
    refund_outcome,
)
from apps.notifications.services import request_notification

__all__ = [
    "notify_customer_booking_cancelled",
    "notify_customer_booking_confirmed",
    "notify_customer_checking_on_partner",
    "notify_customer_more_time_request",
    "notify_customer_of_visit_step",
    "notify_customer_partner_cant_come",
    "notify_customer_professional_changed",
    "notify_customer_refund_processed",
    "notify_customer_running_late",
    "notify_partner_booking_confirmed",
    "notify_partner_confirm_tomorrow",
    "notify_partner_more_time_allowed",
    "notify_partner_more_time_expired",
    "notify_partner_report_due",
    "notify_partner_set_off_now",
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
        # Per hold, not per visit: a partner who takes over a visit is told too.
        idempotency_key=f"booking-confirmed:{booking.id}:{booking.reservation_id}",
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
            # What the customer paid for the whole booking: the SMS is their receipt.
            "paid_amount": rupees(
                payment_summary(booking.order.payment_attempt_id).customer_paid_paise
            ),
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
                "time": _clock(booking.scheduled_start),
                **target,
            },
            idempotency_key=f"visit-late:{booking.id}:{_start_key(booking)}",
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
            idempotency_key=f"partner-visit-late:{booking.id}:{_start_key(booking)}",
        )


#: No number yet: coins that expire before the refund is processed do not come back.
#: `customer_refund_processed` says how many did.
_COINS_NOTE = " Any V Coins due back will also return to your balance."


def notify_customer_booking_cancelled(*, booking: Booking, refunds: Sequence[Refund]) -> None:
    """A paid visit was cancelled and something is going back. Silent when nothing is.

    The amount is the money the Customer gets back: never the bill, and never the coupon's share.
    V Coins are named as coins, not money. A refund of coins alone has its own notice,
    which stays in the app: the approved WhatsApp and SMS texts can only state money.
    """

    target = _customer_target(booking)
    cash_paise = sum(refund.cash_paise for refund in refunds)
    coins_due = any(refund.coin_share_paise for refund in refunds)
    if target is None or (cash_paise <= 0 and not coins_due):
        return
    if cash_paise <= 0:
        _notify(
            recipient_id=booking.customer_id,
            purpose="booking.cancelled",
            audience="CUSTOMER",
            template_code="customer_booking_cancelled_coins",
            context={"service": _service_label(booking), **target},
            idempotency_key=f"booking-cancelled:{booking.id}",
        )
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.cancelled",
        audience="CUSTOMER",
        template_code="customer_booking_cancelled",
        context={
            "service": _service_label(booking),
            "refund_amount": rupees(cash_paise),
            "coins_note": _COINS_NOTE if coins_due else "",
            **target,
        },
        idempotency_key=f"booking-cancelled:{booking.id}",
    )


def _refund_details(outcome: RefundOutcome) -> str:
    """Where the money went. Processed is not the same as shown by the bank, so we say so."""

    parts: list[str] = []
    if outcome.original_paise > 0:
        parts.append(
            f"₹{rupees(outcome.original_paise)} has been sent to your original payment method. "
            "Your bank may take a few more days to show it."
        )
    if outcome.wallet_paise > 0:
        parts.append(f"₹{rupees(outcome.wallet_paise)} has been added to your V Solve Hub wallet.")
    if outcome.coins_returned > 0:
        coins = "V Coin is" if outcome.coins_returned == 1 else "V Coins are"
        parts.append(f"{outcome.coins_returned} {coins} back in your balance.")
    return " ".join(parts)


def notify_customer_refund_processed(*, refund_id: UUID) -> None:
    """Tell the Customer once, when every part of a refund is done.

    One cancelled visit can be refunded through two payments, and a failed refund through a
    replacement. Each part that succeeds comes here; only the last one finds the outcome complete,
    and the outcome's own key stops a second notice. Unlike the other notices this one may raise:
    nothing waits on it, and the outbox tries again.
    """

    refund = Refund.objects.select_related("payment_attempt__booking_group").get(id=refund_id)
    group = home_booking_of(refund)
    if group is None or not refund.notifies_on_completion:
        return
    outcome = refund_outcome(group=group, refund_id=refund.id)
    details = _refund_details(outcome)
    if not outcome.is_processed or not details:
        return
    label = ""
    if len(outcome.unit_ids) == 1:
        lines = FulfilmentUnitLine.objects.filter(unit_id=outcome.unit_ids[0], kind="SERVICE")
        label = lines.order_by("position").values_list("label", flat=True).first() or ""
    request_notification(
        recipient_id=group.customer_id,
        purpose="refund.processed",
        channel="IN_APP",
        audience="CUSTOMER",
        template_code="customer_refund_processed",
        context={
            "service": label or "your booking",
            "refund_details": details,
            "target_kind": "BOOKING_GROUP",
            "target_id": str(group.id),
        },
        idempotency_key=f"refund-processed:{outcome.anchor_id}",
    )


def notify_visit_no_show(*, booking: Booking, refunds: Sequence[Refund], standing: str) -> None:
    """Nobody came: the Customer hears it was cancelled and refunded, the Partner that they did.

    `standing` is the sentence saying what this miss means for the Partner
    (`visit_clock.standing_sentence`).
    """

    target = _customer_target(booking)
    if target is not None:
        cash_paise = sum(refund.cash_paise for refund in refunds)
        coins_due = any(refund.coin_share_paise for refund in refunds)
        note = _COINS_NOTE if coins_due else ""
        context = {"service": _service_label(booking), **target}
        if cash_paise > 0:
            template_code = "customer_visit_no_show"
            context |= {"refund_amount": rupees(cash_paise), "coins_note": note}
        else:
            # Paid by coupon or V Coins alone: "a full refund of ₹0" would be nonsense.
            template_code = "customer_visit_no_show_no_cash"
            context["coins_note"] = note.replace(" also", "")
        _notify(
            recipient_id=booking.customer_id,
            purpose="booking.visit_no_show",
            audience="CUSTOMER",
            template_code=template_code,
            context=context,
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


# ---- Running late (`fulfilment.more_time`) -----------------------------------------------------


def _start_key(booking: Booking) -> str:
    """The visit's current start, so a notice sent for one start time is sent again for the next."""

    return f"{booking.scheduled_start:%Y%m%d%H%M}"


def notify_customer_running_late(*, booking: Booking, arrive_by: datetime, key: str) -> None:
    """The partner will be late but still inside what the visit allows: the Customer is told."""

    target = _customer_target(booking)
    if target is None:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.partner_running_late",
        audience="CUSTOMER",
        template_code="customer_partner_running_late",
        context={
            "partner_name": _partner_name(booking),
            "service": _service_label(booking),
            "time": _clock(arrive_by),
            **target,
        },
        idempotency_key=f"running-late:{key}",
    )


def notify_customer_more_time_request(
    *, booking: Booking, arrive_by: datetime, reply_by: datetime, key: str
) -> None:
    """The partner needs more time than the visit allows: the Customer is asked whether to wait."""

    target = _customer_target(booking)
    if target is None:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.more_time_request",
        audience="CUSTOMER",
        template_code="customer_more_time_request",
        context={
            "partner_name": _partner_name(booking),
            "service": _service_label(booking),
            "time": _clock(arrive_by),
            "reply_by": _clock(reply_by),
            **target,
        },
        idempotency_key=f"more-time-ask:{key}",
    )


def notify_partner_more_time_allowed(*, booking: Booking, arrive_by: datetime, key: str) -> None:
    """The Customer (or Operations, after calling them) agreed to wait."""

    if booking.partner.user_id is None:
        return
    _notify(
        recipient_id=booking.partner.user_id,
        purpose="partner.more_time_allowed",
        audience="PARTNER",
        template_code="partner_more_time_allowed",
        context={
            "service": _service_label(booking),
            "time": _clock(arrive_by),
            **_partner_target(booking),
        },
        idempotency_key=f"more-time-allowed:{key}",
    )


def notify_partner_more_time_expired(*, booking: Booking, key: str) -> None:
    """The Customer did not answer in time: the partner should call them or hand the job back."""

    if booking.partner.user_id is None:
        return
    _notify(
        recipient_id=booking.partner.user_id,
        purpose="partner.more_time_expired",
        audience="PARTNER",
        template_code="partner_more_time_expired",
        context={"service": _service_label(booking), **_partner_target(booking)},
        idempotency_key=f"more-time-expired:{key}",
    )


def notify_customer_professional_changed(*, booking: Booking) -> None:
    """A paid visit has a new professional: the Customer hears who is coming, for what and when."""

    target = _customer_target(booking)
    if target is None:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.professional_changed",
        audience="CUSTOMER",
        template_code="customer_professional_changed",
        context={
            "partner_name": _partner_name(booking),
            "service": _service_label(booking),
            "when": _when(booking.scheduled_start),
            **target,
        },
        idempotency_key=f"professional-changed:{booking.id}:{booking.reservation_id}",
    )


def notify_customer_partner_cant_come(*, booking: Booking, choose_by: datetime) -> None:
    """The partner handed the visit back too late to find someone: the Customer chooses."""

    target = _customer_target(booking)
    if target is None:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.partner_cant_come",
        audience="CUSTOMER",
        template_code="customer_partner_cant_come",
        context={"service": _service_label(booking), "time": _clock(choose_by), **target},
        idempotency_key=f"cant-come:{booking.id}:{choose_by:%Y%m%d%H%M}",
    )


def notify_partner_set_off_now(*, booking: Booking) -> None:
    """Shortly before an advance visit, still not "On my way": a firm reminder."""

    if booking.partner.user_id is None:
        return
    _notify(
        recipient_id=booking.partner.user_id,
        purpose="partner.visit_set_off_now",
        audience="PARTNER",
        template_code="partner_visit_set_off_now",
        context={
            "service": _service_label(booking),
            "time": _clock(booking.scheduled_start),
            **_partner_target(booking),
        },
        idempotency_key=f"set-off-now:{booking.id}:{_start_key(booking)}",
    )


def notify_customer_checking_on_partner(*, booking: Booking) -> None:
    """The visit is starting and the partner has not set off: the Customer hears we are on it."""

    target = _customer_target(booking)
    if target is None:
        return
    _notify(
        recipient_id=booking.customer_id,
        purpose="booking.checking_on_partner",
        audience="CUSTOMER",
        template_code="customer_visit_checking_on_partner",
        context={
            "partner_name": _partner_name(booking),
            "service": _service_label(booking),
            **target,
        },
        idempotency_key=f"checking-on-partner:{booking.id}:{_start_key(booking)}",
    )

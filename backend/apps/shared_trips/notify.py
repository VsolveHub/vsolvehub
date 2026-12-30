"""Who hears about a shared ride, and when.

Each call records a notification inside the caller's transaction, so a notice exists exactly when
the change it describes was saved. Contexts hold names, towns, times and ids: never a phone number,
a position or a boarding PIN.
"""

from datetime import datetime
from typing import Any

from django.utils import timezone

from apps.identity.models import User
from apps.notifications.models import NotificationIntent
from apps.notifications.services import request_notification
from apps.shared_trips.models import (
    SharedAlert,
    SharedBooking,
    SharedChange,
    SharedDispute,
    SharedReport,
    SharedRide,
    SharedSos,
    SharedStop,
)

__all__ = [
    "alert_matched",
    "booked",
    "booking_cancelled",
    "driver_arrived",
    "driver_heading",
    "new_message",
    "no_show",
    "not_paid",
    "paid_after_sold",
    "problem_decided",
    "request_answered",
    "request_missed",
    "request_received",
    "ride_cancelled",
    "ride_changed",
    "sos_raised",
    "trip_completed",
    "warned",
    "when_text",
]

_Channel = NotificationIntent.Channel
_Audience = NotificationIntent.Audience


def when_text(at: datetime) -> str:
    """ "14 Jan, 6:30 AM", in India time."""
    local = timezone.localtime(at)
    return f"{local.day} {local:%b}, {local.hour % 12 or 12}:{local:%M %p}"


def _send(
    recipient_id: Any,
    audience: str,
    template: str,
    *,
    key: Any,
    context: dict[str, Any],
    channel: str = _Channel.PUSH,
) -> None:
    request_notification(
        recipient_id=recipient_id,
        purpose=f"shared_trips.{template}",
        channel=channel,
        audience=audience,
        template_code=template,
        context=context,
        idempotency_key=f"shared:{template}:{key}",
    )


def _context(booking: SharedBooking) -> dict[str, Any]:
    return {
        "target_kind": "SHARED_BOOKING",
        "target_id": str(booking.pk),
        "shared_booking_id": str(booking.pk),
        "shared_ride_id": str(booking.ride_id),
        "from_town": booking.from_stop.town,
        "to_town": booking.to_stop.town,
        "trip_time": when_text(booking.from_stop.planned_at),
    }


def _rider(booking: SharedBooking, template: str, key: Any = "", **more: Any) -> None:
    context = {**_context(booking), "partner_name": booking.ride.driver.display_name, **more}
    _send(
        booking.rider_id, _Audience.CUSTOMER, template, key=f"{booking.pk}:{key}", context=context
    )


def _driver(booking: SharedBooking, template: str, key: Any = "", **more: Any) -> None:
    seats = f"{booking.seats} seat" + ("" if booking.seats == 1 else "s")
    context = {
        **_context(booking),
        "target_kind": "SHARED_RIDE",
        "target_id": str(booking.ride_id),
        "customer_name": booking.rider.full_name,
        "seat_text": seats,
        **more,
    }
    _send(
        booking.ride.driver.user_id,
        _Audience.PARTNER,
        template,
        key=f"{booking.pk}:{key}",
        context=context,
    )


def request_received(booking: SharedBooking) -> None:
    _driver(booking, "shared_request_received")


def request_missed(booking: SharedBooking) -> None:
    """Nobody replied in time: both sides hear it."""
    _rider(booking, "shared_request_expired")
    _driver(booking, "shared_request_missed")


def request_answered(booking: SharedBooking, *, approved: bool) -> None:
    _rider(booking, "shared_request_approved" if approved else "shared_request_declined")


def not_paid(booking: SharedBooking) -> None:
    _rider(booking, "shared_seats_released")
    _driver(booking, "shared_hold_expired")


def booked(booking: SharedBooking) -> None:
    _rider(booking, "shared_booked")
    _driver(booking, "shared_new_booking")


def paid_after_sold(booking: SharedBooking) -> None:
    _rider(booking, "shared_seats_sold")


def booking_cancelled(booking: SharedBooking, *, seats: int, at: datetime) -> None:
    """The passenger gave up seats."""
    text = f"{seats} seat" + (" is" if seats == 1 else "s are")
    _driver(booking, "shared_passenger_cancelled", at.isoformat(), freed_text=text)


def ride_cancelled(booking: SharedBooking, *, by_operations: bool) -> None:
    _rider(
        booking, "shared_cancelled_by_operations" if by_operations else "shared_driver_cancelled"
    )


def ride_changed(change: SharedChange) -> None:
    _rider(
        change.booking,
        "shared_ride_changed",
        change.pk,
        new_time=when_text(change.new_pickup_at),
        place=change.new_meeting_point,
    )


def driver_heading(booking: SharedBooking) -> None:
    _rider(booking, "shared_driver_heading")


def driver_arrived(booking: SharedBooking) -> None:
    _rider(booking, "shared_driver_arrived", place=booking.from_stop.meeting_point)


def no_show(booking: SharedBooking) -> None:
    _rider(booking, "shared_no_show")


def trip_completed(booking: SharedBooking) -> None:
    _rider(booking, "shared_trip_completed")


def new_message(booking: SharedBooking, *, message_id: Any, from_driver: bool) -> None:
    """The words stay in the chat: a lock screen is not private."""
    (_rider if from_driver else _driver)(booking, "shared_new_message", message_id)


def alert_matched(alert: SharedAlert, ride: SharedRide, start: SharedStop, end: SharedStop) -> None:
    _send(
        alert.user_id,
        _Audience.CUSTOMER,
        "shared_alert_matched",
        key=f"{alert.pk}:{ride.pk}",
        context={
            "target_kind": "SHARED_SEARCH",
            "target_id": str(ride.pk),
            "shared_ride_id": str(ride.pk),
            "from_town": start.town,
            "to_town": end.town,
            "trip_time": when_text(start.planned_at),
        },
    )


def problem_decided(problem: SharedReport | SharedDispute, *, refunded: bool | None) -> None:
    """Operations finished with a report (`refunded=None`) or a disputed charge."""
    booking = problem.booking
    if isinstance(problem, SharedReport):
        if problem.by_side == "DRIVER":
            _driver(booking, "shared_report_reviewed", problem.pk, reference=problem.code)
        else:
            _rider(booking, "shared_report_reviewed", problem.pk, reference=problem.code)
        return
    _rider(
        booking,
        "shared_dispute_refunded" if refunded else "shared_dispute_kept",
        problem.pk,
        reference=problem.code,
    )
    _driver(
        booking,
        "shared_dispute_driver_unpaid" if refunded else "shared_dispute_driver_paid",
        problem.pk,
        reference=booking.code,
    )


def warned(report: SharedReport) -> None:
    """Operations warned the person a report was about. Who reported them is never said."""
    tell = _rider if report.about_id == report.booking.rider_id else _driver
    tell(report.booking, "shared_warning", report.pk, customer_name="", partner_name="")


def sos_raised(sos: SharedSos, *, by_driver: bool) -> None:
    """Every Operations user, at once, in their console feed."""
    recipients = (
        User.objects.filter(
            userrole__role__code="operations", userrole__revoked_at__isnull=True, is_active=True
        )
        .distinct()
        .values_list("id", flat=True)
    )
    for recipient_id in recipients:
        _send(
            recipient_id,
            _Audience.OPERATIONS,
            "shared_sos_raised",
            key=f"{sos.pk}:{recipient_id}",
            context={
                "sos_id": str(sos.pk),
                "shared_ride_id": str(sos.ride_id),
                "raised_by": "driver" if by_driver else "passenger",
            },
            channel=_Channel.IN_APP,
        )

"""Chat, ratings, safety, reports, disputed charges and blocking."""

import logging
from datetime import timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services.refunds import request_standalone_refund
from apps.partners.models import PartnerProfile
from apps.payouts.models import PartnerLedgerEntry
from apps.payouts.services import (
    hold_ledger_entries,
    record_adjustment,
    release_hold_for_source,
)
from apps.shared_trips import notify
from apps.shared_trips.base import (
    REFUND_RETRY,
    load_bookings,
    lock_booking,
    lock_ride,
    move_booking,
    new_code,
    refund_booking,
    wrong_moment,
)
from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import (
    ENDED_RIDE_STATUSES,
    MOVING_RIDE_STATUSES,
    BookingSide,
    BookingStatus,
    DisputeStatus,
    SharedBlock,
    SharedBooking,
    SharedDispute,
    SharedMessage,
    SharedRating,
    SharedReport,
    SharedRide,
    SharedSos,
    SharedSuspension,
)
from apps.shared_trips.posting import close_ride
from apps.shared_trips.trip import DISPUTE_HOLD, earning_key

__all__ = [
    "block_user",
    "can_chat",
    "can_dispute",
    "decide_dispute",
    "decide_report",
    "lift_suspension",
    "open_dispute",
    "operations_cancel",
    "raise_sos",
    "rate",
    "report",
    "resolve_sos",
    "retry_refund",
    "send_message",
    "suspend",
]

logger = logging.getLogger(__name__)
User = get_user_model()


def _other_side(booking: SharedBooking, side: str) -> Any:
    return booking.ride.driver.user if side == BookingSide.RIDER else booking.rider


# Chat -----------------------------------------------------------------------------------------


def can_chat(booking: SharedBooking) -> bool:
    """From paying until the trip ends."""
    return (
        booking.status in (BookingStatus.BOOKED, BookingStatus.ON_BOARD)
        and booking.ride.status not in ENDED_RIDE_STATUSES
    )


@transaction.atomic
def send_message(*, booking: SharedBooking, sender: Any, body: str) -> SharedMessage:
    if not can_chat(booking):
        raise SharedTripError(
            "shared_chat_closed", "Messages are open from booking until the trip ends."
        )
    message = SharedMessage.objects.create(booking=booking, sender=sender, body=body.strip())
    notify.new_message(booking, message_id=message.pk, from_driver=sender.pk != booking.rider_id)
    return message


# Ratings --------------------------------------------------------------------------------------


@transaction.atomic
def rate(*, booking: SharedBooking, side: str, stars: int, comment: str = "") -> SharedRating:
    """One rating for each side, once the passenger has travelled. Sending it again keeps the
    first."""
    if booking.status != BookingStatus.DROPPED:
        raise wrong_moment("You can rate a trip once it has ended.")
    rating, _ = SharedRating.objects.get_or_create(
        booking=booking, side=side, defaults={"stars": stars, "comment": comment.strip()}
    )
    return rating


# SOS ------------------------------------------------------------------------------------------


@transaction.atomic
def raise_sos(
    *,
    ride_id: UUID,
    user: Any,
    booking: SharedBooking | None,
    latitude: Decimal | None = None,
    longitude: Decimal | None = None,
) -> SharedSos:
    """An SOS on a moving ride. Never refused for lack of a location: the car's last place is used.
    Pressing again while one is open returns that one."""
    ride = lock_ride(ride_id)
    active = ride.status in MOVING_RIDE_STATUSES and (
        booking is None or booking.status in (BookingStatus.BOOKED, BookingStatus.ON_BOARD)
    )
    if not active:
        raise wrong_moment("SOS works during a trip. Call 112 if you need help now.")
    current = SharedSos.objects.filter(
        ride=ride, raised_by=user, status=SharedSos.Status.OPEN
    ).first()
    if current is not None:
        return current
    if latitude is None or longitude is None:
        latitude, longitude = ride.last_latitude, ride.last_longitude
    sos = SharedSos.objects.create(
        ride=ride, booking=booking, raised_by=user, latitude=latitude, longitude=longitude
    )
    notify.sos_raised(sos, by_driver=booking is None)
    # No coordinates in the log: they are someone's exact whereabouts.
    logger.warning("shared_sos_raised", extra={"ride_id": str(ride.pk), "sos_id": str(sos.pk)})
    return sos


@transaction.atomic
def resolve_sos(*, operator: Any, sos_id: UUID, note: str) -> SharedSos:
    sos = SharedSos.objects.select_for_update().filter(pk=sos_id).first()
    if sos is None:
        raise NotFound("We couldn't find this SOS.")
    if sos.status == SharedSos.Status.RESOLVED:
        return sos
    sos.status = SharedSos.Status.RESOLVED
    sos.resolved_by, sos.resolved_at, sos.resolution_note = operator, timezone.now(), note.strip()
    sos.save()
    return sos


# Reports and disputes -------------------------------------------------------------------------


def block_user(*, blocker: Any, blocked: Any) -> None:
    SharedBlock.objects.get_or_create(blocker=blocker, blocked=blocked)


@transaction.atomic
def report(
    *, booking: SharedBooking, side: str, kind: str, details: str, block: bool
) -> SharedReport:
    """Tell us about the other person. The same open report is not made twice."""
    by = booking.rider if side == BookingSide.RIDER else booking.ride.driver.user
    about = _other_side(booking, side)
    if booking.paid_at is None:
        raise wrong_moment("You can report a trip you booked.")
    if block:
        block_user(blocker=by, blocked=about)
    found = SharedReport.objects.filter(
        booking=booking, reported_by=by, kind=kind, status=SharedReport.Status.OPEN
    ).first()
    if found is not None:
        return found
    return SharedReport.objects.create(
        code=new_code("RP", SharedReport),
        booking=booking,
        reported_by=by,
        about=about,
        by_side=side,
        kind=kind,
        details=details.strip(),
    )


def can_dispute(booking: SharedBooking) -> bool:
    """A charge can be questioned for a day after the trip, or after being marked absent."""
    since = {
        BookingStatus.NO_SHOW: booking.no_show_at,
        BookingStatus.DROPPED: booking.dropped_at,
    }.get(BookingStatus(booking.status))
    if since is None:
        return False
    ended = max(since, booking.ride.completed_at or since)
    return timezone.now() < ended + timedelta(hours=settings.SHARED_TRIPS_DISPUTE_HOURS)


@transaction.atomic
def open_dispute(
    *, rider: Any, booking_id: UUID, kind: str, details: str, block: bool = False
) -> SharedDispute:
    """The passenger says the charge is wrong (C26, C27). The driver's money for it waits."""
    _, booking = lock_booking(booking_id, rider=rider)
    found = SharedDispute.objects.filter(booking=booking).first()
    if found is not None:
        return found
    if not can_dispute(booking):
        raise SharedTripError(
            "shared_dispute_closed",
            f"A charge can be disputed for {settings.SHARED_TRIPS_DISPUTE_HOURS} hours after the "
            "trip. Contact support.",
        )
    if block:
        block_user(blocker=rider, blocked=booking.ride.driver.user)
    dispute = SharedDispute.objects.create(
        code=new_code("DP", SharedDispute), booking=booking, kind=kind, details=details.strip()
    )
    entry = PartnerLedgerEntry.objects.filter(idempotency_key=earning_key(booking.pk)).first()
    if entry is not None:
        hold_ledger_entries(reason=DISPUTE_HOLD, source_id=str(dispute.pk), entry_ids=[entry.pk])
    return dispute


@transaction.atomic
def decide_dispute(*, operator: Any, dispute_id: UUID, refund: bool, note: str) -> SharedDispute:
    """Operations refunds the passenger in full, or keeps the charge. Decided once."""
    booking_id = (
        SharedDispute.objects.filter(pk=dispute_id).values_list("booking_id", flat=True).first()
    )
    if booking_id is None:
        raise NotFound("We couldn't find this dispute.")
    _, booking = lock_booking(booking_id)
    dispute = SharedDispute.objects.select_for_update().get(pk=dispute_id)
    if dispute.status != DisputeStatus.OPEN:
        wanted = DisputeStatus.REFUNDED if refund else DisputeStatus.KEPT
        if dispute.status == wanted:
            return dispute
        raise wrong_moment("This dispute has already been decided.")
    dispute.status = DisputeStatus.REFUNDED if refund else DisputeStatus.KEPT
    dispute.decided_by, dispute.decided_at = operator, timezone.now()
    dispute.decision_note = note.strip()[:500]
    dispute.save()
    if refund:
        refund_booking(booking, reason="shared_dispute_won", actor=operator)
        entry = PartnerLedgerEntry.objects.filter(idempotency_key=earning_key(booking.pk)).first()
        if entry is not None:
            record_adjustment(
                partner_id=entry.partner_id,
                corrects_id=entry.pk,
                net_paise=-int(entry.net_paise),
                reason=f"Passenger refunded for {booking.code}",
                actor=operator,
                idempotency_key=f"shared-dispute:{dispute.pk}",
            )
    release_hold_for_source(
        reason=DISPUTE_HOLD, source_id=str(dispute.pk), actor=operator, note=dispute.decision_note
    )
    dispute.booking = booking
    notify.problem_decided(dispute, refunded=refund)
    return dispute


@transaction.atomic
def decide_report(*, operator: Any, report_id: UUID, outcome: str, note: str) -> SharedReport:
    """Close a report with no action, a warning, or by blocking the person."""
    found = SharedReport.objects.select_for_update().filter(pk=report_id).first()
    if found is None:
        raise NotFound("We couldn't find this report.")
    if found.status != SharedReport.Status.OPEN:
        raise wrong_moment("This report has already been decided.")
    found.status = outcome
    found.decided_by, found.decided_at = operator, timezone.now()
    found.decision_note = note.strip()[:500]
    found.save()
    if outcome == SharedReport.Status.BLOCKED:
        suspend(operator=operator, user_id=found.about_id, reason=note)
    elif outcome == SharedReport.Status.WARNED:
        notify.warned(found)
    notify.problem_decided(found, refunded=None)
    return found


# Operations -----------------------------------------------------------------------------------


@transaction.atomic
def operations_cancel(*, operator: Any, ride_id: UUID, reason: str) -> SharedRide:
    """Stop a ride at any time. Everyone still travelling or waiting is refunded in full."""
    ride = lock_ride(ride_id)
    if ride.status in ENDED_RIDE_STATUSES:
        raise wrong_moment("This ride has already ended.")
    if not reason.strip():
        raise SharedTripError("shared_reason_needed", "Say why you are cancelling this ride.")
    # The driver hears from support, not from the app: Operations is already talking to them.
    close_ride(
        ride,
        load_bookings(ride),
        reason=reason,
        actor=operator,
        side=BookingSide.OPERATIONS,
    )
    return ride


@transaction.atomic
def suspend(*, operator: Any, user_id: Any, reason: str) -> SharedSuspension:
    """Stop someone using shared rides. Their coming rides are cancelled and refunded, and seats
    they booked are released with a full refund. A car already on the road finishes its trip."""
    if not reason.strip():
        raise SharedTripError("shared_reason_needed", "Say why you are blocking this person.")
    user = User.objects.select_for_update().filter(pk=user_id).first()
    if user is None:
        raise NotFound("We couldn't find this person.")
    current = SharedSuspension.objects.filter(user=user, lifted_at__isnull=True).first()
    if current is not None:
        return current
    suspension = SharedSuspension.objects.create(
        user=user, reason=reason.strip()[:240], created_by=operator
    )
    partner = PartnerProfile.objects.filter(user=user).first()
    if partner is not None:
        coming = SharedRide.objects.filter(driver=partner, status="OPEN")
        for ride_id in list(coming.values_list("pk", flat=True)):
            operations_cancel(operator=operator, ride_id=ride_id, reason=reason)
    _release_rider(operator, user, reason)
    return suspension


def _release_rider(operator: Any, user: Any, reason: str) -> None:
    waiting = SharedBooking.objects.filter(
        rider=user,
        status__in=(BookingStatus.REQUESTED, BookingStatus.TO_PAY, BookingStatus.BOOKED),
    )
    for booking_id in list(waiting.values_list("pk", flat=True)):
        _, booking = lock_booking(booking_id)
        refund_booking(booking, reason="shared_seats_cancelled", actor=operator)
        now = timezone.now()
        seats = booking.seats
        booking.cancelled_at, booking.cancelled_by = now, BookingSide.OPERATIONS
        booking.cancel_reason = reason.strip()[:240]
        booking.kept_fare_paise = 0
        paid = booking.paid_at is not None
        move_booking(
            booking,
            BookingStatus.CANCELLED,
            "Cancelled by VSolve",
            actor=operator,
            side=BookingSide.OPERATIONS,
            now=now,
        )
        booking.save()
        notify.ride_cancelled(booking, by_operations=True)
        if paid:
            notify.booking_cancelled(booking, seats=seats, at=now)


@transaction.atomic
def lift_suspension(*, operator: Any, suspension_id: UUID, reason: str) -> SharedSuspension:
    found = SharedSuspension.objects.select_for_update().filter(pk=suspension_id).first()
    if found is None:
        raise NotFound("We couldn't find this block.")
    if found.lifted_at is None:
        found.lifted_at, found.lifted_by = timezone.now(), operator
        found.lift_reason = reason.strip()[:240]
        found.save()
    return found


@transaction.atomic
def retry_refund(*, operator: Any, refund_id: UUID) -> Refund:
    """Send a refund again after the payment provider turned it down. Once per failed refund."""
    failed = (
        Refund.objects.select_for_update(of=("self",))
        .select_related("payment_attempt")
        .filter(pk=refund_id, payment_attempt__purpose=PaymentAttempt.Purpose.SHARED_TRIP)
        .first()
    )
    if failed is None or failed.payment_attempt is None:
        raise NotFound("We couldn't find this refund.")
    if failed.status != Refund.Status.FAILED:
        raise wrong_moment("This refund hasn't failed.")
    discounts = failed.coupon_share_paise + failed.coin_share_paise + failed.wallet_credit_paise
    try:
        return request_standalone_refund(
            payment_attempt_id=failed.payment_attempt.pk,
            amount_paise=failed.amount_paise,
            reason_code=failed.reason_code,
            idempotency_key=f"{REFUND_RETRY}{failed.pk}",
            requested_by_id=operator.pk,
            deposit_only=discounts == 0,
        )
    except ValueError as exc:
        raise wrong_moment("This money has already been refunded.") from exc

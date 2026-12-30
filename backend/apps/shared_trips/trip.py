"""The day of the trip: setting off, boarding, each stop, and being paid."""

import hmac
import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.partners.models import PartnerProfile
from apps.payouts.models import PartnerEarningHold, PartnerLedgerEntry
from apps.payouts.services import hold_ledger_entries
from apps.rides.fares import metres_between
from apps.shared_trips import notify
from apps.shared_trips.base import (
    boarding_pin,
    close_unpaid,
    load_bookings,
    lock_booking,
    lock_driver_ride,
    lock_ride,
    move_booking,
    move_ride,
    refund_booking,
    wrong_moment,
)
from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import (
    MOVING_RIDE_STATUSES,
    BookingSide,
    BookingStatus,
    DisputeStatus,
    RideStatus,
    SharedBooking,
    SharedDispute,
    SharedRide,
    SharedStop,
)
from apps.shared_trips.rules import live_stops

__all__ = [
    "DISPUTE_HOLD",
    "PIN_INVALID",
    "PIN_LOCKED",
    "arrive",
    "board",
    "close_stale",
    "complete",
    "drop_off",
    "earned_paise",
    "earning_key",
    "leave_stop",
    "mark_no_show",
    "no_show_from",
    "record_position",
    "set_off",
    "start_window",
    "unlock_pin",
    "write_earning",
]

logger = logging.getLogger(__name__)

DISPUTE_HOLD = PartnerEarningHold.Reason.SHARED_TRIP_DISPUTE

_KM = 1000
PIN_INVALID = "shared_pin_invalid"
PIN_LOCKED = "shared_pin_locked"


def start_window(ride: SharedRide) -> datetime:
    """When "Go to pickup" opens."""
    return ride.departs_at - timedelta(minutes=settings.SHARED_TRIPS_START_WINDOW_MINUTES)


def no_show_from(ride: SharedRide, stop: SharedStop) -> datetime | None:
    """When a passenger may be marked absent: after the wait, and never before the agreed time."""
    if stop.arrived_at is None:
        return None
    wait = timedelta(minutes=ride.rules.wait_minutes)
    return max(stop.arrived_at, stop.planned_at) + wait


@transaction.atomic
def set_off(*, partner: PartnerProfile, ride_id: UUID) -> SharedRide:
    """The driver leaves for the first pickup (D18)."""
    ride = lock_driver_ride(partner, ride_id)
    if ride.status == RideStatus.HEADING:
        return ride
    now = timezone.now()
    if ride.status != RideStatus.OPEN:
        raise wrong_moment()
    if now < start_window(ride):
        raise SharedTripError(
            "shared_too_early",
            f"Pickup opens {settings.SHARED_TRIPS_START_WINDOW_MINUTES} minutes before departure.",
        )
    if (
        SharedRide.objects.filter(driver=partner, status__in=MOVING_RIDE_STATUSES)
        .exclude(pk=ride.pk)
        .exists()
    ):
        raise SharedTripError("shared_other_ride_moving", "Finish your other ride first.")
    bookings = load_bookings(ride)
    booked = [b for b in bookings if b.status == BookingStatus.BOOKED]
    if not booked:
        raise SharedTripError("shared_nobody_booked", "Nobody has booked this ride yet.")
    ride.started_at = now
    move_ride(
        ride,
        RideStatus.HEADING,
        "Going to the first pickup",
        actor=partner.user,
        side=BookingSide.DRIVER,
        now=now,
    )
    ride.save()
    for booking in booked:
        booking.ride = ride
        notify.driver_heading(booking)
    return ride


def record_position(
    *,
    partner: PartnerProfile,
    ride_id: UUID,
    latitude: Decimal,
    longitude: Decimal,
    heading: float | None,
) -> bool:
    """Where the car is, while it is moving. Kept only as the last place, and gone when it ends."""
    return bool(
        SharedRide.objects.filter(
            pk=ride_id, driver=partner, status__in=MOVING_RIDE_STATUSES
        ).update(
            last_latitude=latitude,
            last_longitude=longitude,
            last_heading=heading,
            last_position_at=timezone.now(),
        )
    )


def _next_stop(ride: SharedRide) -> SharedStop:
    stops = live_stops(ride)
    index = 0 if ride.status == RideStatus.HEADING else ride.current_stop + 1
    if index >= len(stops):
        raise wrong_moment()
    return stops[index]


def _waiting_at(bookings: Sequence[SharedBooking], stop: SharedStop) -> list[SharedBooking]:
    return [b for b in bookings if b.status == BookingStatus.BOOKED and b.from_stop_id == stop.pk]


def _getting_off(bookings: Sequence[SharedBooking], stop: SharedStop) -> list[SharedBooking]:
    return [b for b in bookings if b.status == BookingStatus.ON_BOARD and b.to_stop_id == stop.pk]


@transaction.atomic
def arrive(
    *, partner: PartnerProfile, ride_id: UUID, latitude: Decimal, longitude: Decimal
) -> SharedRide:
    """The car reached the next stop. Accepted only near the meeting point, because a no-show can
    follow from it; the distance is kept in case it is disputed."""
    ride = lock_driver_ride(partner, ride_id)
    if ride.status == RideStatus.AT_STOP:
        return ride
    if ride.status not in (RideStatus.HEADING, RideStatus.ON_ROAD):
        raise wrong_moment()
    stop = _next_stop(ride)
    away = round(
        metres_between(
            float(latitude), float(longitude), float(stop.latitude), float(stop.longitude)
        )
    )
    if away > settings.SHARED_TRIPS_ARRIVAL_RADIUS_M:
        far = f"{away / 1000:.1f} km" if away >= _KM else f"{away} m"
        raise SharedTripError(
            "shared_not_at_stop",
            f"You're {far} from {stop.meeting_point}. Go closer, then try again.",
        )
    now = timezone.now()
    stop.arrived_at, stop.arrived_distance_m = now, away
    stop.save(update_fields=("arrived_at", "arrived_distance_m"))
    ride.current_stop = stop.position or 0
    ride.last_latitude, ride.last_longitude, ride.last_position_at = latitude, longitude, now
    move_ride(
        ride,
        RideStatus.AT_STOP,
        f"Arrived at {stop.town}",
        actor=partner.user,
        side=BookingSide.DRIVER,
        now=now,
    )
    ride.save()
    for booking in _waiting_at(load_bookings(ride), stop):
        booking.ride = ride
        notify.driver_arrived(booking)
    return ride


def _at_stop(ride: SharedRide) -> SharedStop:
    if ride.status != RideStatus.AT_STOP:
        raise wrong_moment()
    return live_stops(ride)[ride.current_stop]


@transaction.atomic
def board(
    *, partner: PartnerProfile, booking_id: UUID, pin: str, seats: int
) -> tuple[SharedBooking, str | None]:
    """Check the group's PIN and head count (D19). Returns (booking, refusal).

    A wrong PIN is counted and *returned*, never raised: raising would undo the count.
    """
    ride, booking = lock_booking(booking_id, ride__driver=partner)
    if booking.status == BookingStatus.ON_BOARD:
        return booking, None
    stop = _at_stop(ride)
    if booking.status != BookingStatus.BOOKED or booking.from_stop_id != stop.pk:
        raise wrong_moment("This passenger doesn't board here.")
    if _getting_off(load_bookings(ride), stop):
        raise SharedTripError(
            "shared_drop_first", "Drop off passengers here before boarding new ones."
        )
    if not 1 <= seats <= booking.seats:
        raise SharedTripError("shared_head_count", f"Choose from 1 to {booking.seats} people.")
    tries = booking.rules.pin_tries
    if booking.pin_attempts >= tries:
        return booking, PIN_LOCKED
    if not hmac.compare_digest(pin, boarding_pin(booking.pk)):
        booking.pin_attempts += 1
        booking.save(update_fields=("pin_attempts", "updated_at"))
        return booking, PIN_LOCKED if booking.pin_attempts >= tries else PIN_INVALID
    now = timezone.now()
    booking.boarded_seats, booking.boarded_at = seats, now
    move_booking(
        booking,
        BookingStatus.ON_BOARD,
        f"Boarded at {stop.town}: {seats} of {booking.seats}",
        actor=partner.user,
        side=BookingSide.DRIVER,
        now=now,
    )
    booking.save()
    return booking, None


@transaction.atomic
def unlock_pin(*, operator: Any, booking_id: UUID) -> SharedBooking:
    """Support has confirmed who the passenger is, so the driver may try the PIN again."""
    _, booking = lock_booking(booking_id)
    if booking.status != BookingStatus.BOOKED:
        raise wrong_moment()
    booking.pin_attempts = 0
    booking.save(update_fields=("pin_attempts", "updated_at"))
    move_booking(
        booking,
        booking.status,
        "Boarding PIN unlocked",
        actor=operator,
        side=BookingSide.OPERATIONS,
        now=timezone.now(),
    )
    return booking


@transaction.atomic
def mark_no_show(*, partner: PartnerProfile, booking_id: UUID) -> SharedBooking:
    """The group did not come. The driver is still paid, unless a dispute goes the other way."""
    ride, booking = lock_booking(booking_id, ride__driver=partner)
    if booking.status == BookingStatus.NO_SHOW:
        return booking
    stop = _at_stop(ride)
    if booking.status != BookingStatus.BOOKED or booking.from_stop_id != stop.pk:
        raise wrong_moment()
    now = timezone.now()
    allowed = no_show_from(ride, stop)
    if allowed is None or now < allowed:
        raise SharedTripError(
            "shared_wait_not_over", f"Wait {ride.rules.wait_minutes} minutes before a no-show."
        )
    booking.no_show_at = now
    move_booking(
        booking,
        BookingStatus.NO_SHOW,
        f"Did not come to {stop.town}",
        actor=partner.user,
        side=BookingSide.DRIVER,
        now=now,
    )
    booking.save()
    notify.no_show(booking)
    return booking


@transaction.atomic
def drop_off(*, partner: PartnerProfile, booking_id: UUID) -> SharedBooking:
    ride, booking = lock_booking(booking_id, ride__driver=partner)
    if booking.status == BookingStatus.DROPPED:
        return booking
    stop = _at_stop(ride)
    if booking.status != BookingStatus.ON_BOARD or booking.to_stop_id != stop.pk:
        raise wrong_moment("This passenger doesn't get off here.")
    now = timezone.now()
    booking.dropped_at = now
    move_booking(
        booking,
        BookingStatus.DROPPED,
        f"Dropped off at {stop.town}",
        actor=partner.user,
        side=BookingSide.DRIVER,
        now=now,
    )
    booking.save()
    return booking


@transaction.atomic
def leave_stop(*, partner: PartnerProfile, ride_id: UUID, from_stop: int) -> SharedRide:
    """Drive on: from the stop the car is at, or past the next one when nobody needs it.

    `from_stop` is the stop the driver sees on screen, so a double tap can't skip the one after.
    When nobody boarded and nobody is waiting further on, the ride simply ends (D19).
    """
    ride = lock_driver_ride(partner, ride_id)
    now = timezone.now()
    bookings = load_bookings(ride)
    stops = live_stops(ride)
    if ride.status == RideStatus.AT_STOP:
        stop = stops[ride.current_stop]
        if stop.position != from_stop:
            raise wrong_moment()
    elif ride.status == RideStatus.ON_ROAD:
        if ride.current_stop == from_stop:
            return ride
        stop = _next_stop(ride)
        if stop.position != from_stop:
            raise wrong_moment()
    else:
        raise wrong_moment()
    if stop.position == len(stops) - 1:
        raise wrong_moment("This is the last stop. Complete the trip here.")
    if _getting_off(bookings, stop):
        raise SharedTripError(
            "shared_still_getting_off", f"Drop off the passengers for {stop.town} first."
        )
    if _waiting_at(bookings, stop):
        raise SharedTripError(
            "shared_still_waiting", "Board each passenger here, or mark a no-show."
        )
    for booking in bookings:
        booking.ride = ride
        if booking.from_stop_id == stop.pk and close_unpaid(
            booking, "The car left the pickup", now=now
        ):
            notify.not_paid(booking)
    stop.left_at = now
    stop.save(update_fields=("left_at",))
    ride.current_stop = stop.position or 0
    if all(b.status not in (BookingStatus.ON_BOARD, BookingStatus.BOOKED) for b in bookings):
        _finish(ride, bookings, "Ended: nobody left to carry", actor=partner.user, now=now)
        return ride
    move_ride(
        ride,
        RideStatus.ON_ROAD,
        f"Left {stop.town}",
        actor=partner.user,
        side=BookingSide.DRIVER,
        now=now,
    )
    ride.save()
    return ride


@transaction.atomic
def complete(*, partner: PartnerProfile, ride_id: UUID) -> SharedRide:
    """Everyone is off at the last stop (D23)."""
    ride = lock_driver_ride(partner, ride_id)
    if ride.status == RideStatus.COMPLETED:
        return ride
    bookings = load_bookings(ride)
    stop = _at_stop(ride)
    if stop.position != len(live_stops(ride)) - 1:
        raise wrong_moment("There are more stops on this trip.")
    if any(b.status == BookingStatus.ON_BOARD for b in bookings):
        raise SharedTripError("shared_still_getting_off", "Drop off every passenger first.")
    _finish(ride, bookings, "Trip completed", actor=partner.user, now=timezone.now())
    return ride


def _finish(
    ride: SharedRide,
    bookings: Sequence[SharedBooking],
    event: str,
    *,
    actor: Any,
    now: datetime,
    side: str = BookingSide.DRIVER,
) -> None:
    """Close a locked ride and write what the driver earned."""
    ride.completed_at = now
    ride.last_latitude = ride.last_longitude = ride.last_heading = ride.last_position_at = None
    move_ride(ride, RideStatus.COMPLETED, event, actor=actor, side=side, now=now)
    ride.save()
    for booking in bookings:
        booking.ride = ride
        close_unpaid(booking, "The trip ended", now=now)
        write_earning(ride, booking, now=now)
        if booking.status == BookingStatus.DROPPED:
            notify.trip_completed(booking)
    logger.info("shared_ride_completed", extra={"ride_id": str(ride.pk)})


def earned_paise(booking: SharedBooking) -> int:
    """The driver's money for a booking: the fare of the seats used or missed, and what a late
    cancellation left. The platform fee is never part of it."""
    if booking.status in (BookingStatus.DROPPED, BookingStatus.NO_SHOW):
        return int(booking.seat_price_paise * booking.seats + booking.kept_fare_paise)
    if booking.status == BookingStatus.CANCELLED:
        return int(booking.kept_fare_paise)
    return 0


def earning_key(booking_id: UUID) -> str:
    return f"shared-earning:{booking_id}"


def write_earning(ride: SharedRide, booking: SharedBooking, *, now: datetime) -> None:
    """Credit the driver for one booking, once. Nothing is written when nothing was earned."""
    dispute = SharedDispute.objects.filter(booking=booking).first()
    paise = earned_paise(booking)
    if paise <= 0 or (dispute is not None and dispute.status == DisputeStatus.REFUNDED):
        return
    entry, created = PartnerLedgerEntry.objects.get_or_create(
        idempotency_key=earning_key(booking.pk),
        defaults={
            "partner_id": ride.driver_id,
            "kind": PartnerLedgerEntry.Kind.EARNING,
            "status": PartnerLedgerEntry.Status.AVAILABLE,
            "gross_paise": paise,
            "commission_paise": 0,
            "net_paise": paise,
            "clears_at": now + timedelta(hours=settings.SHARED_TRIPS_DISPUTE_HOURS),
            "calculation_snapshot": {
                "source": "shared_ride",
                "shared_ride_id": str(ride.pk),
                "shared_booking_id": str(booking.pk),
                "seats": booking.seats,
                "seat_price_paise": booking.seat_price_paise,
                "kept_fare_paise": booking.kept_fare_paise,
            },
        },
    )
    if created and dispute is not None and dispute.status == DisputeStatus.OPEN:
        # A no-show can be disputed while the car is still on the road.
        hold_ledger_entries(reason=DISPUTE_HOLD, source_id=str(dispute.pk), entry_ids=[entry.pk])


@transaction.atomic
def close_stale(ride_id: UUID, *, after: timedelta) -> bool:
    """A trip the driver forgot to finish. Whoever boarded had their ride; whoever never boarded
    gets their money back."""
    ride = lock_ride(ride_id)
    now = timezone.now()
    if ride.status not in MOVING_RIDE_STATUSES or ride.arrives_at + after > now:
        return False
    bookings = load_bookings(ride)
    for booking in bookings:
        booking.ride = ride
        if booking.status == BookingStatus.ON_BOARD:
            booking.dropped_at = now
            move_booking(
                booking,
                BookingStatus.DROPPED,
                "Closed automatically",
                actor=None,
                side=BookingSide.SYSTEM,
                now=now,
            )
            booking.save()
        elif booking.status == BookingStatus.BOOKED:
            refund_booking(booking, reason="shared_ride_cancelled")
            booking.cancelled_at, booking.cancelled_by = now, BookingSide.SYSTEM
            booking.kept_fare_paise = 0
            move_booking(
                booking,
                BookingStatus.CANCELLED,
                "Never picked up",
                actor=None,
                side=BookingSide.SYSTEM,
                now=now,
            )
            booking.save()
            notify.ride_cancelled(booking, by_operations=False)
    _finish(ride, bookings, "Closed automatically", actor=None, now=now, side=BookingSide.SYSTEM)
    return True

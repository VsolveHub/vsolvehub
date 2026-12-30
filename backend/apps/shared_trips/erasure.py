"""What deleting an account does to shared trips.

Bookings, fares and disputes stay, as they do for every other booking, because tax and consumer
law need them and the other person has their own copy. Names, phone numbers, messages, ID photos
and the car go.
"""

from typing import Any, Final

from django.db.models import Q
from django.utils import timezone

from apps.identity.hashing import keyed_hash
from apps.shared_trips.ids import erase_id_checks
from apps.shared_trips.models import (
    LIVE_BOOKING_STATUSES,
    BookingSide,
    DisputeStatus,
    RiderIdCheck,
    RiderIdPhoto,
    RideStatus,
    SharedAlert,
    SharedBlock,
    SharedBooking,
    SharedCar,
    SharedDispute,
    SharedMessage,
    SharedPassenger,
    SharedRating,
    SharedReport,
    SharedRide,
    SharedSavedRoute,
    SharedSos,
    SharedSuspension,
)

__all__ = [
    "erase_driver",
    "erase_rider",
    "move_people",
    "open_count",
    "remember_suspension",
]

ERASED: Final = "Deleted"


def open_count(user: Any, *, as_rider: bool, as_driver: bool) -> int:
    """Seats, rides and disputes that must finish before the account can go."""
    total = 0
    if as_rider:
        total += SharedBooking.objects.filter(rider=user, status__in=LIVE_BOOKING_STATUSES).count()
        total += SharedDispute.objects.filter(
            booking__rider=user, status=DisputeStatus.OPEN
        ).count()
    if as_driver:
        total += (
            SharedRide.objects.filter(driver__user=user)
            .exclude(status__in=(RideStatus.COMPLETED, RideStatus.CANCELLED))
            .count()
        )
        total += SharedDispute.objects.filter(
            booking__ride__driver__user=user, status=DisputeStatus.OPEN
        ).count()
    return total


def erase_rider(user: Any) -> None:
    erase_id_checks(user)
    SharedSavedRoute.objects.filter(user=user).delete()
    SharedAlert.objects.filter(user=user).delete()
    bookings = SharedBooking.objects.filter(rider=user)
    SharedPassenger.objects.filter(booking__in=bookings).update(name=ERASED)
    SharedMessage.objects.filter(booking__in=bookings, sender=user).update(body=ERASED)
    SharedRating.objects.filter(booking__in=bookings, side=BookingSide.RIDER).update(comment="")
    SharedSos.objects.filter(booking__in=bookings, raised_by=user).update(
        latitude=None, longitude=None
    )
    bookings.update(traveller_phone="", updated_at=timezone.now())


def erase_driver(partner: Any) -> None:
    rides = SharedRide.objects.filter(driver=partner)
    SharedCar.objects.filter(partner=partner).delete()
    SharedMessage.objects.filter(booking__ride__in=rides, sender=partner.user).update(body=ERASED)
    SharedRating.objects.filter(booking__ride__in=rides, side=BookingSide.DRIVER).update(comment="")
    SharedSos.objects.filter(ride__in=rides, raised_by=partner.user).update(
        latitude=None, longitude=None
    )
    rides.update(
        meeting_note="",
        car_registration=ERASED,
        last_latitude=None,
        last_longitude=None,
        last_heading=None,
        last_position_at=None,
        updated_at=timezone.now(),
    )


def move_people(user: Any, archive: Any, *, as_rider: bool) -> None:
    """The person keeps their other account: what this one wrote moves to the archive user.

    Call it before the rider or the partner profile itself moves; rows are found by their owner.
    """
    if as_rider:
        bookings = SharedBooking.objects.filter(rider=user)
        mine, theirs = BookingSide.RIDER, BookingSide.DRIVER
        RiderIdCheck.objects.filter(user=user).update(user=archive)
        RiderIdPhoto.objects.filter(user=user).update(user=archive)
    else:
        bookings = SharedBooking.objects.filter(ride__driver__user=user)
        mine, theirs = BookingSide.DRIVER, BookingSide.RIDER
    SharedMessage.objects.filter(booking__in=bookings, sender=user).update(sender=archive)
    sos = Q(booking__in=bookings) if as_rider else Q(ride__driver__user=user)
    SharedSos.objects.filter(sos, raised_by=user).update(raised_by=archive)
    reports = SharedReport.objects.filter(booking__in=bookings)
    reports.filter(reported_by=user, by_side=mine).update(reported_by=archive)
    reports.filter(about=user, by_side=theirs).update(about=archive)


def remember_suspension(user: Any) -> None:
    """The login is going. Deleting an account must not undo a block: keep the number's hash."""
    SharedSuspension.objects.filter(user=user, lifted_at__isnull=True).update(
        phone_hash=keyed_hash(user.phone_number)
    )
    SharedBlock.objects.filter(blocker=user).delete()

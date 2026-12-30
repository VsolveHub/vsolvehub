"""Locks, history rows and codes shared by every shared ride command.

Lock order is always the ride first, then its bookings, so two commands can never wait for each
other. Everything that can change who sits where takes the ride's lock.
"""

import hashlib
import hmac
import secrets
from datetime import datetime
from typing import Any
from uuid import UUID

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from rest_framework.exceptions import NotFound

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services.refunds import request_standalone_refund
from apps.partners.models import PartnerProfile
from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import (
    BookingSide,
    BookingStatus,
    SharedBooking,
    SharedRide,
    SharedTransition,
)

__all__ = [
    "REFUND_RETRY",
    "boarding_pin",
    "load_bookings",
    "lock_booking",
    "lock_driver_ride",
    "lock_ride",
    "move_booking",
    "move_ride",
    "new_code",
    "pin_fingerprint",
    "refund_booking",
    "wrong_moment",
]

_CODE_TRIES = 20
#: Starts the key of a refund sent again; the failed refund's id follows.
REFUND_RETRY = "shared-refund-retry:"


def new_code(prefix: str, model: Any) -> str:
    """A short number people can read out. The unique constraint decides the rare race."""
    for _ in range(_CODE_TRIES):
        code = f"{prefix}{secrets.randbelow(900_000) + 100_000}"
        if not model.objects.filter(code=code).exists():
            return code
    raise RuntimeError(f"No free {prefix} code found.")


def _secret() -> bytes:
    secret = str(settings.RIDES_OTP_SECRET)
    if not secret:
        raise ImproperlyConfigured("RIDES_OTP_SECRET is not set, so nobody can board.")
    return secret.encode()


def boarding_pin(booking_id: UUID) -> str:
    """The booking's 4-digit PIN: worked out from its id, never stored, never logged."""
    message = f"shared.boarding-pin.v1:{booking_id}".encode()
    digest = hmac.new(_secret(), message, hashlib.sha256).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 10_000:04d}"


def pin_fingerprint(booking_id: UUID, pin: str) -> str:
    """What the idempotency record keeps of a typed PIN, so the table can't be searched for it."""
    message = f"shared.boarding-pin-attempt.v1:{booking_id}:{pin}".encode()
    return hmac.new(_secret(), message, hashlib.sha256).hexdigest()


def wrong_moment(message: str = "This changed a moment ago. Refresh and try again.") -> Exception:
    return SharedTripError("shared_wrong_moment", message)


def lock_ride(ride_id: Any) -> SharedRide:
    ride = SharedRide.objects.select_for_update().filter(pk=ride_id).first()
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    return ride


def lock_driver_ride(partner: PartnerProfile, ride_id: Any) -> SharedRide:
    """The driver's own ride, locked. Somebody else's is not found, so ids can't be probed."""
    ride = SharedRide.objects.select_for_update().filter(pk=ride_id, driver=partner).first()
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    return ride


def lock_booking(booking_id: Any, **owner: Any) -> tuple[SharedRide, SharedBooking]:
    """A booking and its ride, both locked, ride first. `owner` limits whose it may be."""
    found = SharedBooking.objects.filter(pk=booking_id, **owner).values_list("ride_id", flat=True)
    ride_id = found.first()
    if ride_id is None:
        raise NotFound("We couldn't find this booking.")
    ride = lock_ride(ride_id)
    booking = (
        SharedBooking.objects.select_for_update(of=("self",))
        .select_related("from_stop", "to_stop", "rider", "rules")
        .get(pk=booking_id)
    )
    booking.ride = ride
    return ride, booking


def load_bookings(ride: SharedRide) -> list[SharedBooking]:
    """Every booking on a locked ride, locked too."""
    return list(
        SharedBooking.objects.select_for_update(of=("self",))
        .filter(ride=ride)
        .select_related("from_stop", "to_stop", "rider", "rules")
        .order_by("created_at", "id")
    )


def move_ride(
    ride: SharedRide,
    to_status: str,
    event: str,
    *,
    actor: Any,
    side: str,
    now: datetime,
) -> None:
    """Record the change and set it. The caller saves the ride."""
    SharedTransition.objects.create(
        ride=ride,
        from_status="" if ride._state.adding else ride.status,
        to_status=to_status,
        event=event,
        actor=actor,
        side=side,
        at=now,
    )
    ride.status = to_status


def move_booking(
    booking: SharedBooking,
    to_status: str,
    event: str,
    *,
    actor: Any,
    side: str,
    now: datetime,
    first: bool = False,
) -> None:
    SharedTransition.objects.create(
        ride_id=booking.ride_id,
        booking=booking,
        from_status="" if first else booking.status,
        to_status=to_status,
        event=event,
        actor=actor,
        side=side,
        at=now,
    )
    booking.status = to_status


def refund_booking(
    booking: SharedBooking,
    *,
    reason: str,
    fare_paise: int | None = None,
    keep_paise: int = 0,
    actor: Any = None,
) -> Refund | None:
    """Send money back. `fare_paise=None` returns everything the payment still holds, the platform
    fee included, except `keep_paise`. A part of the fare alone always goes back as cash: discounts
    only ever come off the fee."""
    if booking.payment_attempt_id is None or booking.paid_at is None:
        return None
    attempt = PaymentAttempt.objects.get(pk=booking.payment_attempt_id)
    returned = sum(
        attempt.refunds.exclude(status=Refund.Status.FAILED).values_list("amount_paise", flat=True)
    )
    left = attempt.amount_paise - returned
    amount = left - keep_paise if fare_paise is None else min(fare_paise, left)
    if amount <= 0:
        return None
    number = attempt.refunds.count() + 1
    return request_standalone_refund(
        payment_attempt_id=attempt.pk,
        amount_paise=amount,
        reason_code=reason,
        idempotency_key=f"{reason}:{booking.pk}:{number}",
        requested_by_id=actor.pk if actor is not None else None,
        deposit_only=fare_paise is not None and amount < left,
    )


#: Bookings that end without having been paid for.
UNPAID_ENDINGS = {
    BookingStatus.REQUESTED: BookingStatus.EXPIRED,
    BookingStatus.TO_PAY: BookingStatus.RELEASED,
}


def close_unpaid(booking: SharedBooking, event: str, *, now: datetime) -> bool:
    """A request or an unpaid hold that can no longer turn into a booking."""
    ending = UNPAID_ENDINGS.get(BookingStatus(booking.status))
    if ending is None:
        return False
    move_booking(booking, ending, event, actor=None, side=BookingSide.SYSTEM, now=now)
    booking.save(update_fields=("status", "updated_at"))
    return True

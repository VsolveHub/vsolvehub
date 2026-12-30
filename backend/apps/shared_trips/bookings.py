"""Reserving seats: request or hold, pay, and giving seats back."""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.capture import (
    _request_automatic_refund,
    complete_if_nothing_to_pay,
)
from apps.commerce.services.customer_payments import (
    NO_FUNDING,
    OPEN_ATTEMPT_STATUSES,
    FundingRequest,
    ReferenceKind,
)
from apps.commerce.services.payments import initiate_standalone_payment_attempt
from apps.partners.models import PartnerProfile
from apps.shared_trips import notify
from apps.shared_trips.access import require_active, require_open
from apps.shared_trips.base import (
    close_unpaid,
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
    LIVE_BOOKING_STATUSES,
    BookingSide,
    BookingStatus,
    RideStatus,
    SharedBlock,
    SharedBooking,
    SharedChange,
    SharedPassenger,
    SharedRide,
    SharedStop,
)
from apps.shared_trips.rules import (
    RefundWindow,
    booking_seats_left,
    can_drop_at,
    can_pick_up_at,
    live_stops,
    refund_window,
    refunded_fare_paise,
    seats_left,
)

__all__ = [
    "PassengerDetails",
    "RefundPreview",
    "accept_change",
    "answer_request",
    "are_blocked",
    "bookable_until",
    "cancel_seats",
    "complete_payment",
    "lapse_due",
    "preview_cancel",
    "reserve",
    "start_payment",
    "withdraw",
]

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class PassengerDetails:
    name: str
    is_child: bool = False
    luggage: str = SharedPassenger.Luggage.CABIN


def are_blocked(first_id: Any, second_id: Any) -> bool:
    return SharedBlock.objects.filter(
        Q(blocker_id=first_id, blocked_id=second_id) | Q(blocker_id=second_id, blocked_id=first_id)
    ).exists()


def bookable_until(stop: SharedStop) -> datetime:
    return stop.planned_at - timedelta(minutes=settings.SHARED_TRIPS_MIN_NOTICE_MINUTES)


def _still_bookable(ride: SharedRide, pickup: SharedStop, now: datetime) -> bool:
    """The car has not left this pickup, and there is time to get there. A ride that should have
    started and hasn't is not offered to anyone new."""
    if ride.status in ENDED_RIDE_STATUSES or pickup.left_at is not None:
        return False
    if ride.status == RideStatus.OPEN and ride.departs_at <= now:
        return False
    return now < bookable_until(pickup)


def _room(ride: SharedRide, bookings: Sequence[SharedBooking], booking: SharedBooking) -> int:
    others = [other for other in bookings if other.pk != booking.pk]
    return booking_seats_left(seats_left(ride, others), booking.from_stop, booking.to_stop)


def _not_enough_seats(left: int) -> SharedTripError:
    text = {0: "These seats were just taken.", 1: "Only 1 seat is left."}.get(
        left, f"Only {left} seats are left."
    )
    return SharedTripError("shared_not_enough_seats", text)


def _check_group(ride: SharedRide, passengers: Sequence[PassengerDetails], women: bool) -> None:
    if not passengers:
        raise SharedTripError("shared_passengers_needed", "Add at least one passenger.")
    if all(passenger.is_child for passenger in passengers):
        raise SharedTripError(
            "shared_adult_needed", "Under-18s must travel with an adult. Add an adult to continue."
        )
    if not ride.large_bags and any(
        passenger.luggage == SharedPassenger.Luggage.LARGE for passenger in passengers
    ):
        raise SharedTripError("shared_no_large_bags", "This car has no room for large bags.")
    if ride.women_only and not women:
        raise SharedTripError(
            "shared_women_only", "This ride is for women only. Confirm that every passenger is."
        )


@transaction.atomic
def reserve(
    *,
    rider: Any,
    ride_id: UUID,
    from_stop_id: UUID,
    to_stop_id: UUID,
    passengers: Sequence[PassengerDetails],
    seat_price_paise: int,
    women_confirmed: bool = False,
    traveller_phone: str = "",
) -> SharedBooking:
    """Hold seats to pay for now (instant), or ask the driver (by request).

    `seat_price_paise` is the fare the passenger was shown, so they can never pay a different one.
    """
    require_open(rider)
    require_active(rider)
    ride = lock_ride(ride_id)
    if ride.driver.user_id == rider.pk:
        raise SharedTripError("shared_own_ride", "This is your own ride.")
    if are_blocked(rider.pk, ride.driver.user_id):
        raise NotFound("We couldn't find this ride.")
    now = timezone.now()
    stops = {stop.pk: stop for stop in live_stops(ride)}
    start, end = stops.get(from_stop_id), stops.get(to_stop_id)
    if (
        start is None
        or end is None
        or (start.position or 0) >= (end.position or 0)
        or not can_pick_up_at(start, last=len(stops) - 1)
        or not can_drop_at(end)
    ):
        raise SharedTripError(
            "shared_stops_changed", "The driver changed the stops. Look at the ride again."
        )
    if not _still_bookable(ride, start, now):
        raise SharedTripError("shared_ride_left", "This ride can't be booked any more.")
    _check_group(ride, passengers, women_confirmed)
    if end.price_paise - start.price_paise != seat_price_paise:
        raise SharedTripError("shared_price_changed", "The fare changed. Look at the ride again.")

    bookings = load_bookings(ride)
    mine = next(
        (b for b in bookings if b.rider_id == rider.pk and b.status in LIVE_BOOKING_STATUSES), None
    )
    if mine is not None:
        raise SharedTripError(
            "shared_already_booked", "You already have a booking on this ride. See Your bookings."
        )
    seats = len(passengers)
    left = booking_seats_left(seats_left(ride, bookings), start, end)
    if left < seats:
        raise _not_enough_seats(left)

    rules = ride.rules
    booking = SharedBooking(
        code=new_code("OS", SharedBooking),
        ride=ride,
        rider=rider,
        rules=rules,
        from_stop=start,
        to_stop=end,
        seats=seats,
        seats_at_start=seats,
        seat_price_paise=seat_price_paise,
        platform_fee_paise=rules.platform_fee_paise,
        traveller_phone=traveller_phone,
    )
    latest = bookable_until(start)
    if ride.instant:
        booking.status = BookingStatus.TO_PAY
        booking.pay_by = now + timedelta(minutes=rules.payment_minutes)
        event = "Seats held for payment"
    else:
        booking.status = BookingStatus.REQUESTED
        booking.reply_by = min(now + timedelta(minutes=rules.reply_minutes), latest)
        event = "Seats requested"
    booking.save()
    SharedPassenger.objects.bulk_create(
        [
            SharedPassenger(
                booking=booking,
                position=index,
                name=" ".join(passenger.name.split()),
                is_child=passenger.is_child,
                luggage=passenger.luggage,
            )
            for index, passenger in enumerate(passengers)
        ]
    )
    move_booking(
        booking,
        booking.status,
        event,
        actor=rider,
        side=BookingSide.RIDER,
        now=now,
        first=True,
    )
    if booking.status == BookingStatus.REQUESTED:
        notify.request_received(booking)
    return booking


# Requests -------------------------------------------------------------------------------------


@transaction.atomic
def answer_request(
    *, partner: PartnerProfile, booking_id: UUID, approve: bool, reason: str = ""
) -> SharedBooking:
    """The driver approves or declines (D16). Approving holds the seats until they are paid for."""
    ride, booking = lock_booking(booking_id, ride__driver=partner)
    if approve and booking.status in (BookingStatus.TO_PAY, BookingStatus.BOOKED):
        return booking
    if not approve and booking.status == BookingStatus.DECLINED:
        return booking
    now = timezone.now()
    if booking.status != BookingStatus.REQUESTED:
        raise wrong_moment("This request is closed.")
    if booking.reply_by is not None and booking.reply_by <= now:
        raise wrong_moment("The time to reply has passed.")
    if approve:
        if not _still_bookable(ride, booking.from_stop, now):
            raise wrong_moment("This pickup is too close now, so the request can't be approved.")
        left = _room(ride, load_bookings(ride), booking)
        if left < booking.seats:
            raise _not_enough_seats(left)
        booking.pay_by = now + timedelta(minutes=booking.rules.payment_minutes)
    else:
        booking.decline_reason = reason.strip()[:120]
    move_booking(
        booking,
        BookingStatus.TO_PAY if approve else BookingStatus.DECLINED,
        "Request approved" if approve else "Request declined",
        actor=partner.user,
        side=BookingSide.DRIVER,
        now=now,
    )
    booking.save()
    notify.request_answered(booking, approved=approve)
    return booking


@transaction.atomic
def withdraw(*, rider: Any, booking_id: UUID) -> SharedBooking:
    """The passenger drops a request, or a hold they have not paid for."""
    _, booking = lock_booking(booking_id, rider=rider)
    if booking.status == BookingStatus.WITHDRAWN:
        return booking
    if booking.status not in (BookingStatus.REQUESTED, BookingStatus.TO_PAY):
        raise wrong_moment("This booking can't be withdrawn any more.")
    move_booking(
        booking,
        BookingStatus.WITHDRAWN,
        "Withdrawn by the passenger",
        actor=rider,
        side=BookingSide.RIDER,
        now=timezone.now(),
    )
    booking.save(update_fields=("status", "updated_at"))
    return booking


# Paying ---------------------------------------------------------------------------------------


@transaction.atomic
def start_payment(
    *, rider: Any, booking_id: UUID, funding: FundingRequest = NO_FUNDING
) -> PaymentAttempt:
    """The payment for held seats: the one already open, or a new one after a failed try."""
    _, booking = lock_booking(booking_id, rider=rider)
    now = timezone.now()
    if booking.status != BookingStatus.TO_PAY:
        raise SharedTripError("shared_nothing_to_pay", "There is nothing to pay on this booking.")
    if booking.pay_by is None or booking.pay_by <= now:
        raise SharedTripError(
            "shared_hold_over", "The time to pay is over, so the seats were released."
        )
    current = booking.payment_attempt
    if current is not None and current.status in OPEN_ATTEMPT_STATUSES:
        return current
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.SHARED_TRIP,
        amount_paise=booking.total_paise,
        idempotency_key=f"shared-trip:{booking.pk}:{uuid4().hex[:12]}",
        expires_at=booking.pay_by,
        customer=rider,
        reference=(ReferenceKind.SHARED_TRIP, booking.pk),
        funding_request=funding,
    )
    booking.payment_attempt = attempt
    booking.save(update_fields=("payment_attempt", "updated_at"))
    if complete_if_nothing_to_pay(attempt=attempt):
        attempt.refresh_from_db()
    return attempt


@transaction.atomic
def complete_payment(*, payment_attempt_id: UUID) -> bool:
    """The money arrived. Safe to run twice.

    Normally the held seats become a booking. If the hold ended first, the passenger still gets the
    seats when they are free; otherwise every rupee goes back.

    Always True: money it cannot use is sent back here, with its own reason.
    """
    attempt = PaymentAttempt.objects.get(pk=payment_attempt_id)
    ride, booking = lock_booking(UUID(attempt.idempotency_key.split(":")[1]))
    if booking.paid_at is not None:
        if booking.payment_attempt_id != attempt.pk:
            _request_automatic_refund(attempt=attempt, reason_code="shared_trip_paid_twice")
        return True
    if booking.status == BookingStatus.SOLD_OUT:
        _request_automatic_refund(attempt=attempt, reason_code="shared_trip_sold_out")
        return True
    now = timezone.now()
    booking.payment_attempt = attempt
    late = booking.status == BookingStatus.RELEASED
    fits = booking.status == BookingStatus.TO_PAY or (
        late
        and _still_bookable(ride, booking.from_stop, now)
        and _room(ride, load_bookings(ride), booking) >= booking.seats
        and not SharedBooking.objects.filter(
            ride=ride, rider_id=booking.rider_id, status__in=LIVE_BOOKING_STATUSES
        ).exists()
    )
    if fits:
        booking.paid_at = now
        move_booking(
            booking,
            BookingStatus.BOOKED,
            "Paid and booked",
            actor=None,
            side=BookingSide.SYSTEM,
            now=now,
        )
        booking.save()
        notify.booked(booking)
        return True
    if late:
        move_booking(
            booking,
            BookingStatus.SOLD_OUT,
            "Paid after the seats were gone",
            actor=None,
            side=BookingSide.SYSTEM,
            now=now,
        )
    booking.save()
    _request_automatic_refund(attempt=attempt, reason_code="shared_trip_sold_out")
    notify.paid_after_sold(booking)
    return True


# Giving seats back ----------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class RefundPreview:
    window: RefundWindow
    fare_refund_paise: int
    fee_refunded: bool
    #: What reaches the passenger: never more than they paid in money.
    refund_paise: int
    all_seats: bool


def _open_change(booking: SharedBooking) -> SharedChange | None:
    return booking.changes.filter(status=SharedChange.Status.WAITING).first()


def _money_paid(attempt: PaymentAttempt | None) -> int:
    """The charge less what a coupon and V Coins covered."""
    if attempt is None:
        return 0
    return int(attempt.amount_paise - attempt.coupon_discount_paise - attempt.coin_discount_paise)


def preview_cancel(booking: SharedBooking, seats: int, *, now: datetime) -> RefundPreview:
    """What giving up `seats` returns right now. The cancel command uses the same answer."""
    all_seats = seats >= booking.seats
    fare = booking.seat_price_paise * seats
    if all_seats and _open_change(booking) is not None:
        # The driver changed the pickup, so leaving costs nothing.
        window = RefundWindow.FULL
        fee_back = True
    else:
        window = refund_window(booking.rules, pickup_at=booking.from_stop.planned_at, now=now)
        fee_back = all_seats and window == RefundWindow.FULL
    fare_back = refunded_fare_paise(booking.rules, window, fare)
    fee_paid = max(0, _money_paid(booking.payment_attempt) - booking.fare_paise)
    return RefundPreview(
        window=window,
        fare_refund_paise=fare_back,
        fee_refunded=fee_back,
        refund_paise=fare_back + (fee_paid if fee_back else 0),
        all_seats=all_seats,
    )


@transaction.atomic
def cancel_seats(
    *, rider: Any, booking_id: UUID, passengers: Sequence[int], reason: str = ""
) -> SharedBooking:
    """Give up some or all seats (C22). `passengers` are their positions on the booking."""
    _, booking = lock_booking(booking_id, rider=rider)
    if booking.status == BookingStatus.CANCELLED:
        return booking
    if booking.status != BookingStatus.BOOKED:
        raise wrong_moment("This booking can't be cancelled any more.")
    staying = {p.position: p for p in booking.passengers.filter(cancelled_at__isnull=True)}
    leaving = [staying.pop(position) for position in set(passengers) if position in staying]
    if not leaving:
        raise SharedTripError("shared_choose_seats", "Choose which seats to cancel.")
    if staying and all(passenger.is_child for passenger in staying.values()):
        raise SharedTripError(
            "shared_adult_needed", "Under-18s can't travel alone. Cancel their seats too."
        )
    now = timezone.now()
    count = len(leaving)
    preview = preview_cancel(booking, count, now=now)
    SharedPassenger.objects.filter(pk__in=[p.pk for p in leaving]).update(cancelled_at=now)
    if preview.fee_refunded and booking.kept_fare_paise == 0:
        refund_booking(booking, reason="shared_seats_cancelled")
    elif preview.fee_refunded:
        # An earlier late cancellation keeps its share; the rest of the payment goes back.
        refund_booking(booking, reason="shared_seats_cancelled", keep_paise=booking.kept_fare_paise)
    elif preview.fare_refund_paise > 0:
        refund_booking(
            booking, reason="shared_seats_cancelled", fare_paise=preview.fare_refund_paise
        )
    booking.kept_fare_paise += booking.seat_price_paise * count - preview.fare_refund_paise
    booking.seats -= count
    text = "All seats cancelled" if not staying else f"{count} of {count + len(staying)} cancelled"
    move_booking(
        booking,
        BookingStatus.CANCELLED if not staying else booking.status,
        text,
        actor=rider,
        side=BookingSide.RIDER,
        now=now,
    )
    if not staying:
        booking.cancelled_at, booking.cancelled_by = now, BookingSide.RIDER
        booking.cancel_reason = reason.strip()[:240]
        booking.changes.filter(status=SharedChange.Status.WAITING).update(
            status=SharedChange.Status.CANCELLED, answered_at=now
        )
    booking.save()
    notify.booking_cancelled(booking, seats=count, at=now)
    return booking


@transaction.atomic
def accept_change(*, rider: Any, booking_id: UUID) -> SharedBooking:
    _, booking = lock_booking(booking_id, rider=rider)
    booking.changes.filter(status=SharedChange.Status.WAITING).update(
        status=SharedChange.Status.ACCEPTED, answered_at=timezone.now()
    )
    return booking


# Time limits ----------------------------------------------------------------------------------


def lapse_due() -> int:
    """Close requests nobody answered and holds nobody paid for."""
    now = timezone.now()
    due = SharedBooking.objects.filter(
        Q(status=BookingStatus.REQUESTED, reply_by__lte=now)
        | Q(status=BookingStatus.TO_PAY, pay_by__lte=now)
    ).values_list("pk", flat=True)
    done = 0
    for booking_id in list(due):
        try:
            done += _lapse(booking_id)
        except Exception:
            logger.exception("shared_lapse_failed", extra={"booking_id": str(booking_id)})
    return done


@transaction.atomic
def _lapse(booking_id: UUID) -> int:
    _, booking = lock_booking(booking_id)
    now = timezone.now()
    asked = booking.status == BookingStatus.REQUESTED
    limit = booking.reply_by if asked else booking.pay_by
    if limit is None or limit > now:
        return 0
    if not close_unpaid(booking, "No reply in time" if asked else "Not paid in time", now=now):
        return 0
    if asked:
        notify.request_missed(booking)
    else:
        notify.not_paid(booking)
    return 1

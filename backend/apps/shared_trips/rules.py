"""The arithmetic of a shared ride: seats on each part, fares and refunds. No writes."""

from collections.abc import Iterable, Sequence
from datetime import datetime
from enum import StrEnum

from apps.shared_trips.models import (
    SEAT_HOLDING_STATUSES,
    SharedBooking,
    SharedRide,
    SharedStop,
    SharedTripRules,
    StopUse,
)

__all__ = [
    "RefundWindow",
    "booking_seats_left",
    "can_drop_at",
    "can_pick_up_at",
    "live_stops",
    "maximum_fare_paise",
    "refund_window",
    "refunded_fare_paise",
    "seats_left",
    "seats_taken",
    "suggested_fare_paise",
]

#: Fares are suggested and limited in steps of ₹10, the way people pay.
_STEP_PAISE = 1000


def live_stops(ride: SharedRide) -> list[SharedStop]:
    """The ride's stops in order. A stop the driver removed keeps its row but has no position."""
    return sorted(
        (stop for stop in ride.stops.all() if stop.position is not None),
        key=lambda stop: stop.position or 0,
    )


def can_pick_up_at(stop: SharedStop, *, last: int) -> bool:
    return stop.position != last and stop.use != StopUse.DROP


def can_drop_at(stop: SharedStop) -> bool:
    return stop.position != 0 and stop.use != StopUse.PICKUP


# Seats ----------------------------------------------------------------------------------------


def seats_taken(bookings: Iterable[SharedBooking], parts: int) -> list[int]:
    """Seats taken on each part of the route: part `k` runs from stop `k` to stop `k + 1`.

    Bookings need `from_stop` and `to_stop` loaded. A no-show keeps the seat they paid for.
    """
    taken = [0] * parts
    for booking in bookings:
        if booking.status not in SEAT_HOLDING_STATUSES:
            continue
        for part in range(booking.from_stop.position or 0, booking.to_stop.position or 0):
            taken[part] += booking.seats
    return taken


def seats_left(ride: SharedRide, bookings: Iterable[SharedBooking]) -> list[int]:
    parts = len(live_stops(ride)) - 1
    return [max(0, ride.seats_offered - taken) for taken in seats_taken(bookings, parts)]


def booking_seats_left(left: Sequence[int], start: SharedStop, end: SharedStop) -> int:
    """The most seats someone can take from `start` to `end`: the fullest part decides."""
    return min(left[start.position or 0 : end.position or 0], default=0)


# Fares ----------------------------------------------------------------------------------------


def suggested_fare_paise(rules: SharedTripRules, distance_m: int) -> int:
    """The cost-sharing price per seat, to the nearest ₹10 and never below it."""
    paise = distance_m * rules.fare_per_km_paise / 1000
    return max(_STEP_PAISE, round(paise / _STEP_PAISE) * _STEP_PAISE)


def maximum_fare_paise(rules: SharedTripRules, distance_m: int) -> int:
    """The most a driver may ask per seat for this distance."""
    suggested = suggested_fare_paise(rules, distance_m)
    paise = suggested * (100 + rules.max_over_percent) / 100
    return max(suggested, round(paise / _STEP_PAISE) * _STEP_PAISE)


# Refunds --------------------------------------------------------------------------------------


class RefundWindow(StrEnum):
    FULL = "FULL"
    PART = "PART"
    NONE = "NONE"


def refund_window(rules: SharedTripRules, *, pickup_at: datetime, now: datetime) -> RefundWindow:
    hours = (pickup_at - now).total_seconds() / 3600
    if hours > rules.full_refund_hours:
        return RefundWindow.FULL
    if hours >= rules.no_refund_hours:
        return RefundWindow.PART
    return RefundWindow.NONE


def refunded_fare_paise(rules: SharedTripRules, window: RefundWindow, fare_paise: int) -> int:
    if window == RefundWindow.FULL:
        return fare_paise
    if window == RefundWindow.PART:
        return fare_paise * rules.partial_refund_percent // 100
    return 0

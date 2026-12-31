"""What the Operations console reads about shared trips. No writes."""

from datetime import date
from typing import Any

from django.db.models import Count, Exists, IntegerField, OuterRef, Q, QuerySet, Subquery
from django.db.models.functions import Coalesce

from apps.commerce.models import PaymentAttempt, Refund
from apps.shared_trips.models import (
    BookingSide,
    BookingStatus,
    RideStatus,
    SharedBooking,
    SharedCar,
    SharedDispute,
    SharedReport,
    SharedRide,
    SharedRoute,
    SharedStop,
    SharedSuspension,
)
from apps.shared_trips.selectors import box, day_bounds

__all__ = [
    "block_effect",
    "blocked",
    "disputes",
    "money_held_paise",
    "no_shows",
    "refund_if_cancelled_paise",
    "refunds",
    "reports",
    "ride_details",
    "rides",
    "rides_on_route",
    "side_of",
]

_TRAVELLING = (BookingStatus.BOOKED, BookingStatus.ON_BOARD)


def _loaded(rows: QuerySet[SharedRide]) -> QuerySet[SharedRide]:
    return rows.select_related("driver__user", "rules").prefetch_related(
        "stops", "bookings__from_stop", "bookings__to_stop"
    )


def rides_on_route(rows: QuerySet[SharedRide], route: SharedRoute) -> QuerySet[SharedRide]:
    """Rides whose first and last stops are this route's ends, either way round."""
    towns = list(route.stops.all())
    if not towns:
        return rows.none()
    stops = SharedStop.objects.filter(ride=OuterRef("pk"), position__isnull=False)
    first = stops.filter(position=0)
    # One level further in, so the inner query has to look at this stop's ride, not at `pk`.
    along = SharedStop.objects.filter(ride=OuterRef("ride"), position__isnull=False)
    final = stops.filter(position=Subquery(along.order_by("-position").values("position")[:1]))

    def runs(a: Any, b: Any) -> Q:
        return Q(Exists(first.filter(box("", a.latitude, a.longitude)))) & Q(
            Exists(final.filter(box("", b.latitude, b.longitude)))
        )

    return rows.filter(runs(towns[0], towns[-1]) | runs(towns[-1], towns[0]))


def rides(*, leaving_on: date | None, route: SharedRoute | None) -> QuerySet[SharedRide]:
    rows = SharedRide.objects.all()
    if leaving_on is not None:
        first, last = day_bounds(leaving_on)
        rows = rows.filter(departs_at__gte=first, departs_at__lt=last)
    if route is not None:
        rows = rides_on_route(rows, route)
    return _loaded(rows)


def ride_details() -> QuerySet[SharedRide]:
    return _loaded(SharedRide.objects.all()).prefetch_related(
        "bookings__rider",
        "bookings__passengers",
        "bookings__payment_attempt__refunds",
        "transitions__actor",
        "transitions__booking__rider",
        "sos_events__raised_by",
    )


_PEOPLE = ("booking__rider", "booking__ride__driver__user", "booking__from_stop")


def disputes() -> QuerySet[SharedDispute]:
    return SharedDispute.objects.select_related(
        *_PEOPLE,
        "booking__to_stop",
        "booking__ride__rules",
        "booking__payment_attempt",
        "decided_by",
    ).prefetch_related("booking__messages", "booking__payment_attempt__refunds")


def money_held_paise(dispute: SharedDispute) -> int:
    booking = dispute.booking
    return int(booking.seat_price_paise * booking.seats + booking.kept_fare_paise)


def no_shows() -> QuerySet[SharedBooking]:
    """Passengers marked absent, and anyone who says the pickup was missed."""
    return (
        SharedBooking.objects.filter(
            Q(status=BookingStatus.NO_SHOW) | Q(dispute__kind=SharedReport.Kind.MISSED_PICKUP)
        )
        .select_related("rider", "ride__driver", "from_stop", "to_stop", "dispute")
        .prefetch_related("ride__stops")
    )


def refunds() -> QuerySet[Refund]:
    booking = SharedBooking.objects.filter(payment_attempt=OuterRef("payment_attempt"))
    return (
        Refund.objects.filter(payment_attempt__purpose=PaymentAttempt.Purpose.SHARED_TRIP)
        .annotate(
            booking_code=Subquery(booking.values("code")[:1]),
            ride_id=Subquery(booking.values("ride_id")[:1]),
            ride_code=Subquery(booking.values("ride__code")[:1]),
            passenger=Subquery(booking.values("rider__full_name")[:1]),
        )
        .order_by("-created_at", "-id")
    )


def reports() -> QuerySet[SharedReport]:
    earlier = (
        SharedReport.objects.filter(about=OuterRef("about"), created_at__lt=OuterRef("created_at"))
        .order_by()
        .values("about")
        .annotate(n=Count("id"))
        .values("n")
    )
    return SharedReport.objects.select_related(
        "reported_by", "about", "booking__ride", "decided_by"
    ).annotate(earlier=Coalesce(Subquery(earlier, output_field=IntegerField()), 0))


def _paid_paise(rows: QuerySet[SharedBooking]) -> int:
    """What would go back: the charge less anything already refunded."""
    total = 0
    for booking in rows.select_related("payment_attempt").prefetch_related(
        "payment_attempt__refunds"
    ):
        attempt = booking.payment_attempt
        if attempt is None:
            continue
        total += attempt.amount_paise - sum(
            refund.amount_paise
            for refund in attempt.refunds.all()
            if refund.status != Refund.Status.FAILED
        )
    return total


def refund_if_cancelled_paise(ride: SharedRide) -> int:
    return _paid_paise(SharedBooking.objects.filter(ride=ride, status__in=_TRAVELLING))


def block_effect(user_id: Any) -> dict[str, Any]:
    """What blocking someone would cancel and refund, shown before it is done."""
    driving = SharedRide.objects.filter(driver__user_id=user_id)
    upcoming = driving.filter(status=RideStatus.OPEN)
    seats = SharedBooking.objects.filter(rider_id=user_id, status=BookingStatus.BOOKED)
    on_their_rides = SharedBooking.objects.filter(ride__in=upcoming, status=BookingStatus.BOOKED)
    return {
        "rides": upcoming.count(),
        "bookings": seats.count(),
        "refund_paise": _paid_paise(seats) + _paid_paise(on_their_rides),
        "driving_now": driving.filter(
            status__in=(RideStatus.HEADING, RideStatus.AT_STOP, RideStatus.ON_ROAD)
        ).exists(),
    }


def side_of(report: SharedReport) -> str:
    """Whether the person a report is about was the driver or a passenger on that trip."""
    return BookingSide.DRIVER if report.by_side == BookingSide.RIDER else BookingSide.RIDER


def blocked() -> QuerySet[SharedSuspension]:
    return (
        SharedSuspension.objects.filter(lifted_at__isnull=True)
        .select_related("user", "created_by")
        .annotate(is_driver=Exists(SharedCar.objects.filter(partner__user=OuterRef("user"))))
    )

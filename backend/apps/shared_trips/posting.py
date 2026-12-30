"""Posting, changing and cancelling a ride."""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.partners.models import PartnerProfile
from apps.rides.fares import metres_between
from apps.shared_trips import notify
from apps.shared_trips.access import require_open
from apps.shared_trips.base import (
    close_unpaid,
    load_bookings,
    lock_driver_ride,
    lock_ride,
    move_booking,
    move_ride,
    new_code,
    refund_booking,
    wrong_moment,
)
from apps.shared_trips.drivers import require_can_post
from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import (
    ENDED_RIDE_STATUSES,
    LIVE_BOOKING_STATUSES,
    BookingSide,
    BookingStatus,
    RideStatus,
    SharedAlert,
    SharedBooking,
    SharedCar,
    SharedChange,
    SharedRide,
    SharedStop,
    SharedTripRules,
    StopUse,
)
from apps.shared_trips.planning import (
    Place,
    Plan,
    PlannedStop,
    StopRequest,
    check_fares,
    check_times,
    plan_journey,
    require_route_open,
    stop_suggestions,
)
from apps.shared_trips.rules import can_drop_at, can_pick_up_at, live_stops, seats_taken
from apps.shared_trips.trip import write_earning

__all__ = [
    "Preview",
    "RidePreferences",
    "cancel_ride",
    "clashing_ride",
    "close_ride",
    "close_unstarted",
    "is_booked",
    "locked_stop_ids",
    "match_alerts",
    "nearest_pair",
    "preview_ride",
    "publish_ride",
    "update_ride",
]

#: A new ride needs a little time to be found and booked.
_LEAST_NOTICE = timedelta(minutes=30)


@dataclass(frozen=True, slots=True)
class RidePreferences:
    seats_offered: int
    meeting_note: str = ""
    instant: bool = True
    women_only: bool = False
    smoking: bool = False
    large_bags: bool = True
    pets: bool = False


def _check_departure(rules: SharedTripRules, departs_at: datetime, now: datetime) -> None:
    if departs_at < now + _LEAST_NOTICE:
        raise SharedTripError(
            "shared_departure_too_soon", "Choose a departure at least 30 minutes from now."
        )
    if departs_at > now + timedelta(days=rules.book_ahead_days):
        raise SharedTripError(
            "shared_departure_too_far",
            f"Post a ride up to {rules.book_ahead_days} days ahead.",
        )


def clashing_ride(
    partner: PartnerProfile, departs_at: datetime, arrives_at: datetime, *, ignore: Any = None
) -> SharedRide | None:
    """Another ride of this driver that runs at the same time."""
    rides = SharedRide.objects.filter(
        driver=partner, departs_at__lt=arrives_at, arrives_at__gt=departs_at
    ).exclude(status__in=ENDED_RIDE_STATUSES)
    if ignore is not None:
        rides = rides.exclude(pk=ignore)
    return rides.first()


def _clash() -> SharedTripError:
    return SharedTripError(
        "shared_ride_clash", "You already have a ride at that time. Choose another time."
    )


def _check_preferences(car: SharedCar, preferences: RidePreferences) -> None:
    if not 1 <= preferences.seats_offered <= car.passenger_seats:
        raise SharedTripError(
            "shared_seats_not_in_car", f"Your car has {car.passenger_seats} passenger seats."
        )
    if preferences.women_only and car.woman_verified_at is None:
        raise SharedTripError(
            "shared_women_only_not_verified",
            "Women-only rides are for women drivers we have verified.",
        )


def _stop_row(ride: SharedRide, position: int, planned: PlannedStop, last: int) -> SharedStop:
    place = planned.request.place
    use = StopUse.PICKUP if position == 0 else StopUse.DROP if position == last else None
    return SharedStop(
        ride=ride,
        position=position,
        town=place.town,
        meeting_point=place.meeting_point,
        latitude=place.latitude,
        longitude=place.longitude,
        use=use or planned.request.use,
        planned_at=planned.planned_at,
        price_paise=planned.price_paise,
        distance_m=planned.distance_m,
    )


def publish_ride(
    *,
    partner: PartnerProfile,
    start: StopRequest,
    end: StopRequest,
    stops: Sequence[StopRequest],
    departs_at: datetime,
    preferences: RidePreferences,
) -> SharedRide:
    """Post a ride (D10). The route is worked out again here: only the driver's own choices are
    taken from the app."""
    rules = require_open(partner.user)
    now = timezone.now()
    _check_departure(rules, departs_at, now)
    require_route_open(start.place, end.place)
    # Before the transaction: a map call must not hold a lock.
    plan = plan_journey(rules=rules, start=start, end=end, stops=stops, departs_at=departs_at)
    check_times(plan)
    check_fares(rules, plan)
    car = require_can_post(partner, last_day=timezone.localdate(plan.arrives_at))
    _check_preferences(car, preferences)
    if clashing_ride(partner, plan.departs_at, plan.arrives_at) is not None:
        raise _clash()
    try:
        with transaction.atomic():
            ride = SharedRide(
                code=new_code("SR", SharedRide),
                driver=partner,
                rules=rules,
                car_name=car.make_model,
                car_colour=car.colour,
                car_registration=car.registration_number,
                car_seats=car.passenger_seats,
                has_ac=car.has_ac,
                departs_at=plan.departs_at,
                arrives_at=plan.arrives_at,
                seats_offered=preferences.seats_offered,
                meeting_note=preferences.meeting_note.strip(),
                instant=preferences.instant,
                women_only=preferences.women_only,
                smoking=preferences.smoking,
                large_bags=preferences.large_bags,
                pets=preferences.pets,
                distance_m=plan.distance_m,
                duration_s=plan.duration_s,
                route_polyline=plan.polyline,
            )
            ride.save()
            last = len(plan.stops) - 1
            SharedStop.objects.bulk_create(
                [_stop_row(ride, index, stop, last) for index, stop in enumerate(plan.stops)]
            )
            _note(ride, "Ride posted", actor=partner.user, side=BookingSide.DRIVER, now=now)
            match_alerts(ride)
    except IntegrityError as exc:
        # Two posts at once: the database lets only one ride hold the time.
        if "shared_driver_rides_no_overlap" in str(exc):
            raise _clash() from exc
        raise
    return ride


@dataclass(frozen=True, slots=True)
class Preview:
    """A journey as the driver has it so far, and what stops it being posted (D7 to D9)."""

    plan: Plan
    suggestions: list[Place]
    clash: SharedRide | None
    problem: SharedTripError | None


def preview_ride(
    *,
    partner: PartnerProfile,
    start: StopRequest,
    end: StopRequest,
    stops: Sequence[StopRequest],
    departs_at: datetime,
    ride_id: UUID | None = None,
) -> Preview:
    """Work the journey out without saving. Problems the driver can fix come back with it."""
    rules, locked = require_open(partner.user), frozenset[str]()
    if ride_id is not None:
        ride = _own_ride(partner, ride_id)
        rules, bookings = ride.rules, list(ride.bookings.all())
        if is_booked(bookings):
            start, end, stops, departs_at = _keep_agreed(ride, bookings, start, end, stops)
            locked = locked_stop_ids(bookings)
    plan = plan_journey(rules=rules, start=start, end=end, stops=stops, departs_at=departs_at)
    problem = None
    try:
        if not locked:
            _check_departure(rules, departs_at, timezone.now())
            require_route_open(start.place, end.place)
        check_times(plan)
        check_fares(rules, plan, locked=locked)
    except SharedTripError as exc:
        problem = exc
    chosen = [stop.request.place for stop in plan.stops]
    return Preview(
        plan=plan,
        suggestions=[
            town
            for town in stop_suggestions(start.place, end.place)
            if all(town.metres_to(*place.point) > _SAME_TOWN_M for place in chosen)
        ],
        clash=clashing_ride(partner, plan.departs_at, plan.arrives_at, ignore=ride_id),
        problem=problem,
    )


def _own_ride(partner: PartnerProfile, ride_id: UUID) -> SharedRide:
    ride = (
        SharedRide.objects.filter(pk=ride_id, driver=partner)
        .prefetch_related("stops")
        .select_related("rules")
        .first()
    )
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    return ride


def _note(ride: SharedRide, event: str, *, actor: Any, side: str, now: datetime) -> None:
    move_ride(ride, ride.status, event, actor=actor, side=side, now=now)


def match_alerts(ride: SharedRide) -> int:
    """Tell everyone waiting for a ride like this one."""
    stops = live_stops(ride)
    last = len(stops) - 1
    days = {timezone.localdate(stop.planned_at) for stop in stops}
    alerts = SharedAlert.objects.filter(travel_on__in=days, seats__lte=ride.seats_offered).exclude(
        user_id=ride.driver.user_id
    )
    if not ride.women_only:
        alerts = alerts.filter(women_only=False)
    told = 0
    for alert in alerts:
        pair = nearest_pair(
            stops,
            last,
            (alert.from_latitude, alert.from_longitude),
            (alert.to_latitude, alert.to_longitude),
        )
        if pair is None or timezone.localdate(pair[0].planned_at) != alert.travel_on:
            continue
        notify.alert_matched(alert, ride, pair[0], pair[1])
        told += 1
    return told


def nearest_pair(
    stops: Sequence[SharedStop], last: int, start: tuple[Any, Any], end: tuple[Any, Any]
) -> tuple[SharedStop, SharedStop, float] | None:
    """The pickup and drop-off on this ride closest to a search, and metres to the pickup. None
    when the ride does not pass both ends in that order."""
    radius = int(settings.SHARED_TRIPS_MATCH_RADIUS_KM) * 1000

    def away(stop: SharedStop, point: tuple[Any, Any]) -> float:
        return metres_between(
            float(stop.latitude), float(stop.longitude), float(point[0]), float(point[1])
        )

    best: tuple[float, SharedStop, SharedStop, float] | None = None
    for pickup in stops:
        to_pickup = away(pickup, start)
        if to_pickup > radius or not can_pick_up_at(pickup, last=last):
            continue
        for drop in stops[(pickup.position or 0) + 1 :]:
            from_drop = away(drop, end)
            if from_drop > radius or not can_drop_at(drop):
                continue
            total = to_pickup + from_drop
            if best is None or total < best[0]:
                best = (total, pickup, drop, to_pickup)
    return None if best is None else best[1:]


# Changing a ride ------------------------------------------------------------------------------


def is_booked(bookings: Sequence[SharedBooking]) -> bool:
    return any(booking.status in LIVE_BOOKING_STATUSES for booking in bookings)


def locked_stop_ids(bookings: Sequence[SharedBooking]) -> frozenset[str]:
    """Stops a passenger is counting on: their place, price and use can't be taken away."""
    return frozenset(
        str(stop_id)
        for booking in bookings
        if booking.status in LIVE_BOOKING_STATUSES
        for stop_id in (booking.from_stop_id, booking.to_stop_id)
    )


def update_ride(
    *,
    partner: PartnerProfile,
    ride_id: UUID,
    start: StopRequest,
    end: StopRequest,
    stops: Sequence[StopRequest],
    departs_at: datetime,
    preferences: RidePreferences,
) -> SharedRide:
    """Save the edit screen (D13).

    Before anyone books, everything may change. After that the ends, the departure, booked stops
    and their fares are fixed; the driver may add or remove other stops, as long as nobody waits
    more than a few minutes longer. Anyone whose pickup moves is told and may cancel for free.
    """
    ride = _own_ride(partner, ride_id)
    now = timezone.now()
    before = list(ride.bookings.select_related("from_stop", "to_stop"))
    if not is_booked(before):
        _check_departure(ride.rules, departs_at, now)
    else:
        start, end, stops, departs_at = _keep_agreed(ride, before, start, end, stops)
    # Outside the transaction, like publishing. Everything it rests on is checked again inside.
    plan = plan_journey(rules=ride.rules, start=start, end=end, stops=stops, departs_at=departs_at)
    check_times(plan)
    check_fares(ride.rules, plan, locked=locked_stop_ids(before))
    car = require_can_post(partner, last_day=timezone.localdate(plan.arrives_at))
    _check_preferences(car, preferences)
    seen = {booking.pk: booking.status for booking in before}
    try:
        with transaction.atomic():
            ride = lock_driver_ride(partner, ride_id)
            if ride.status != RideStatus.OPEN:
                raise wrong_moment("This ride has started, so it can't be changed.")
            bookings = load_bookings(ride)
            if {b.pk: b.status for b in bookings} != seen:
                raise wrong_moment("Someone just booked. Check the ride and save again.")
            _save_edit(ride, plan, bookings, preferences, actor=partner.user, now=now)
    except IntegrityError as exc:
        if "shared_driver_rides_no_overlap" in str(exc):
            raise _clash() from exc
        raise
    return ride


def _keep_agreed(
    ride: SharedRide,
    bookings: Sequence[SharedBooking],
    start: StopRequest,
    end: StopRequest,
    stops: Sequence[StopRequest],
) -> tuple[StopRequest, StopRequest, list[StopRequest], datetime]:
    """Put back what a booked ride may not change, and refuse a booked stop left out."""
    current = {str(stop.pk): stop for stop in live_stops(ride)}
    rows = live_stops(ride)
    locked = locked_stop_ids(bookings)
    sent = {stop.stop_id for stop in stops}
    ends = {str(rows[0].pk), str(rows[-1].pk)}
    for stop_id in locked - ends:
        if stop_id not in sent:
            raise SharedTripError(
                "shared_stop_booked",
                f"{current[stop_id].town} is booked, so it can't be removed.",
            )

    def agreed(request: StopRequest, row: SharedStop) -> StopRequest:
        # The meeting point may move a little within the town; passengers are told.
        place = replace(request.place, town=row.town)
        if place.metres_to(row.latitude, row.longitude) > _SAME_TOWN_M:
            raise SharedTripError(
                "shared_stop_moved_too_far",
                f"Choose a meeting point closer to the one booked in {row.town}.",
            )
        return replace(
            request,
            place=place,
            use=row.use,
            price_paise=row.price_paise,
            planned_at=None,
            agreed_at=row.planned_at,
            stop_id=str(row.pk),
        )

    kept = []
    for stop in stops:
        row = current.get(stop.stop_id or "")
        if row is None:
            kept.append(replace(stop, stop_id=None))
        elif stop.stop_id in locked:
            kept.append(agreed(stop, row))
        elif stop.planned_at in (None, row.planned_at):
            kept.append(replace(stop, planned_at=None, agreed_at=row.planned_at))
        else:
            kept.append(stop)
    first = replace(agreed(start, rows[0]), agreed_at=None)
    final = agreed(end, rows[-1])
    return first, final, kept, ride.departs_at


#: A booked meeting point may move, but not to another part of the city.
_SAME_TOWN_M = 5_000


def _save_edit(
    ride: SharedRide,
    plan: Plan,
    bookings: Sequence[SharedBooking],
    preferences: RidePreferences,
    *,
    actor: Any,
    now: datetime,
) -> None:
    booked = is_booked(bookings)
    old = {str(stop.pk): stop for stop in live_stops(ride)}
    most = max(seats_taken(bookings, len(old) - 1), default=0)
    if preferences.seats_offered < most:
        raise SharedTripError(
            "shared_seats_already_booked", f"{most} seats are booked, so you can't offer fewer."
        )
    if booked and preferences.women_only != ride.women_only:
        raise SharedTripError(
            "shared_women_only_locked", "Women only can't change after the first booking."
        )

    was = {key: (stop.planned_at, stop.meeting_point) for key, stop in old.items()}
    used = {str(b.from_stop_id) for b in bookings} | {str(b.to_stop_id) for b in bookings}
    last = len(plan.stops) - 1
    ends = list(old)
    rows: dict[str, SharedStop] = {}
    for index, planned in enumerate(plan.stops):
        stop_id = planned.request.stop_id
        if index in (0, last) and stop_id is None:
            # The ends keep their rows, so a request made meanwhile still points at them.
            stop_id = ends[0] if index == 0 else ends[-1]
        fresh = _stop_row(ride, index, planned, last)
        if stop_id in old:
            fresh.pk = old[stop_id].pk
            fresh.save(force_update=True)
            rows[str(stop_id)] = fresh
        else:
            fresh.save(force_insert=True)
    for key, stop in old.items():
        if key in rows:
            continue
        if key in used:
            SharedStop.objects.filter(pk=stop.pk).update(position=None)
        else:
            stop.delete()

    ride.departs_at, ride.arrives_at = plan.departs_at, plan.arrives_at
    ride.distance_m, ride.duration_s = plan.distance_m, plan.duration_s
    ride.route_polyline = plan.polyline
    for name in RidePreferences.__dataclass_fields__:
        setattr(ride, name, getattr(preferences, name))
    ride.meeting_note = preferences.meeting_note.strip()
    ride.save()
    _note(ride, "Ride details changed", actor=actor, side=BookingSide.DRIVER, now=now)
    _tell_changed(ride, bookings, rows, was)
    if not booked:
        match_alerts(ride)


def _tell_changed(
    ride: SharedRide,
    bookings: Sequence[SharedBooking],
    rows: dict[str, SharedStop],
    was: dict[str, tuple[datetime, str]],
) -> None:
    limit = timedelta(minutes=ride.rules.max_delay_minutes)
    for booking in bookings:
        if booking.status not in LIVE_BOOKING_STATUSES:
            continue
        key = str(booking.from_stop_id)
        stop = rows[key]
        old_time, old_place = was[key]
        waiting = booking.changes.filter(status=SharedChange.Status.WAITING).first()
        agreed_time = waiting.old_pickup_at if waiting is not None else old_time
        # Counted from what the passenger last agreed to, so small delays can't pile up.
        if stop.planned_at - agreed_time > limit:
            raise SharedTripError(
                "shared_delay_too_long",
                f"This would delay the pickup at {stop.town} by more than "
                f"{ride.rules.max_delay_minutes} minutes.",
            )
        if (stop.planned_at, stop.meeting_point) == (old_time, old_place):
            continue
        booking.from_stop = stop
        if booking.status != BookingStatus.BOOKED:
            continue  # Nothing paid yet: they see the new details before they pay.
        booking.changes.filter(status=SharedChange.Status.WAITING).update(
            status=SharedChange.Status.REPLACED, answered_at=timezone.now()
        )
        change = SharedChange.objects.create(
            booking=booking,
            old_pickup_at=agreed_time,
            new_pickup_at=stop.planned_at,
            old_meeting_point=waiting.old_meeting_point if waiting else old_place,
            new_meeting_point=stop.meeting_point,
        )
        notify.ride_changed(change)


# Cancelling -----------------------------------------------------------------------------------


@transaction.atomic
def cancel_ride(*, partner: PartnerProfile, ride_id: UUID, reason: str) -> SharedRide:
    """The driver cancels (D14). Everyone gets everything back, the platform fee included."""
    ride = lock_driver_ride(partner, ride_id)
    if ride.status == RideStatus.CANCELLED:
        return ride
    if ride.status in ENDED_RIDE_STATUSES:
        raise wrong_moment("This ride has already ended.")
    bookings = load_bookings(ride)
    if any(b.status in (BookingStatus.ON_BOARD, BookingStatus.DROPPED) for b in bookings):
        raise SharedTripError(
            "shared_ride_under_way",
            "Passengers have boarded. Use Safety or call support if you can't finish the trip.",
        )
    close_ride(ride, bookings, reason=reason, actor=partner.user, side=BookingSide.DRIVER)
    return ride


def close_ride(
    ride: SharedRide,
    bookings: Sequence[SharedBooking],
    *,
    reason: str,
    actor: Any,
    side: str,
) -> None:
    """End a locked ride that will not run (or not finish), and pay everyone back.

    Passengers already dropped off had their trip, and those marked absent had their chance, so
    their money stays and the driver is paid for them. A fare kept from a late cancellation goes
    back too: the seat was never used.
    """
    now = timezone.now()
    who = {
        BookingSide.DRIVER: "The driver cancelled the ride",
        BookingSide.OPERATIONS: "VSolve cancelled the ride",
        BookingSide.SYSTEM: "The ride did not start",
    }[BookingSide(side)]
    move_ride(ride, RideStatus.CANCELLED, who, actor=actor, side=side, now=now)
    ride.cancelled_at, ride.cancel_reason = now, reason.strip()[:240]
    ride.last_latitude = ride.last_longitude = ride.last_heading = ride.last_position_at = None
    ride.save()
    for booking in bookings:
        booking.ride = ride
        if close_unpaid(booking, who, now=now):
            notify.ride_cancelled(booking, by_operations=side == BookingSide.OPERATIONS)
            continue
        if booking.status == BookingStatus.CANCELLED and booking.kept_fare_paise > 0:
            refund_booking(booking, reason="shared_ride_cancelled")
            booking.kept_fare_paise = 0
            booking.save(update_fields=("kept_fare_paise", "updated_at"))
            continue
        if booking.status not in (BookingStatus.BOOKED, BookingStatus.ON_BOARD):
            write_earning(ride, booking, now=now)
            continue
        refund_booking(booking, reason="shared_ride_cancelled")
        move_booking(booking, BookingStatus.CANCELLED, who, actor=actor, side=side, now=now)
        booking.cancelled_at, booking.cancelled_by = now, side
        booking.cancel_reason = reason.strip()[:240]
        booking.kept_fare_paise = 0
        booking.save()
        notify.ride_cancelled(booking, by_operations=side == BookingSide.OPERATIONS)


@transaction.atomic
def close_unstarted(ride_id: UUID, *, grace: timedelta) -> bool:
    """A ride whose driver never set off: everyone is refunded and the seat search forgets it."""
    ride = lock_ride(ride_id)
    if ride.status != RideStatus.OPEN or ride.departs_at + grace > timezone.now():
        return False
    bookings = load_bookings(ride)
    paid = any(booking.status == BookingStatus.BOOKED for booking in bookings)
    close_ride(
        ride,
        bookings,
        reason="The driver didn't start the ride." if paid else "Nobody booked this ride.",
        actor=None,
        side=BookingSide.SYSTEM,
    )
    return True

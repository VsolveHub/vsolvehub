"""Working out a journey: the road route, where each stop falls on it, times and fares.

The driver chooses their own stops, times and prices. This says what the road says (distance, time,
order, detour) and holds them to the two rules that protect passengers: the fare limit for each
part, and times a car can really keep.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal

from django.conf import settings

from apps.rides.exceptions import RoutingUnavailableApiError
from apps.rides.fares import metres_between
from apps.rides.models import VehicleType
from apps.rides.routing import Route, RoutingUnavailableError, get_route
from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import SharedRoute, SharedTripRules, StopUse
from apps.shared_trips.rules import maximum_fare_paise, suggested_fare_paise

__all__ = [
    "DETOUR_WARNING_M",
    "Place",
    "Plan",
    "PlannedStop",
    "StopRequest",
    "check_fares",
    "check_times",
    "near",
    "plan_journey",
    "require_route_open",
    "stop_suggestions",
]

#: A stop that adds more than this gets a warning. The driver may still keep it.
DETOUR_WARNING_M = 10_000
#: A driver may plan to be quicker than the map says, but not by more than this.
_QUICKEST_SHARE = 0.7
#: Fares are rounded to ₹10, so a fair full fare can round one part up by that much.
_PART_SLACK_PAISE = 1_000
#: Two stops this close are the same place.
_SAME_PLACE_M = 1_000


@dataclass(frozen=True, slots=True)
class Place:
    town: str
    meeting_point: str
    latitude: Decimal
    longitude: Decimal

    @property
    def point(self) -> tuple[Decimal, Decimal]:
        return self.latitude, self.longitude

    def metres_to(self, latitude: Decimal, longitude: Decimal) -> float:
        return metres_between(
            float(self.latitude), float(self.longitude), float(latitude), float(longitude)
        )


@dataclass(frozen=True, slots=True)
class StopRequest:
    """A stop as the driver sent it. Empty time and price mean "suggest one"."""

    place: Place
    use: str = StopUse.BOTH
    planned_at: datetime | None = None
    price_paise: int | None = None
    #: The time passengers already know. Kept unless the road now makes it impossible.
    agreed_at: datetime | None = None
    #: The id of a stop the ride already has, when editing.
    stop_id: str | None = None


@dataclass(frozen=True, slots=True)
class PlannedStop:
    request: StopRequest
    planned_at: datetime
    price_paise: int
    distance_m: int
    #: What the road says, whatever the driver chose.
    road_time: datetime
    suggested_paise: int
    maximum_paise: int
    detour_m: int = 0
    detour_s: int = 0


@dataclass(frozen=True, slots=True)
class Plan:
    #: Start, the driver's stops in road order, end.
    stops: tuple[PlannedStop, ...]
    departs_at: datetime
    arrives_at: datetime
    distance_m: int
    duration_s: int
    polyline: str


def near(place: Place, latitude: Decimal, longitude: Decimal, km: int) -> bool:
    return place.metres_to(latitude, longitude) <= km * 1000


def _route(start: Place, end: Place, via: Sequence[Place] = ()) -> Route:
    try:
        return get_route(
            pickup=start.point,
            drop=end.point,
            vehicle_type=VehicleType.CAB,
            via=[place.point for place in via],
        )
    except RoutingUnavailableError as exc:
        raise RoutingUnavailableApiError from exc


def _check_places(start: Place, end: Place, stops: Sequence[StopRequest]) -> None:
    if len(stops) > settings.SHARED_TRIPS_MAX_STOPS:
        raise SharedTripError(
            "shared_too_many_stops",
            f"Add up to {settings.SHARED_TRIPS_MAX_STOPS} stops.",
        )
    places = [start, *(stop.place for stop in stops), end]
    for index, place in enumerate(places):
        for other in places[index + 1 :]:
            if place.metres_to(*other.point) < _SAME_PLACE_M:
                raise SharedTripError(
                    "shared_stop_repeated",
                    f"{place.town} and {other.town} are the same place. Choose another stop.",
                )


def _in_road_order(
    start: Place, end: Place, stops: Sequence[StopRequest], direct: Route
) -> list[tuple[StopRequest, int, int]]:
    """Each stop with the metres and seconds it adds, in the order the car reaches them."""
    found = []
    for stop in stops:
        through = _route(start, end, [stop.place])
        reached = through.legs[0][0]
        extra_m = max(0, through.distance_m - direct.distance_m)
        extra_s = max(0, through.duration_s - direct.duration_s)
        found.append((reached, (stop, extra_m, extra_s)))
    return [item for _, item in sorted(found, key=lambda pair: pair[0])]


def plan_journey(
    *,
    rules: SharedTripRules,
    start: StopRequest,
    end: StopRequest,
    stops: Sequence[StopRequest],
    departs_at: datetime,
) -> Plan:
    """The journey with suggestions filled in. The caller decides whether to keep it."""
    _check_places(start.place, end.place, stops)
    direct = _route(start.place, end.place)
    if direct.distance_m < settings.SHARED_TRIPS_MIN_KM * 1000:
        raise SharedTripError(
            "shared_trip_too_short",
            f"Shared trips are for journeys of {settings.SHARED_TRIPS_MIN_KM} km or more.",
        )
    ordered = _in_road_order(start.place, end.place, stops, direct)
    if ordered:
        route = _route(start.place, end.place, [stop.place for stop, _, _ in ordered])
        legs = route.legs
    else:
        route, legs = direct, ((direct.distance_m, direct.duration_s),)

    planned = [
        PlannedStop(
            request=start,
            planned_at=departs_at,
            price_paise=0,
            distance_m=0,
            road_time=departs_at,
            suggested_paise=0,
            maximum_paise=0,
        )
    ]
    metres = seconds = 0
    late = timedelta(0)
    full_price = end.price_paise or suggested_fare_paise(rules, route.distance_m)
    for (stop, extra_m, extra_s), (leg_m, leg_s) in zip([*ordered, (end, 0, 0)], legs, strict=True):
        metres += leg_m
        seconds += leg_s
        # Whole five minutes: nobody meets at 8:13.
        road_time = _round_up(departs_at + timedelta(seconds=seconds))
        suggested = suggested_fare_paise(rules, metres)
        if stop is not end:
            # A share of the driver's own full fare, so the parts always rise towards it.
            suggested = min(
                suggested, max(100, full_price * metres // route.distance_m // 1000 * 1000)
            )
            suggested = max(suggested, planned[-1].price_paise + 100)
        planned_at = stop.planned_at or road_time + late
        if stop.agreed_at is not None:
            previous = planned[-1].planned_at
            reachable = previous + timedelta(seconds=leg_s * _QUICKEST_SHARE)
            planned_at = (
                stop.agreed_at
                if stop.agreed_at >= reachable
                else _round_up(previous + timedelta(seconds=leg_s))
            )
        late = max(timedelta(0), planned_at - road_time)
        planned.append(
            PlannedStop(
                request=stop,
                planned_at=planned_at,
                price_paise=stop.price_paise or suggested,
                distance_m=metres,
                road_time=road_time,
                suggested_paise=suggested,
                maximum_paise=maximum_fare_paise(rules, metres),
                detour_m=extra_m,
                detour_s=extra_s,
            )
        )
    return Plan(
        stops=tuple(planned),
        departs_at=departs_at,
        arrives_at=planned[-1].planned_at,
        distance_m=route.distance_m,
        duration_s=route.duration_s,
        polyline=route.encoded_polyline,
    )


def _round_up(at: datetime, minutes: int = 5) -> datetime:
    at = at.replace(second=0, microsecond=0) + timedelta(minutes=1 if at.second else 0)
    extra = -at.minute % minutes
    return at + timedelta(minutes=extra)


def check_times(plan: Plan) -> None:
    """Every stop after the one before it, and no faster than a careful driver can go."""
    for before, after in zip(plan.stops, plan.stops[1:], strict=False):
        town = after.request.place.town
        if after.planned_at <= before.planned_at:
            raise SharedTripError(
                "shared_stop_time_order",
                f"The time at {town} must be after {before.request.place.town}.",
            )
        road = (after.road_time - before.road_time).total_seconds()
        if (after.planned_at - before.planned_at).total_seconds() < road * _QUICKEST_SHARE:
            raise SharedTripError(
                "shared_stop_time_too_soon",
                f"You can't reach {town} that soon. Choose a later time.",
            )


def check_fares(
    rules: SharedTripRules, plan: Plan, *, locked: frozenset[str] = frozenset()
) -> None:
    """Fares rise along the route, and no part asks more than the limit for its distance.

    `locked` holds the ids of stops whose price was agreed with a passenger already.
    """
    for before, after in zip(plan.stops, plan.stops[1:], strict=False):
        town = after.request.place.town
        part = after.price_paise - before.price_paise
        if part <= 0:
            raise SharedTripError(
                "shared_fare_order",
                f"The fare to {town} must be more than to {before.request.place.town}.",
            )
        if {before.request.stop_id, after.request.stop_id} <= locked:
            continue
        limit = maximum_fare_paise(rules, after.distance_m - before.distance_m) + _PART_SLACK_PAISE
        if part > limit:
            raise SharedTripError(
                "shared_fare_too_high",
                f"{before.request.place.town} to {town} can cost up to ₹{limit // 100} a seat.",
            )
    end = plan.stops[-1]
    if end.price_paise > end.maximum_paise and end.request.stop_id not in locked:
        raise SharedTripError(
            "shared_fare_too_high", f"Enter ₹{end.maximum_paise // 100} or less a seat."
        )


def _towns_between(route: SharedRoute, start: Place, end: Place) -> list[Place] | None:
    """The listed towns between two places on this route, in travel order. None: not on it."""
    radius = int(settings.SHARED_TRIPS_MATCH_RADIUS_KM)
    towns = [
        Place(stop.town, stop.meeting_point, stop.latitude, stop.longitude)
        for stop in route.stops.all()
    ]
    first = next((i for i, town in enumerate(towns) if near(town, *start.point, radius)), None)
    last = next((i for i, town in enumerate(towns) if near(town, *end.point, radius)), None)
    if first is None or last is None or first == last:
        return None
    between = towns[min(first, last) + 1 : max(first, last)]
    return between if first < last else between[::-1]


def stop_suggestions(start: Place, end: Place) -> list[Place]:
    """Towns Operations listed between these two ends, in travel order."""
    for route in SharedRoute.objects.filter(is_active=True).prefetch_related("stops"):
        between = _towns_between(route, start, end)
        if between is not None:
            return between
    return []


def require_route_open(start: Place, end: Place) -> None:
    """Refuse a journey whose two ends are the ends of a route Operations switched off."""
    radius = int(settings.SHARED_TRIPS_MATCH_RADIUS_KM)
    for route in SharedRoute.objects.filter(is_active=False).prefetch_related("stops"):
        stops = list(route.stops.all())
        if not stops:
            continue
        ends = (stops[0], stops[-1])
        if any(
            near(start, a.latitude, a.longitude, radius)
            and near(end, b.latitude, b.longitude, radius)
            for a, b in (ends, ends[::-1])
        ):
            raise SharedTripError(
                "shared_route_closed",
                f"Shared trips from {start.town} to {end.town} are paused right now.",
            )

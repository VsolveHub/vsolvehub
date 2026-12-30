"""What the apps and Operations read about shared rides. No writes."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from django.conf import settings
from django.core.cache import cache
from django.db.models import Count, F, Prefetch, Q, QuerySet, Sum
from django.utils import timezone

from apps.commerce.models import PaymentAttempt, Refund
from apps.foundation.storage import DocumentStorageError, get_document_storage
from apps.partners.models import PartnerDocument, PartnerProfile
from apps.partners.photos import PHOTO_URL_TTL_SECONDS, partner_photo_url
from apps.payouts.models import PartnerLedgerEntry
from apps.rides.models import VehicleType
from apps.rides.routing import RoutingUnavailableError, get_route
from apps.shared_trips.base import REFUND_RETRY
from apps.shared_trips.bookings import bookable_until
from apps.shared_trips.drivers import PersonStats
from apps.shared_trips.models import (
    MOVING_RIDE_STATUSES,
    BookingSide,
    BookingStatus,
    RideStatus,
    SharedAlert,
    SharedBlock,
    SharedBooking,
    SharedMessage,
    SharedRating,
    SharedRide,
    SharedRoute,
    SharedStop,
)
from apps.shared_trips.posting import nearest_pair
from apps.shared_trips.rules import booking_seats_left, live_stops, seats_left

__all__ = [
    "NEW_PERSON",
    "PopularRoute",
    "RefundState",
    "RideMatch",
    "SearchFilters",
    "alerts_near",
    "blocked_user_ids",
    "booking_detail_rows",
    "box",
    "car_photo_url",
    "day_bounds",
    "driver_earnings",
    "driver_photo_url",
    "driver_rows",
    "eta_seconds",
    "popular_routes",
    "rated_by_driver",
    "refund_reference",
    "refund_state",
    "ride_for_viewer",
    "search_rides",
    "stats_for_drivers",
    "stats_for_riders",
    "unread_for_driver",
]

#: More rides than this on one route and day means the search needs a narrower day, not a longer
#: list; the soonest are kept.
_MOST_CANDIDATES = 200


# People ---------------------------------------------------------------------------------------


def _all_stats(trips: dict[Any, int], rows: Any) -> dict[Any, PersonStats]:
    found = {key: (total, count) for key, total, count in rows}
    return {
        key: PersonStats(
            trips=trips.get(key, 0),
            rating=round(found[key][0] / found[key][1], 1) if key in found else None,
            ratings=found[key][1] if key in found else 0,
        )
        for key in {*trips, *found}
    }


NEW_PERSON = PersonStats(trips=0, rating=None, ratings=0)


def stats_for_drivers(driver_ids: Sequence[Any]) -> dict[Any, PersonStats]:
    """Trips and stars for several drivers, in two queries."""
    trips = dict(
        SharedRide.objects.filter(driver_id__in=driver_ids, status=RideStatus.COMPLETED)
        .values("driver_id")
        .annotate(n=Count("id"))
        .values_list("driver_id", "n")
    )
    rows = (
        SharedRating.objects.filter(booking__ride__driver_id__in=driver_ids, side=BookingSide.RIDER)
        .values("booking__ride__driver_id")
        .annotate(total=Sum("stars"), n=Count("id"))
        .values_list("booking__ride__driver_id", "total", "n")
    )
    return _all_stats(trips, rows)


def stats_for_riders(user_ids: Sequence[Any]) -> dict[Any, PersonStats]:
    trips = dict(
        SharedBooking.objects.filter(rider_id__in=user_ids, status=BookingStatus.DROPPED)
        .values("rider_id")
        .annotate(n=Count("id"))
        .values_list("rider_id", "n")
    )
    rows = (
        SharedRating.objects.filter(booking__rider_id__in=user_ids, side=BookingSide.DRIVER)
        .values("booking__rider_id")
        .annotate(total=Sum("stars"), n=Count("id"))
        .values_list("booking__rider_id", "total", "n")
    )
    return _all_stats(trips, rows)


def blocked_user_ids(user: Any) -> set[Any]:
    """Everyone this person blocked, and everyone who blocked them."""
    pairs = SharedBlock.objects.filter(Q(blocker=user) | Q(blocked=user)).values_list(
        "blocker_id", "blocked_id"
    )
    return {other for pair in pairs for other in pair if other != user.pk}


_NO_PHOTO = ""


def _cached_link(key: str, make: Any) -> str | None:
    """Signing asks the storage service, and a list shows the same driver many times."""
    found = cache.get(key)
    if found is None:
        found = make() or _NO_PHOTO
        cache.set(key, found, PHOTO_URL_TTL_SECONDS // 3)
    return found or None


def driver_photo_url(partner: PartnerProfile) -> str | None:
    if not partner.has_publishable_photo:
        return None
    key = f"shared:driver-photo:{partner.pk}:{partner.updated_at.timestamp()}"
    return _cached_link(key, lambda: partner_photo_url(partner))


def car_photo_url(partner_id: Any) -> str | None:
    """The car photo Operations approved. None when there is none or storage is down: the app
    shows a plain car."""

    def make() -> str | None:
        photo = (
            PartnerDocument.objects.filter(
                application__partner_id=partner_id,
                kind=PartnerDocument.Kind.CAR_PHOTO,
                status=PartnerDocument.Status.APPROVED,
            )
            .exclude(object_key="")
            .order_by("-uploaded_at")
            .first()
        )
        if photo is None:
            return None
        try:
            return str(
                get_document_storage(bucket=settings.PARTNER_DOCUMENT_BUCKET)
                .create_signed_review(
                    object_key=photo.object_key, expires_in_seconds=PHOTO_URL_TTL_SECONDS
                )
                .review_url
            )
        except DocumentStorageError:
            return None

    return _cached_link(f"shared:car-photo:{partner_id}", make)


# Search ---------------------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class SearchFilters:
    women_only: bool = False
    instant: bool = False
    large_bags: bool = False
    pets: bool = False
    sort: str = "earliest"


@dataclass(frozen=True, slots=True)
class RideMatch:
    """A ride as one searcher sees it: their pickup, their drop, their price."""

    ride: SharedRide
    start: SharedStop
    end: SharedStop
    stops: tuple[SharedStop, ...]
    #: Metres from the place searched for. None when opened without a search.
    pickup_away_m: int | None
    seats_left: int

    @property
    def seat_price_paise(self) -> int:
        return self.end.price_paise - self.start.price_paise

    @property
    def between(self) -> list[SharedStop]:
        return [
            stop
            for stop in self.stops
            if (self.start.position or 0) < (stop.position or 0) < (self.end.position or 0)
        ]

    @property
    def is_part(self) -> bool:
        return self.start.position != 0 or self.end.position != len(self.stops) - 1


def _with_people(rides: QuerySet[SharedRide]) -> QuerySet[SharedRide]:
    return rides.select_related("driver__user", "rules").prefetch_related(
        "stops",
        Prefetch(
            "bookings",
            queryset=SharedBooking.objects.select_related(
                "from_stop", "to_stop", "rules", "payment_attempt"
            ),
        ),
    )


def box(prefix: str, latitude: Decimal, longitude: Decimal) -> Q:
    """A square around a place, so the database can skip rides that are nowhere near."""
    lat = Decimal(settings.SHARED_TRIPS_MATCH_RADIUS_KM) / Decimal(111)
    lng = lat * Decimal("1.3")  # Degrees of longitude are shorter away from the equator.
    return Q(
        **{
            f"{prefix}latitude__range": (latitude - lat, latitude + lat),
            f"{prefix}longitude__range": (longitude - lng, longitude + lng),
        }
    )


def day_bounds(day: date) -> tuple[datetime, datetime]:
    start = timezone.make_aware(datetime.combine(day, datetime.min.time()))
    return start, start + timedelta(days=1)


def _open_rides(user: Any, now: datetime) -> QuerySet[SharedRide]:
    """Rides someone could still join: posted and not yet due, or already on the road."""
    rides = SharedRide.objects.filter(
        Q(status=RideStatus.OPEN, departs_at__gt=now) | Q(status__in=MOVING_RIDE_STATUSES)
    )
    if user is not None and user.is_authenticated:
        rides = rides.exclude(driver__user_id=user.pk).exclude(
            driver__user_id__in=blocked_user_ids(user)
        )
    return rides


def search_rides(
    *,
    user: Any,
    start: tuple[Decimal, Decimal],
    end: tuple[Decimal, Decimal],
    travel_on: date,
    seats: int,
    filters: SearchFilters = SearchFilters(),  # noqa: B008 - frozen
) -> list[RideMatch]:
    now = timezone.now()
    first, last = day_bounds(travel_on)
    pickups = SharedStop.objects.filter(
        box("", *start),
        planned_at__gte=max(first, now),
        planned_at__lt=last,
        position__isnull=False,
        left_at__isnull=True,
    )
    rides = _open_rides(user, now).filter(pk__in=pickups.values("ride_id"))
    if filters.women_only:
        rides = rides.filter(women_only=True)
    if filters.instant:
        rides = rides.filter(instant=True)
    if filters.large_bags:
        rides = rides.filter(large_bags=True)
    if filters.pets:
        rides = rides.filter(pets=True)

    matches = []
    for ride in _with_people(rides).order_by("departs_at", "id")[:_MOST_CANDIDATES]:
        stops = live_stops(ride)
        pair = nearest_pair(stops, len(stops) - 1, start, end)
        if pair is None:
            continue
        pickup, drop, away = pair
        if (
            not first <= pickup.planned_at < last
            or now >= bookable_until(pickup)
            or pickup.left_at is not None
        ):
            continue
        left = booking_seats_left(seats_left(ride, ride.bookings.all()), pickup, drop)
        if left < seats:
            continue
        matches.append(RideMatch(ride, pickup, drop, tuple(stops), round(away), left))

    if filters.sort == "price":
        matches.sort(key=lambda m: (m.seat_price_paise, m.start.planned_at))
    elif filters.sort == "nearest":
        matches.sort(key=lambda m: (m.pickup_away_m or 0, m.start.planned_at))
    elif filters.sort == "rating":
        stats = stats_for_drivers([m.ride.driver_id for m in matches])
        matches.sort(
            key=lambda m: (
                -(stats.get(m.ride.driver_id, NEW_PERSON).rating or 0),
                m.start.planned_at,
            )
        )
    else:
        matches.sort(key=lambda m: m.start.planned_at)
    return matches


def ride_for_viewer(
    *, user: Any, ride_id: UUID, from_stop_id: UUID | None, to_stop_id: UUID | None
) -> RideMatch | None:
    """One ride, on the part the viewer chose (the whole trip when they chose none)."""
    ride = _with_people(_open_rides(user, timezone.now())).filter(pk=ride_id).first()
    if ride is None:
        return None
    stops = live_stops(ride)
    by_id = {stop.pk: stop for stop in stops}
    start = by_id.get(from_stop_id) if from_stop_id else stops[0]
    end = by_id.get(to_stop_id) if to_stop_id else stops[-1]
    if start is None or end is None or (start.position or 0) >= (end.position or 0):
        return None
    left = booking_seats_left(seats_left(ride, ride.bookings.all()), start, end)
    return RideMatch(ride, start, end, tuple(stops), None, left)


@dataclass(frozen=True, slots=True)
class PopularRoute:
    start: Any
    end: Any
    #: The lowest fare on sale now. None when nobody has posted a ride yet.
    from_paise: int | None


def popular_routes(user: Any) -> list[PopularRoute]:
    """The routes Operations listed, with the lowest fare anyone is asking on them."""
    routes = [
        (stops[0], stops[-1])
        for route in SharedRoute.objects.filter(is_active=True).prefetch_related("stops")
        if len(stops := list(route.stops.all())) > 1
    ]
    if not routes:
        return []
    now = timezone.now()
    rides = [
        (ride, live_stops(ride), seats_left(ride, ride.bookings.all()))
        for ride in _with_people(_open_rides(user, now)).order_by("departs_at")[:_MOST_CANDIDATES]
    ]
    found = []
    for first, last in routes:
        prices = []
        for _, ride_stops, left in rides:
            pair = nearest_pair(
                ride_stops,
                len(ride_stops) - 1,
                (first.latitude, first.longitude),
                (last.latitude, last.longitude),
            )
            if (
                pair is not None
                and now < bookable_until(pair[0])
                and booking_seats_left(left, pair[0], pair[1]) > 0
            ):
                prices.append(pair[1].price_paise - pair[0].price_paise)
        found.append(PopularRoute(first, last, min(prices, default=None)))
    return found


def alerts_near(start: Any, end: Any, *, days: tuple[date, date] | None = None) -> int:
    """How many people are waiting for a ride between two places."""
    alerts = SharedAlert.objects.filter(
        box("from_", start.latitude, start.longitude),
        box("to_", end.latitude, end.longitude),
        travel_on__gte=timezone.localdate(),
    )
    if days is not None:
        alerts = alerts.filter(travel_on__range=days)
    return alerts.values("user_id").distinct().count()


# Bookings -------------------------------------------------------------------------------------


def booking_detail_rows(rider: Any) -> QuerySet[SharedBooking]:
    return (
        SharedBooking.objects.filter(rider=rider)
        .select_related(
            "ride__driver__user", "rules", "from_stop", "to_stop", "payment_attempt", "dispute"
        )
        .prefetch_related(
            "passengers", "changes", "ratings", "ride__stops", "payment_attempt__refunds"
        )
    )


@dataclass(frozen=True, slots=True)
class RefundState:
    #: STARTED, SENT or RECEIVED.
    step: str
    #: What reaches the customer in money. Coupons and coins are not counted.
    amount_paise: int
    started_at: datetime
    sent_at: datetime | None
    received_at: datetime | None
    reference: str


def refund_reference(refund_id: UUID) -> str:
    """A short number for a refund that people can read out."""
    return f"RF{str(refund_id).split('-', maxsplit=1)[0].upper()}"


def refund_state(attempt: PaymentAttempt | None) -> RefundState | None:
    """Every refund on a payment as one line: it has arrived when all of it has."""
    if attempt is None:
        return None
    rows = sorted(attempt.refunds.all(), key=lambda refund: refund.created_at)
    # A failed refund that Operations sent again counts once.
    sent_again = {
        row.idempotency_key.removeprefix(REFUND_RETRY)
        for row in rows
        if row.idempotency_key.startswith(REFUND_RETRY)
    }
    refunds = [row for row in rows if str(row.pk) not in sent_again]
    if not refunds:
        return None
    status = Refund.Status
    amount = sum(
        refund.wallet_credit_paise
        + (
            refund.amount_paise - refund.wallet_credit_paise
            if refund.gateway_refund_paise is None
            else refund.gateway_refund_paise
        )
        for refund in refunds
    )
    arrived = all(refund.status == status.SUCCEEDED for refund in refunds)
    sent = arrived or all(
        refund.status in (status.SUBMITTED, status.PROCESSING, status.SUCCEEDED)
        for refund in refunds
    )
    latest = refunds[-1]
    return RefundState(
        step="RECEIVED" if arrived else "SENT" if sent else "STARTED",
        amount_paise=int(amount),
        started_at=latest.created_at,
        sent_at=latest.submitted_at if sent else None,
        received_at=latest.completed_at if arrived else None,
        reference=refund_reference(latest.pk),
    )


# The car on the road --------------------------------------------------------------------------

_ETA_SECONDS = 60
#: An older position says nothing about where the car is now.
_FRESH_POSITION = timedelta(minutes=3)


def eta_seconds(ride: SharedRide, stop: SharedStop) -> int | None:
    """Driving time from the car to a stop. None when the server does not honestly know."""
    if (
        ride.last_latitude is None
        or ride.last_longitude is None
        or ride.last_position_at is None
        or timezone.now() - ride.last_position_at > _FRESH_POSITION
    ):
        return None
    key = f"shared:eta:{ride.pk}:{stop.pk}"
    cached = cache.get(key)
    if isinstance(cached, int):
        return cached
    try:
        route = get_route(
            pickup=(ride.last_latitude, ride.last_longitude),
            drop=(stop.latitude, stop.longitude),
            vehicle_type=VehicleType.CAB,
        )
    except RoutingUnavailableError:
        return None
    cache.set(key, route.duration_s, _ETA_SECONDS)
    return route.duration_s


# Drivers --------------------------------------------------------------------------------------


def driver_rows(partner: PartnerProfile) -> QuerySet[SharedRide]:
    return _with_people(SharedRide.objects.filter(driver=partner)).prefetch_related(
        "bookings__rider", "bookings__passengers"
    )


@dataclass(frozen=True, slots=True)
class EarningsBar:
    day: date
    earned_paise: int


@dataclass(frozen=True, slots=True)
class DriverEarnings:
    earned_paise: int
    paid_paise: int
    rides: int
    passengers: int
    #: One bar a day this week, or a week this month (the day it starts on). None for today.
    bars: tuple[EarningsBar, ...]


def driver_earnings(partner: PartnerProfile, period: str) -> DriverEarnings:
    """What shared rides earned in a period, by the day each trip ended (D24)."""
    today = timezone.localdate()
    if period == "today":
        first, length = today, 1
    elif period == "month":
        first = today.replace(day=1)
        length = (today - first).days + 1
    else:
        first, length = today - timedelta(days=today.weekday()), 7
    since, _ = day_bounds(first)
    entries = PartnerLedgerEntry.objects.filter(partner=partner, created_at__gte=since).filter(
        Q(calculation_snapshot__source="shared_ride")
        | Q(corrects__calculation_snapshot__source="shared_ride")
    )
    by_day: dict[date, int] = {}
    paid = 0
    for entry in entries:
        day = timezone.localdate(entry.created_at)
        by_day[day] = by_day.get(day, 0) + entry.net_paise
        if entry.status == PartnerLedgerEntry.Status.PAID:
            paid += entry.net_paise
    rides = SharedRide.objects.filter(
        driver=partner, status=RideStatus.COMPLETED, completed_at__gte=since
    )
    people = (
        SharedBooking.objects.filter(ride__in=rides, status=BookingStatus.DROPPED).aggregate(
            total=Sum(F("boarded_seats"))
        )["total"]
        or 0
    )
    step = 7 if period == "month" else 1
    bars = (
        ()
        if period == "today"
        else tuple(
            EarningsBar(
                first + timedelta(days=start),
                sum(
                    by_day.get(first + timedelta(days=start + offset), 0) for offset in range(step)
                ),
            )
            for start in range(0, length, step)
        )
    )
    return DriverEarnings(sum(by_day.values()), paid, rides.count(), int(people), bars)


def rated_by_driver(booking_ids: Sequence[UUID]) -> set[UUID]:
    return set(
        SharedRating.objects.filter(
            booking_id__in=booking_ids, side=BookingSide.DRIVER
        ).values_list("booking_id", flat=True)
    )


def unread_for_driver(ride: SharedRide, booking_ids: Sequence[UUID]) -> dict[UUID, int]:
    return dict(
        SharedMessage.objects.filter(booking_id__in=booking_ids, read_at__isnull=True)
        .exclude(sender_id=ride.driver.user_id)
        .values("booking_id")
        .annotate(n=Count("id"))
        .values_list("booking_id", "n")
    )

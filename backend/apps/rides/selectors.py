"""Rides reads. No writes here."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.db.models import (
    Avg,
    BigIntegerField,
    Case,
    Count,
    Exists,
    F,
    OuterRef,
    Q,
    QuerySet,
    Subquery,
    Sum,
    Value,
    When,
)
from django.utils import timezone

from apps.identity.account_status import account_is_closing
from apps.partners.driving_papers import PaperState, paper_state
from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile
from apps.rides import location
from apps.rides.models import (
    KIND_VEHICLE_TYPES,
    TRACKED_RIDE_STATES,
    CaptainDailyFee,
    CaptainDutySession,
    CaptainPass,
    CaptainVehicle,
    Ride,
    RideKind,
    RideRating,
    RideState,
    RideTransition,
)
from apps.rides.routing import RoutingUnavailableError, get_route

__all__ = [
    "EARNINGS_PERIODS",
    "CaptainLive",
    "CaptainStatus",
    "Earnings",
    "active_pass",
    "captain_earnings",
    "captain_live",
    "captain_status",
    "captains_for_operations",
    "due_fees",
    "open_duty_session",
    "queued_pass",
    "recent_drop_places",
    "ride_earnings_between",
    "rider_rides",
]

#: What `approval` says when the partner has not started a captain application.
NOT_STARTED = "NOT_STARTED"


@dataclass(frozen=True, slots=True)
class CaptainStatus:
    approval: str
    is_approved: bool
    vehicle: CaptainVehicle | None
    #: A Daily Pass bought before the daily fee replaced it, still running.
    active_pass: CaptainPass | None
    #: A paid pass waiting for the active one to end (brief §5.8).
    queued_pass: CaptainPass | None
    on_duty: bool
    duty_started_at: datetime | None
    #: Why the captain cannot go on duty, in the order the app should explain them.
    blocked_reasons: list[str]
    server_now: datetime
    #: Days whose fee is still to be paid, oldest first.
    fees_due: list[CaptainDailyFee]
    #: The last duty session, while off duty: why and when it ended, so the app can say so.
    last_duty_end: CaptainDutySession | None = None
    #: The commercial permit private outstation trips need. None for a vehicle that can't take them.
    permit: PaperState | None = None


def queued_pass(partner: PartnerProfile) -> CaptainPass | None:
    return (
        CaptainPass.objects.select_related("plan")
        .filter(partner=partner, status=CaptainPass.Status.QUEUED)
        .first()
    )


def active_pass(partner: PartnerProfile, *, now: datetime | None = None) -> CaptainPass | None:
    """The Daily Pass still running for this captain. Its days carry no daily fee.

    A pass past its end is not active, even before the expiry task has caught up with it.
    """
    return (
        CaptainPass.objects.select_related("plan")
        .filter(
            partner=partner,
            status=CaptainPass.Status.ACTIVE,
            ends_at__gt=now or timezone.now(),
        )
        .first()
    )


def due_fees() -> QuerySet[CaptainDailyFee]:
    """Daily fees still to be paid. A captain with one gets no new rides."""
    return CaptainDailyFee.objects.filter(fee_paise__gt=0, paid_at__isnull=True)


def open_duty_session(partner: PartnerProfile) -> CaptainDutySession | None:
    return CaptainDutySession.objects.filter(partner=partner, ended_at__isnull=True).first()


def captain_status(partner: PartnerProfile) -> CaptainStatus:
    """Where this partner stands as a ride captain, and why they cannot go on duty yet."""
    application = PartnerApplication.objects.filter(
        partner=partner, track=PartnerApplication.Track.RIDE_CAPTAIN
    ).first()
    vehicle = CaptainVehicle.objects.filter(partner=partner).first()
    current_pass = active_pass(partner)
    fees = list(due_fees().filter(partner=partner).order_by("day"))
    session = open_duty_session(partner)
    approval = application.status if application else NOT_STARTED
    is_approved = approval == PartnerApplication.Status.APPROVED and not account_is_closing(
        partner.user_id
    )

    blocked: list[str] = []
    if approval == PartnerApplication.Status.SUSPENDED:
        blocked.append("suspended")
    elif not is_approved:
        blocked.append("not_approved")
    if vehicle is None:
        blocked.append("vehicle_missing")
    if fees:
        blocked.append("fee_due")

    return CaptainStatus(
        approval=approval,
        is_approved=is_approved,
        vehicle=vehicle,
        active_pass=current_pass,
        queued_pass=queued_pass(partner),
        fees_due=fees,
        on_duty=session is not None,
        duty_started_at=session.started_at if session else None,
        blocked_reasons=blocked,
        server_now=timezone.now(),
        permit=paper_state(partner, PartnerDocument.Kind.COMMERCIAL_PERMIT)
        if vehicle is not None and vehicle.vehicle_type in KIND_VEHICLE_TYPES[RideKind.OUTSTATION]
        else None,
        last_duty_end=None
        if session is not None
        else CaptainDutySession.objects.filter(partner=partner, ended_at__isnull=False)
        .order_by("-ended_at")
        .first(),
    )


# --- The rider's live ride (brief §5.7) -------------------------------------------------------

#: The pickup ETA is a Routes call, so it is worked out at most this often per ride.
ETA_CACHE_SECONDS = 30


@dataclass(frozen=True, slots=True)
class CaptainLive:
    position: dict[str, Any] | None
    eta_s: int | None


def captain_live(ride: Ride) -> CaptainLive:
    """Where the captain is, and how long to the pickup, if the server honestly knows.

    Either is None rather than guessed: no fresh ping, Redis down, or Routes down. The ETA is
    only for a captain still on the way.
    """
    if ride.captain_id is None or ride.state not in TRACKED_RIDE_STATES:
        return CaptainLive(position=None, eta_s=None)
    try:
        ping = location.last_position(ride.captain_id)
    except location.LocationStoreError:
        ping = None
    if ping is None:
        return CaptainLive(position=None, eta_s=None)
    position = {
        "latitude": float(ping["latitude"]),
        "longitude": float(ping["longitude"]),
        "heading": float(ping["heading"]) if ping.get("heading") else None,
        "captured_at": ping["captured_at"],
    }
    eta = _pickup_eta_s(ride, position) if ride.state == RideState.CAPTAIN_ASSIGNED else None
    return CaptainLive(position=position, eta_s=eta)


def captain_rating(partner_id: Any) -> float | None:
    """The captain's average stars from riders, to one decimal; None until the first rating."""
    stars = RideRating.objects.filter(ride__captain_id=partner_id, rater_kind="RIDER").aggregate(
        value=Avg("stars")
    )["value"]
    return None if stars is None else round(float(stars), 1)


def _pickup_eta_s(ride: Ride, position: dict[str, Any]) -> int | None:
    key = f"rides:eta:{ride.id}"
    cached = cache.get(key)
    if isinstance(cached, int):
        return cached
    try:
        route = get_route(
            pickup=(Decimal(str(position["latitude"])), Decimal(str(position["longitude"]))),
            drop=(ride.pickup_latitude, ride.pickup_longitude),
            vehicle_type=ride.vehicle_type,
        )
    except RoutingUnavailableError:
        return None
    cache.set(key, route.duration_s, ETA_CACHE_SECONDS)
    return route.duration_s


# --- Captain earnings (brief §5.8: computed, never stored) ------------------------------------

EARNINGS_PERIODS = ("today", "week")


@dataclass(frozen=True, slots=True)
class Earnings:
    period: str
    since: datetime
    rides: int
    earned_paise: int
    cash_collected_paise: int


FARE_KINDS = (RideKind.RIDE, RideKind.RENTAL, RideKind.OUTSTATION)


def ride_earnings_between(
    partner: PartnerProfile, *, since: datetime, until: datetime | None = None
) -> dict[str, int]:
    """Rides finished from `since` up to (not including) `until`.

    `count`, `earned` and `collected` are what the Earnings screen shows. `chargeable` is what the
    daily fee is worked out from: it also counts parcel money the captain has not marked as
    received yet, so marking it late never avoids the fee. Money marked "Not paid" is left out.
    """
    # A ride counts when completed; a parcel also when handed back (it still earned the return leg).
    completed = Q(state=RideState.COMPLETED, completed_at__gte=since)
    handed_back = Q(state=RideState.RETURNED, parcel__returned_at__gte=since)
    if until is not None:
        completed &= Q(completed_at__lt=until)
        handed_back &= Q(parcel__returned_at__lt=until)
    rides = Ride.objects.filter(captain=partner).filter(completed | handed_back)
    collected = Ride.PaymentStatus.COLLECTED

    # A parcel counts only the money actually collected: the fare (with pickup waiting) and the
    # return leg, each only once marked as received.
    def parcel_money(*statuses: str) -> Any:
        return Case(
            When(payment_status__in=statuses, then=F("fare_paise") + F("waiting_paise")),
            default=Value(0),
            output_field=BigIntegerField(),
        ) + Case(
            When(parcel__return_payment_status__in=statuses, then=F("parcel__return_fare_paise")),
            default=Value(0),
            output_field=BigIntegerField(),
        )

    parcel_collected = parcel_money(collected)
    totals = rides.aggregate(
        count=Count("id"),
        earned=Sum(
            Case(
                When(kind__in=FARE_KINDS, then=F("final_fare_paise")),
                default=parcel_collected,
                output_field=BigIntegerField(),
            )
        ),
        chargeable=Sum(
            Case(
                When(kind__in=FARE_KINDS, then=F("final_fare_paise")),
                default=parcel_money(collected, Ride.PaymentStatus.DUE),
                output_field=BigIntegerField(),
            )
        ),
        collected=Sum(
            Case(
                When(kind__in=FARE_KINDS, payment_status=collected, then=F("final_fare_paise")),
                When(kind__in=FARE_KINDS, then=Value(0)),
                default=parcel_collected,
                output_field=BigIntegerField(),
            )
        ),
    )
    return {name: int(value or 0) for name, value in totals.items()}


def captain_earnings(partner: PartnerProfile, *, period: str) -> Earnings:
    """Completed rides since local midnight (`today`) or since Monday (`week`), in India time.

    `earned_paise` is what riders owed for those rides; `cash_collected_paise` is the part the
    captain marked as received.
    """
    local_now = timezone.localtime()
    since = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "week":
        since -= timedelta(days=local_now.weekday())
    totals = ride_earnings_between(partner, since=since)
    return Earnings(
        period=period,
        since=since,
        rides=totals["count"],
        earned_paise=totals["earned"],
        cash_collected_paise=totals["collected"],
    )


def captain_trips(partner: PartnerProfile) -> Any:
    """The captain's trips with everything a Trips row shows, so a page is a handful of queries."""
    return (
        Ride.objects.filter(captain=partner)
        .select_related("quote__rate_card", "rider", "parcel")
        .prefetch_related("ratings")
    )


def trip_earned_paise(ride: Ride) -> int:
    """What one trip adds to the Earnings totals: `captain_earnings`' rules, one ride at a time."""
    if ride.state not in (RideState.COMPLETED, RideState.RETURNED):
        return 0
    if ride.kind in FARE_KINDS:
        return ride.final_fare_paise or 0
    collected = Ride.PaymentStatus.COLLECTED
    total = 0
    if ride.payment_status == collected:
        total += ride.fare_paise + ride.waiting_paise
    parcel = getattr(ride, "parcel", None)
    if parcel is not None and parcel.return_payment_status == collected:
        total += parcel.return_fare_paise or 0
    return total


# --- Rider: recent places ---------------------------------------------------------------------


def rider_rides(rider: Any) -> Any:
    """The rider's own rides with everything a list row shows, so a page is a handful of queries."""
    return (
        Ride.objects.filter(rider=rider)
        .select_related("quote__rate_card", "captain__user", "captain__ride_vehicle")
        .prefetch_related("ratings")
    )


def recent_drop_places(rider: Any) -> list[dict[str, Any]]:
    """The rider's last distinct drop places from completed rides, newest first.

    A rental has no drop, so it never appears. A repeat is the same address at the same spot
    (about 100 m, so two different "Pinned location" drops both stay); the newest one wins.
    """
    rows = (
        Ride.objects.filter(rider=rider, state=RideState.COMPLETED)
        .exclude(kind=RideKind.RENTAL)
        .order_by("-created_at")
        .values_list("drop_label", "drop_latitude", "drop_longitude")
    )
    places: list[dict[str, Any]] = []
    seen: set[tuple[str, float, float]] = set()
    for label, latitude, longitude in rows[: settings.RIDES_RECENT_PLACES_SCAN]:
        name = label.strip().casefold()
        if not name or latitude is None or longitude is None:
            continue
        key = (name, round(float(latitude), 3), round(float(longitude), 3))
        if key in seen:
            continue
        seen.add(key)
        places.append({"label": label, "latitude": latitude, "longitude": longitude})
        if len(places) == settings.RIDES_RECENT_PLACES_LIMIT:
            break
    return places


# --- Operations: the captains list ------------------------------------------------------------


def _scalar(queryset: Any, value: Any) -> Subquery:
    """One aggregate per captain as a subquery, so the list is one query however long it is."""
    return Subquery(queryset.order_by().annotate(value=value).values("value")[:1])


def captains_for_operations() -> Any:
    """Every partner on the captain track, with what Operations checks first."""
    partner = OuterRef("pk")
    return (
        PartnerProfile.objects.filter(application__track=PartnerApplication.Track.RIDE_CAPTAIN)
        .select_related("user", "ride_vehicle")
        .annotate(
            approval=F("application__status"),
            fee_due_paise=_scalar(
                due_fees().filter(partner=partner).values("partner"), Sum("fee_paise")
            ),
            on_duty=Exists(
                CaptainDutySession.objects.filter(partner=partner, ended_at__isnull=True)
            ),
            rides_completed=_scalar(
                Ride.objects.filter(captain=partner, state=RideState.COMPLETED).values("captain"),
                Count("id"),
            ),
            rating=_scalar(
                RideRating.objects.filter(ride__captain=partner, rater_kind="RIDER").values(
                    "ride__captain"
                ),
                Avg("stars"),
            ),
            cancels=_scalar(
                RideTransition.objects.filter(
                    actor=OuterRef("user_id"),
                    actor_kind="CAPTAIN",
                    to_state=RideState.SEARCHING,
                ).values("actor"),
                Count("id"),
            ),
        )
    )

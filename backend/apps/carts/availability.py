"""Partner capacity for a whole slot grid, loaded once.

The window grid asks about roughly a hundred candidate starts across seven days.
Answering each one with its own queries is what made the old grid ignore capacity
altogether, so this module loads everything the answer depends on up front and
then computes in memory.

`partners.selectors.partner_available_during` deliberately is *not* used here. It
issues two queries per call — an exception lookup keyed on `date=` and a rules
lookup keyed on `weekday=`, both of which change with every slot — so a grid built
on it costs hundreds of queries. What it and this module share is
`availability_window_contains`, the pure window rule, so the two can never
disagree about whether a Partner's published schedule covers an occupied range.

The three questions a slot's capacity depends on, and where each is answered:

* *Can this Partner do this work here?* — the eligibility filters, identical to
  `planning._eligible_partner_ids`, resolved once into `partner_ids`.
* *Does their published schedule cover it?* — prefetched rules and exceptions,
  evaluated through the shared window rule.
* *Is something already booked over it?* — prefetched reservations, compared as
  half-open intervals exactly like the database's exclusion constraint.
"""

from __future__ import annotations

import logging
import math
from collections import defaultdict
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo

from django.conf import settings
from django.utils import timezone
from psycopg.types.range import Range

from apps.assignments.models import Reservation
from apps.locations.models import Address, ServiceArea
from apps.locations.services import operating_ranges_for_date
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerAvailabilityRule,
    PartnerLocation,
    PartnerOnlineSession,
    PartnerProfile,
    PartnerPushSubscription,
    PartnerShift,
)
from apps.partners.selectors import availability_window_contains
from common.observability.context import get_request_id

logger = logging.getLogger(__name__)

#: Reservations occupy the visit plus a turnaround gap, so a Partner is never
#: offered two jobs with no travel time between them. One global constant rather
#: than a per-Partner setting: see the design's D7.
TURNAROUND_MINUTES_SETTING = "M1_TURNAROUND_MINUTES"

#: Conservative city-traffic average used for `earliest_reachable`. A fixed
#: constant, not a routing dependency — see the design's §7 and §15.3, which
#: treats per-area calibration as a follow-up once `PartnerLocation` history
#: accumulates.
_URBAN_AVERAGE_SPEED_KMPH = 24
_EARTH_RADIUS_KM = 6371


def _turnaround_minutes() -> int:
    return int(getattr(settings, TURNAROUND_MINUTES_SETTING, 0))


def arrival_window_for_duration(duration_minutes: int) -> int:
    """The arrival window a visit of this duration should be offered in.

    The single implementation of the tiering rule, for the same reason
    `schedule_covers` is the single implementation of the schedule rule: the grid
    (`carts.services.create_booking_windows`) and the value locked onto the
    booking (`carts.services.create_quote`, `carts.planning.create_plan_set`)
    must never disagree about how wide a window is. A Customer who picked a
    30-minute window must not end up with `arrival_window_minutes=60` on their
    Fulfilment Unit.

    Pure and query-free — it reads settings and nothing else, so it is safe to
    call inside the grid's slot loop.
    """

    if duration_minutes <= settings.M1_ARRIVAL_WINDOW_SHORT_THRESHOLD_MINUTES:
        return int(settings.M1_ARRIVAL_WINDOW_SHORT_MINUTES)
    if duration_minutes <= settings.M1_ARRIVAL_WINDOW_LONG_THRESHOLD_MINUTES:
        return int(settings.M1_ARRIVAL_WINDOW_STANDARD_MINUTES)
    return int(settings.M1_ARRIVAL_WINDOW_LONG_MINUTES)


@dataclass(frozen=True, slots=True)
class AvailabilitySnapshot:
    """Everything a slot grid needs, resolved for one area and one skill set.

    Held as plain dicts keyed by Partner id rather than querysets: every accessor
    below runs once per slot, and a queryset would re-hit the database each time.
    """

    area: ServiceArea
    partner_ids: tuple[UUID, ...]
    destination: tuple[Decimal, Decimal] | None
    _partners: dict[UUID, PartnerProfile]
    _rules: dict[UUID, tuple[PartnerAvailabilityRule, ...]]
    _exceptions: dict[UUID, tuple[PartnerAvailabilityException, ...]]
    _reserved: dict[UUID, tuple[tuple[datetime, datetime], ...]]

    def free_partner_ids(self, *, starts_at: datetime, duration_minutes: int) -> tuple[UUID, ...]:
        """Partners who could take a visit of `duration_minutes` starting at `starts_at`."""

        return tuple(
            partner_id
            for partner_id in self.partner_ids
            if self._schedule_allows(
                partner_id, starts_at=starts_at, duration_minutes=duration_minutes
            )
            and not self._is_reserved(
                partner_id, starts_at=starts_at, duration_minutes=duration_minutes
            )
        )

    def capacity(self, *, starts_at: datetime, duration_minutes: int) -> int:
        return len(self.free_partner_ids(starts_at=starts_at, duration_minutes=duration_minutes))

    def location_fix(self, partner_id: UUID) -> PartnerLocation | None:
        """The Partner's latest known position, or None when there isn't a usable one.

        Free of charge — `latest_location` is a one-to-one primary-key relation
        pulled in by `select_related` when the snapshot loaded. A fix past
        `PARTNER_LOCATION_STALE_SECONDS` is worthless for reachability — the
        Partner has typically gone offline since it was captured, and `go_offline`
        leaves the row in place rather than deleting it.
        """

        partner = self._partners.get(partner_id)
        if partner is None:
            return None
        return usable_location_fix(getattr(partner, "latest_location", None))

    def _is_reserved(self, partner_id: UUID, *, starts_at: datetime, duration_minutes: int) -> bool:
        occupied_end = starts_at + timedelta(minutes=duration_minutes + _turnaround_minutes())
        return any(
            # Half-open on both sides, matching the `[)` bounds the exclusion
            # constraint uses: a visit ending exactly when another starts is not
            # an overlap.
            reserved_start < occupied_end and starts_at < reserved_end
            for reserved_start, reserved_end in self._reserved.get(partner_id, ())
        )

    def _schedule_allows(
        self, partner_id: UUID, *, starts_at: datetime, duration_minutes: int
    ) -> bool:
        return schedule_covers(
            area=self.area,
            rules=self._rules.get(partner_id, ()),
            exceptions=self._exceptions.get(partner_id, ()),
            starts_at=starts_at,
            duration_minutes=duration_minutes,
        )


def usable_location_fix(location: PartnerLocation | None) -> PartnerLocation | None:
    """One staleness rule for every caller that reasons about where a Partner is.

    Extracted from `AvailabilitySnapshot.location_fix` when M2 matching needed the same judgement
    without a whole grid snapshot. A second copy of "how old is too old" would drift from this one
    the first time `PARTNER_LOCATION_STALE_SECONDS` moved.
    """

    if location is None:
        return None
    age = timezone.now() - location.captured_at
    if age < timedelta(0) or age > timedelta(seconds=settings.PARTNER_LOCATION_STALE_SECONDS):
        return None
    return location


def earliest_reachable_by_partner_ids(
    *,
    partner_ids: Collection[UUID],
    destination: Address | None,
    now: datetime,
) -> dict[UUID, datetime]:
    """`earliest_reachable` for a bare set of Partner ids, without building a grid snapshot.

    The same commit window and the same travel estimate as `earliest_reachable`, resolved in one
    query. M2 matching asks a narrower question than the A1 grid does — "could this vendor plausibly
    be on site on the requested day at all" — and loading a whole availability snapshot to answer it
    would drag in rules, exceptions and reservations that the day-level question never reads.
    """

    if not partner_ids:
        return {}
    commit = timedelta(minutes=settings.M1_COMMIT_WINDOW_MINUTES)
    fallback = now + commit + timedelta(minutes=settings.M1_DEFAULT_TRAVEL_MINUTES)
    if destination is None:
        return dict.fromkeys(partner_ids, fallback)

    target = (destination.latitude, destination.longitude)
    fixes = {
        location.partner_id: location
        for location in PartnerLocation.objects.filter(partner_id__in=list(partner_ids))
    }
    reachable: dict[UUID, datetime] = {}
    for partner_id in partner_ids:
        fix = usable_location_fix(fixes.get(partner_id))
        reachable[partner_id] = (
            fallback
            if fix is None
            else now + commit + timedelta(minutes=_travel_minutes(fix, target))
        )
    return reachable


def reserved_partner_ids(
    *,
    partner_ids: Collection[UUID],
    starts_at: datetime,
    ends_at: datetime,
) -> frozenset[UUID]:
    """Which of `partner_ids` already hold a live reservation overlapping one range.

    The public form of the rule `_reserved_by_partner` applies inside the grid, exported because M2
    capacity holds must agree with it. Before this, an A1 booking and an M2 soft hold could sit on
    the same Partner on the same day: two different notions of "busy" that never consulted each
    other. `TENTATIVE` and `CONFIRMED` only, matching the statuses the database's exclusion
    constraint treats as live — a `RELEASED` row is history.
    """

    if not partner_ids:
        return frozenset()
    return frozenset(
        Reservation.objects.filter(
            partner_id__in=list(partner_ids),
            status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
            occupied_range__overlap=Range(starts_at, ends_at, "[)"),
        )
        .values_list("partner_id", flat=True)
        .distinct()
    )


def schedule_covers(
    *,
    area: ServiceArea,
    rules: Collection[PartnerAvailabilityRule],
    exceptions: Collection[PartnerAvailabilityException],
    starts_at: datetime,
    duration_minutes: int,
) -> bool:
    """Whether an already-loaded schedule covers one occupied range.

    The single in-memory implementation of the published-schedule rule. Both the
    slot grid and dispatch ranking go through here, so neither can drift from the
    other about what a Partner's calendar says.
    """

    zone = ZoneInfo(area.timezone)
    local_start = starts_at.astimezone(zone)
    local_end = local_start + timedelta(minutes=duration_minutes)

    # A dated exception replaces the weekly rules for that day outright — it is
    # how a Partner takes leave, so falling back to the rules would book them
    # on a day they said they were away.
    exception = next(
        (candidate for candidate in exceptions if candidate.date == local_start.date()),
        None,
    )
    if exception is not None:
        if not exception.is_available or exception.starts_at is None or exception.ends_at is None:
            return False
        return availability_window_contains(
            local_start,
            local_end,
            starts_at=exception.starts_at,
            ends_at=exception.ends_at,
            ends_next_day=exception.ends_next_day,
        )

    return any(
        availability_window_contains(
            local_start,
            local_end,
            starts_at=rule.starts_at,
            ends_at=rule.ends_at,
            ends_next_day=rule.ends_next_day,
        )
        for rule in rules
        if rule.weekday == local_start.weekday()
    )


def schedule_available_partner_ids(
    *,
    partner_ids: Collection[UUID],
    area: ServiceArea,
    starts_at: datetime,
    duration_minutes: int,
) -> frozenset[UUID]:
    """Which of `partner_ids` have published schedules covering one occupied range.

    Two queries for the whole pool, where `partners.selectors.partner_available_during`
    costs two *per Partner*. Dispatch ranking scans an entire service area, so the
    per-Partner form turns one dispatch into hundreds of round trips.
    """

    if not partner_ids:
        return frozenset()
    rules = _rules_by_partner(partner_ids, area=area)
    exceptions = _exceptions_by_partner(partner_ids, area=area)
    return frozenset(
        partner_id
        for partner_id in partner_ids
        if schedule_covers(
            area=area,
            rules=rules.get(partner_id, ()),
            exceptions=exceptions.get(partner_id, ()),
            starts_at=starts_at,
            duration_minutes=duration_minutes,
        )
    )


def load_snapshot(
    *,
    variant_ids: Collection[UUID],
    area: ServiceArea,
    horizon_start: datetime,
    horizon_end: datetime,
    destination: Address | None = None,
    exclude_reservation_id: UUID | None = None,
) -> AvailabilitySnapshot:
    """Resolve capacity inputs for one area and skill set over a date range.

    Four queries regardless of how many slots are later probed: the Partner set,
    their rules, their exceptions, and their reservations. `destination` is the
    Customer's address — carried through for `earliest_reachable` (§7) rather
    than queried again; it costs nothing extra because the caller already holds
    the `Address` row.
    """

    partners = _eligible_partners(variant_ids=variant_ids, area=area)
    return AvailabilitySnapshot(
        area=area,
        partner_ids=tuple(partners),
        destination=(destination.latitude, destination.longitude)
        if destination is not None
        else None,
        _partners=partners,
        _rules=_rules_by_partner(partners, area=area),
        _exceptions=_exceptions_by_partner(partners, area=area),
        _reserved=_reserved_by_partner(
            partners,
            horizon_start=horizon_start,
            horizon_end=horizon_end,
            exclude_reservation_id=exclude_reservation_id,
        ),
    )


def earliest_reachable(
    *, snapshot: AvailabilitySnapshot, partner_id: UUID, now: datetime
) -> datetime:
    """The soonest instant this Partner could plausibly start a visit from `now`.

    Replaces the flat `M1_TODAY_LEAD_TIME_MINUTES` (spec §7) with a per-Partner
    estimate: a fixed commit window (covering search + accept-and-prepare grace)
    plus travel time from their last fresh location fix. Falls back to a
    conservative per-area default when there is no usable fix or no destination
    to travel to — an empty or fully-offline area then behaves exactly as it
    does today.
    """

    commit = timedelta(minutes=settings.M1_COMMIT_WINDOW_MINUTES)
    fix = snapshot.location_fix(partner_id)
    if fix is None or snapshot.destination is None:
        return now + commit + timedelta(minutes=settings.M1_DEFAULT_TRAVEL_MINUTES)
    return now + commit + timedelta(minutes=_travel_minutes(fix, snapshot.destination))


def reachability_by_partner(
    *, snapshot: AvailabilitySnapshot, now: datetime
) -> dict[UUID, datetime]:
    """`earliest_reachable` for every Partner in the snapshot, resolved once.

    Reachability is a function of the Partner and `now` — never of the slot being
    considered. Calling `earliest_reachable` from inside a slot loop therefore
    repeats the same haversine for every candidate start: on a seven-day grid that
    is around a hundred identical computations per Partner, per request. Callers
    that scan a grid should build this map once and index it.
    """

    return {
        partner_id: earliest_reachable(snapshot=snapshot, partner_id=partner_id, now=now)
        for partner_id in snapshot.partner_ids
    }


def _travel_minutes(fix: PartnerLocation, destination: tuple[Decimal, Decimal]) -> int:
    """Straight-line distance at a fixed urban average speed — no routing dependency."""

    distance_km = _haversine_km(
        float(fix.latitude),
        float(fix.longitude),
        float(destination[0]),
        float(destination[1]),
    )
    return math.ceil(distance_km / _URBAN_AVERAGE_SPEED_KMPH * 60)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * _EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def _eligible_partners(
    *, variant_ids: Collection[UUID], area: ServiceArea
) -> dict[UUID, PartnerProfile]:
    """Approved Partners serving this area who hold every skill the visit needs.

    The filters mirror `planning._eligible_partner_ids` exactly. Chaining one
    `filter` per variant is deliberate: a single `variant__in` would match a
    Partner holding *any* of the skills, and a visit needs all of them.
    """

    candidates = PartnerProfile.objects.filter(
        application__status=PartnerApplication.Status.APPROVED,
        service_area_links__service_area=area,
        service_area_links__is_active=True,
    )
    for variant_id in variant_ids:
        candidates = candidates.filter(
            service_links__variant_id=variant_id,
            service_links__is_active=True,
        )
    return {
        partner.id: partner
        for partner in candidates.select_related("latest_location").distinct().order_by("id")
    }


def _rules_by_partner(
    partner_ids: Collection[UUID], *, area: ServiceArea
) -> dict[UUID, tuple[PartnerAvailabilityRule, ...]]:
    grouped: dict[UUID, list[PartnerAvailabilityRule]] = defaultdict(list)
    rules = PartnerAvailabilityRule.objects.filter(
        partner_id__in=list(partner_ids),
        service_area=area,
        is_active=True,
    )
    for rule in rules:
        grouped[rule.partner_id].append(rule)
    return {partner_id: tuple(items) for partner_id, items in grouped.items()}


def _exceptions_by_partner(
    partner_ids: Collection[UUID], *, area: ServiceArea
) -> dict[UUID, tuple[PartnerAvailabilityException, ...]]:
    grouped: dict[UUID, list[PartnerAvailabilityException]] = defaultdict(list)
    exceptions = PartnerAvailabilityException.objects.filter(
        partner_id__in=list(partner_ids),
        service_area=area,
    )
    for exception in exceptions:
        grouped[exception.partner_id].append(exception)
    return {partner_id: tuple(items) for partner_id, items in grouped.items()}


def _reserved_by_partner(
    partners: Collection[UUID],
    *,
    horizon_start: datetime,
    horizon_end: datetime,
    exclude_reservation_id: UUID | None = None,
) -> dict[UUID, tuple[tuple[datetime, datetime], ...]]:
    """Active reservations per Partner, as plain interval tuples.

    Only `TENTATIVE` and `CONFIRMED` count, matching the statuses the database's
    exclusion constraint treats as live. A `RELEASED` row is history.

    `exclude_reservation_id` drops one hold from the picture, and exists for exactly one
    caller: the grid a Customer picks a *new* time from when rescheduling a visit that is
    already booked. That visit's own reservation is about to be moved or released, so counting
    it would have the visit block itself — its current slot would read `NO_CAPACITY` and, in a
    one-Partner area, so would every slot near it.
    """

    grouped: dict[UUID, list[tuple[datetime, datetime]]] = defaultdict(list)
    reservations = Reservation.objects.filter(
        partner_id__in=list(partners),
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
        occupied_range__overlap=Range(horizon_start, horizon_end, "[)"),
    )
    if exclude_reservation_id is not None:
        reservations = reservations.exclude(id=exclude_reservation_id)
    rows = reservations.values_list("partner_id", "occupied_range")
    for partner_id, occupied in rows:
        grouped[partner_id].append((occupied.lower, occupied.upper))
    return {partner_id: tuple(spans) for partner_id, spans in grouped.items()}


@dataclass(frozen=True, slots=True)
class InstantAvailability:
    is_available: bool
    earliest_starts_at: datetime | None
    eta_minutes: int | None
    unavailable_reason: str | None


def compute_instant_availability(  # noqa: PLR0911, PLR0912, PLR0915
    *,
    area: ServiceArea,
    snapshot: AvailabilitySnapshot,
    duration: int,
    now: datetime,
    reachable_at: dict[UUID, datetime] | None = None,
) -> InstantAvailability:
    """Evaluate whether an instant (ASAP) booking can be accepted right now.

    Instant booking rules:
    - At least one eligible partner must be currently online (active PartnerOnlineSession).
    - The partner's arrival (`reachable_at`) must be within `M1_TODAY_LEAD_TIME_MINUTES` of `now`.
    - The service area must be open for `[starts_at, starts_at + duration]`.
    - The partner's published schedule covers `[starts_at, starts_at + duration]`.
    - The partner has no active reservation conflicting with `[starts_at, starts_at + duration]`.
    """
    zone = ZoneInfo(area.timezone)
    local_now = now.astimezone(zone)
    local_date = local_now.date()
    operating_ranges = list(operating_ranges_for_date(area=area, local_date=local_date))

    area_currently_open = any(
        opens_at <= now < closes_at for opens_at, closes_at in operating_ranges
    )

    if not operating_ranges or not area_currently_open:
        return InstantAvailability(
            is_available=False,
            earliest_starts_at=None,
            eta_minutes=None,
            unavailable_reason="OUTSIDE_OPERATING_HOURS",
        )

    if not snapshot.partner_ids:
        return InstantAvailability(
            is_available=False,
            earliest_starts_at=None,
            eta_minutes=None,
            unavailable_reason="NO_CAPACITY",
        )

    feature_push_gated = getattr(settings, "FEATURE_PUSH_GATED_INSTANT", False)

    if not feature_push_gated:
        # Standard heartbeat presence model
        online_partner_ids = set(
            PartnerOnlineSession.objects.filter(
                partner_id__in=snapshot.partner_ids,
                ended_at__isnull=True,
            ).values_list("partner_id", flat=True)
        )

        if not online_partner_ids:
            return InstantAvailability(
                is_available=False,
                earliest_starts_at=None,
                eta_minutes=None,
                unavailable_reason="NO_ONLINE_PARTNERS",
            )
        candidate_partner_ids = online_partner_ids
    else:
        # Push-gated shift model
        active_shift_partner_ids = set(
            PartnerShift.objects.filter(
                partner_id__in=snapshot.partner_ids,
                ended_at__isnull=True,
                scheduled_end_at__gt=now,
            ).values_list("partner_id", flat=True)
        )

        freshness_days = getattr(settings, "PUSH_SUBSCRIPTION_FRESHNESS_DAYS", 30)
        freshness_cutoff = now - timedelta(days=freshness_days)
        push_capable_partner_ids = set(
            PartnerPushSubscription.objects.filter(
                partner_id__in=snapshot.partner_ids,
                is_active=True,
                opted_in=True,
                last_verified_at__gte=freshness_cutoff,
            )
            .exclude(
                permission_state__iexact="denied",
            )
            .values_list("partner_id", flat=True)
        )

        max_loc_age = getattr(settings, "PARTNER_LOCATION_MAX_AGE_MINUTES", 30)
        loc_cutoff = now - timedelta(minutes=max_loc_age)
        fresh_loc_partner_ids = set(
            PartnerLocation.objects.filter(
                partner_id__in=snapshot.partner_ids,
                captured_at__gte=loc_cutoff,
            ).values_list("partner_id", flat=True)
        )

        candidate_partner_ids = (
            active_shift_partner_ids & push_capable_partner_ids & fresh_loc_partner_ids
        )

        excluded_reasons: dict[str, list[str]] = defaultdict(list)
        for pid in snapshot.partner_ids:
            if pid not in active_shift_partner_ids:
                excluded_reasons[str(pid)].append("NO_ACTIVE_SHIFT")
            if pid not in push_capable_partner_ids:
                excluded_reasons[str(pid)].append("NO_PUSH_SUBSCRIPTION")
            if pid not in fresh_loc_partner_ids:
                excluded_reasons[str(pid)].append("STALE_LOCATION")

        logger.info(
            "instant_availability_evaluated",
            extra={
                "feature_push_gated": feature_push_gated,
                "service_area_id": str(area.id),
                "candidate_pool_size": len(snapshot.partner_ids),
                "active_shift_count": len(active_shift_partner_ids),
                "push_capable_count": len(push_capable_partner_ids),
                "fresh_location_count": len(fresh_loc_partner_ids),
                "eligible_candidate_count": len(candidate_partner_ids),
                "excluded_partners": dict(excluded_reasons),
                "request_id": get_request_id() or "",
            },
        )

        if not candidate_partner_ids:
            return InstantAvailability(
                is_available=False,
                earliest_starts_at=None,
                eta_minutes=None,
                unavailable_reason="NO_ONLINE_PARTNERS",
            )

    # A partner paused from instant work after missed visits (`fulfilment.visit_clock`) can be
    # offered no instant job, so they are no instant capacity either: counting them would sell an
    # instant booking nobody may take.
    paused_partner_ids = set(
        PartnerProfile.objects.filter(
            id__in=candidate_partner_ids, instant_paused_until__gt=now
        ).values_list("id", flat=True)
    )
    candidate_partner_ids = set(candidate_partner_ids) - paused_partner_ids
    if not candidate_partner_ids:
        return InstantAvailability(
            is_available=False,
            earliest_starts_at=None,
            eta_minutes=None,
            unavailable_reason="NO_ONLINE_PARTNERS",
        )

    if reachable_at is None:
        reachable_at = reachability_by_partner(snapshot=snapshot, now=now)

    max_lead_time = now + timedelta(minutes=settings.M1_TODAY_LEAD_TIME_MINUTES)
    qualifying_starts: list[datetime] = []

    for partner_id in candidate_partner_ids:
        starts_at = reachable_at.get(partner_id)
        if starts_at is None:
            continue
        for opens_at, closes_at in operating_ranges:
            effective_start = max(starts_at, opens_at)
            if effective_start > max_lead_time:
                continue
            if effective_start + timedelta(minutes=duration) > closes_at:
                continue
            if not snapshot._schedule_allows(
                partner_id, starts_at=effective_start, duration_minutes=duration
            ):
                continue
            if snapshot._is_reserved(
                partner_id, starts_at=effective_start, duration_minutes=duration
            ):
                continue
            qualifying_starts.append(effective_start)

    if qualifying_starts:
        earliest = min(qualifying_starts)
        eta = max(1, math.ceil((earliest - now).total_seconds() / 60))
        return InstantAvailability(
            is_available=True,
            earliest_starts_at=earliest,
            eta_minutes=eta,
            unavailable_reason=None,
        )

    reason = "OUTSIDE_OPERATING_HOURS" if not area_currently_open else "NO_CAPACITY"
    return InstantAvailability(
        is_available=False,
        earliest_starts_at=None,
        eta_minutes=None,
        unavailable_reason=reason,
    )

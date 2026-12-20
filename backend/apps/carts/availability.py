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
from django.db.models import Q
from django.utils import timezone
from psycopg.types.range import Range

from apps.assignments.models import Reservation
from apps.catalog.models import ServiceVariant
from apps.identity.account_status import pending_deletion_user_ids
from apps.locations.models import Address, ServiceArea
from apps.locations.pauses import is_area_paused
from apps.locations.services import operating_ranges_for_date
from apps.partners.coverage import calendar_filter, coverage_filter
from apps.partners.dispatch import (
    accepts_scheduled,
    active_sessions,
    distance_to,
    in_range,
    instant_status,
    scheduled_consent_ids,
)
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerAvailabilityRule,
    PartnerCapability,
    PartnerProfile,
)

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

    project_visit: bool = False
    outside_range: frozenset[UUID] = frozenset()
    #: Partners with an active scheduled-assignment agreement (`dispatch.accepts_scheduled`).
    scheduled_consented: frozenset[UUID] = frozenset()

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

    def _is_reserved(self, partner_id: UUID, *, starts_at: datetime, duration_minutes: int) -> bool:
        occupied_end = starts_at + timedelta(minutes=duration_minutes + _turnaround_minutes())
        return any(
            # Half-open on both sides, matching the `[)` bounds the exclusion
            # constraint uses: a visit ending exactly when another starts is not
            # an overlap.
            reserved_start < occupied_end and starts_at < reserved_end
            for reserved_start, reserved_end in self._reserved.get(partner_id, ())
        )

    def leave_allows(self, partner_id: UUID, starts_at: datetime, duration_minutes: int) -> bool:
        zone = ZoneInfo(self.area.timezone)
        first = starts_at.astimezone(zone).date()
        last = (
            (starts_at + timedelta(minutes=duration_minutes, microseconds=-1))
            .astimezone(zone)
            .date()
        )
        return not any(
            not entry.is_available and first <= entry.date <= last
            for entry in self._exceptions.get(partner_id, ())
        )

    def instant_available_at(
        self, pid: UUID, starts_at: datetime, duration: int, now: datetime, window: int
    ) -> bool:
        return (
            self.leave_allows(pid, starts_at, duration)
            and not self._is_reserved(pid, starts_at=starts_at, duration_minutes=duration)
            and earliest_reachable(snapshot=self, partner_id=pid, now=now)
            <= starts_at + timedelta(minutes=window)
        )

    def instant_candidates(self, now: datetime) -> dict[UUID, float]:
        online = active_sessions(self.partner_ids, now)
        candidates = {}
        for pid in online:
            partner = self._partners[pid]
            km = distance_to(partner, self.destination, instant=True)
            if (
                km is not None
                and instant_status(partner, online=True) is None
                and in_range(partner, km, instant=True)
            ):
                candidates[pid] = km
        return candidates

    def _schedule_allows(
        self, partner_id: UUID, *, starts_at: datetime, duration_minutes: int
    ) -> bool:
        partner = self._partners[partner_id]
        if partner_id in self.outside_range:
            return False
        if self.project_visit and not self._rules.get(partner_id):
            return self.leave_allows(partner_id, starts_at, duration_minutes)
        if not self.project_visit and not accepts_scheduled(
            partner, consented=partner_id in self.scheduled_consented
        ):
            return False
        return schedule_covers(
            area=self.area,
            rules=self._rules.get(partner_id, ()),
            exceptions=self._exceptions.get(partner_id, ()),
            starts_at=starts_at,
            duration_minutes=duration_minutes,
        )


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
    target = (destination.latitude, destination.longitude) if destination else None
    return {
        p.id: _arrival(p, target, now)
        for p in PartnerProfile.objects.filter(id__in=partner_ids).select_related("latest_location")
    }


def _arrival(
    partner: PartnerProfile, target: tuple[Decimal, Decimal] | None, now: datetime
) -> datetime:
    km = distance_to(partner, target, instant=True)
    if km is None:
        km = distance_to(partner, target)
    minutes = (
        math.ceil(km / _URBAN_AVERAGE_SPEED_KMPH * 60)
        if km is not None
        else settings.M1_DEFAULT_TRAVEL_MINUTES
    )
    return now + timedelta(minutes=settings.M1_COMMIT_WINDOW_MINUTES + minutes)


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

    from apps.partners.schedule_windows import schedule_covers as covers  # noqa: PLC0415

    return covers(
        area=area,
        rules=rules,
        exceptions=exceptions,
        starts_at=starts_at,
        duration_minutes=duration_minutes,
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
    project_visit: bool = False,
    exclude_reservation_id: UUID | None = None,
) -> AvailabilitySnapshot:
    """Resolve capacity inputs for one area and skill set over a date range.

    Four queries regardless of how many slots are later probed: the Partner set,
    their rules, their exceptions, and their reservations. `destination` is the
    Customer's address — carried through for `earliest_reachable` (§7) rather
    than queried again; it costs nothing extra because the caller already holds
    the `Address` row.
    """

    partners = _eligible_partners(
        variant_ids=variant_ids, area=area, project_visit=project_visit, destination=destination
    )
    return snapshot_for_pool(
        partners=partners,
        area=area,
        destination=destination,
        horizon_start=horizon_start,
        horizon_end=horizon_end,
        project_visit=project_visit,
        exclude_reservation_id=exclude_reservation_id,
    )


def snapshot_for_pool(
    *,
    partners: dict[UUID, PartnerProfile],
    area: ServiceArea,
    destination: Address | None,
    horizon_start: datetime,
    horizon_end: datetime,
    project_visit: bool = False,
    exclude_reservation_id: UUID | None = None,
    exclude_unit_id: UUID | None = None,
) -> AvailabilitySnapshot:
    target = (destination.latitude, destination.longitude) if destination is not None else None
    return AvailabilitySnapshot(
        outside_range=frozenset(
            p.id for p in partners.values() if not in_range(p, distance_to(p, target))
        ),
        area=area,
        partner_ids=tuple(partners),
        project_visit=project_visit,
        scheduled_consented=frozenset() if project_visit else scheduled_consent_ids(partners),
        destination=target,
        _partners=partners,
        _rules=_rules_by_partner(partners, area=area),
        _exceptions=_exceptions_by_partner(partners, area=area),
        _reserved=_reserved_by_partner(
            partners,
            horizon_start=horizon_start,
            horizon_end=horizon_end,
            exclude_reservation_id=exclude_reservation_id,
            exclude_unit_id=exclude_unit_id,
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

    return _arrival(snapshot._partners[partner_id], snapshot.destination, now)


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


def _eligible_partners(
    *,
    variant_ids: Collection[UUID],
    area: ServiceArea,
    project_visit: bool = False,
    destination: Address | None = None,
) -> dict[UUID, PartnerProfile]:
    """Approved Partners serving this area who hold every skill the visit needs.

    Planning calls the same snapshot loader. Chaining one
    `filter` per variant is deliberate: a single `variant__in` would match a
    Partner holding *any* of the skills, and a visit needs all of them.
    """

    if project_visit and (not area.is_active or is_area_paused(area)):
        return {}
    candidates = (
        PartnerProfile.objects.exclude(user_id__in=pending_deletion_user_ids())
        .filter(
            application__status=PartnerApplication.Status.APPROVED,
        )
        .filter(coverage_filter(area, destination=destination, live=not project_visit))
    )
    for variant_id in variant_ids:
        if project_visit:
            enabled = (
                PartnerCapability.objects.filter(
                    variant_id=variant_id,
                    archetype=ServiceVariant.BookingArchetype.A5_CUSTOM_PROJECT,
                    status=PartnerCapability.Status.APPROVED,
                )
                .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()))
                .filter(Q(service_areas=area) | Q(service_areas__isnull=True))
            )
            candidates = candidates.filter(pk__in=enabled.values("partner_id"))
            continue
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
        calendar_filter(area),
        partner_id__in=list(partner_ids),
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
        calendar_filter(area),
        partner_id__in=list(partner_ids),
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
    exclude_unit_id: UUID | None = None,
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
    if exclude_unit_id is not None:
        reservations = reservations.exclude(fulfilment_unit_id=exclude_unit_id)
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


def compute_instant_availability(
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
    - Going online overrides weekly hours. Explicit days off still apply.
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

    candidate_partner_ids = {} if snapshot.project_visit else snapshot.instant_candidates(now)
    if not candidate_partner_ids:
        return InstantAvailability(False, None, None, "NO_ONLINE_PARTNERS")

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
            if not snapshot.leave_allows(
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

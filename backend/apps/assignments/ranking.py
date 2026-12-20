"""Mode-aware dispatch with recorded, reproducible eligibility and workload factors."""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from statistics import median_low
from typing import Final
from uuid import UUID
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import models
from django.utils import timezone
from psycopg.types.range import Range

from apps.assignments.models import AssignmentAttempt, PartnerOffer, Reservation
from apps.carts.availability import (
    AvailabilitySnapshot,
    earliest_reachable,
    snapshot_for_pool,
)
from apps.carts.models import BookingGroup, FulfilmentUnit
from apps.identity.account_status import pending_deletion_user_ids
from apps.partners.coverage import coverage_filter
from apps.partners.dispatch import (
    accepts_scheduled,
    active_sessions,
    distance_to,
    in_range,
    instant_status,
)
from apps.partners.models import (
    PartnerApplication,
    PartnerProfile,
)

RANKING_POLICY: Final[str] = "travel_band_workload_rotation"
RANKING_POLICY_VERSION: Final[int] = 2


class ExclusionReason(models.TextChoices):
    APPLICATION_NOT_APPROVED = "application_not_approved", "Application not approved"
    VARIANT_NOT_OFFERED = "variant_not_offered", "Variant not offered"
    ALREADY_ATTEMPTED = "already_attempted", "Already attempted for this unit"
    UNAVAILABLE_AT_START = "unavailable_at_start", "Unavailable at the requested start"
    OFFLINE_FOR_SAME_DAY = "OFFLINE_FOR_SAME_DAY", "Offline for a same-day visit"
    NO_ACTIVE_SHIFT = "no_active_shift", "No active shift for instant visit"
    NO_PUSH_SUBSCRIPTION = "no_push_subscription", "No active push subscription"
    NO_ACTIVE_PUSH_SUBSCRIPTION = "NO_ACTIVE_PUSH_SUBSCRIPTION", "No active push subscription"
    PUSH_OPTED_OUT = "PUSH_OPTED_OUT", "Push notifications opted out"
    PUSH_PERMISSION_DENIED = "PUSH_PERMISSION_DENIED", "Push permission denied"
    PUSH_SUBSCRIPTION_STALE = "PUSH_SUBSCRIPTION_STALE", "Push subscription is stale"
    TOO_FAR = "outside_travel_range", "Outside travel range"
    CANNOT_ARRIVE = "cannot_arrive", "Cannot reach the arrival window"
    PENDING_OFFER = "pending_offer", "Has another overlapping offer"
    LOCATION_STALE = "location_stale", "Location fix is stale"
    ALREADY_BOOKED = "already_booked", "Already booked at the requested time"
    #: Paused from instant and same-day offers after missed visits (`fulfilment.visit_clock`).
    INSTANT_PAUSED = "instant_paused", "Paused from instant jobs after missed visits"
    #: Instant jobs only, scheduled jobs paused, or no current agreement to automatic scheduled
    #: assignment (`partners.dispatch.accepts_scheduled`). Named so Operations can see why.
    NOT_ACCEPTING_SCHEDULED = (
        "not_accepting_scheduled",
        "Not accepting scheduled jobs (instant only, paused or not agreed)",
    )


@dataclass(frozen=True, slots=True)
class CandidateEvaluation:
    partner: PartnerProfile
    exclusions: tuple[str, ...]
    factors: dict[str, object] = field(default_factory=dict)

    @property
    def included(self) -> bool:
        return not self.exclusions


@dataclass(frozen=True, slots=True)
class UnitRanking:
    """Every Partner the unit's service area offered, classified and in rank order."""

    evaluations: tuple[CandidateEvaluation, ...]

    @property
    def ordered(self) -> tuple[PartnerProfile, ...]:
        return tuple(item.partner for item in self.evaluations if item.included)

    def provenance(self, *, unit: FulfilmentUnit, selected: PartnerProfile) -> dict[str, object]:
        """Build the Operations-readable record of this decision."""

        factors = {item.partner.id: item.factors for item in self.evaluations}
        ranked: list[dict[str, object]] = [
            {
                "partner_id": str(partner.id),
                "rank": index,
                "factors": factors[partner.id],
            }
            for index, partner in enumerate(self.ordered, start=1)
        ]
        selected_rank = next(
            (entry["rank"] for entry in ranked if entry["partner_id"] == str(selected.id)),
            None,
        )
        return {
            "policy": RANKING_POLICY,
            "policy_version": RANKING_POLICY_VERSION,
            "evaluated_at": timezone.now().isoformat(),
            "pool": {
                "scope": "service_area",
                "service_area_id": str(unit.service_area_id),
                "considered": len(self.evaluations),
            },
            "selected": {"partner_id": str(selected.id), "rank": selected_rank},
            "ranked": ranked,
            "excluded": [
                {"partner_id": str(item.partner.id), "reasons": list(item.exclusions)}
                for item in self.evaluations
                if not item.included
            ],
        }


def unit_variant_ids(unit: FulfilmentUnit) -> tuple[UUID, ...]:
    """The exact set of variants a Partner must offer to serve this whole unit."""

    return tuple(
        unit.lines.filter(cart_item__isnull=False)
        .order_by("position")
        .values_list("cart_item__variant_id", flat=True)
        .distinct()
    )


def is_same_day_unit(*, unit: FulfilmentUnit, now: datetime | None = None) -> bool:
    """Same horizon as reachability (§7): within today's lead-time window from `now`."""

    group = getattr(unit, "booking_group", None)
    if group is not None:
        mode = getattr(group, "booking_mode", None)
        if mode == BookingGroup.BookingMode.INSTANT:
            return True
        if mode == BookingGroup.BookingMode.SCHEDULED:
            return False

    clock = timezone.now() if now is None else now
    return unit.requested_start <= clock + timedelta(minutes=settings.M1_TODAY_LEAD_TIME_MINUTES)


def _workload(
    ids: list[UUID], *, unit: FulfilmentUnit, starts_at: datetime, instant: bool
) -> dict[UUID, int]:
    """Minutes of reserved work on the visit day (instant) or its local Monday-Sunday week."""
    local = starts_at.astimezone(ZoneInfo(unit.service_area.timezone))
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    if not instant:
        start -= timedelta(days=start.weekday())
    end = start + timedelta(days=1 if instant else 7)
    rows = Reservation.objects.filter(
        partner_id__in=ids,
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
        occupied_range__overlap=Range(start, end, "[)"),
    ).exclude(fulfilment_unit=unit)
    minutes: dict[UUID, int] = {}
    for pid, occupied in rows.values_list("partner_id", "occupied_range"):
        work_end = occupied.upper - timedelta(minutes=settings.M1_TURNAROUND_MINUTES)
        overlap = min(end, work_end) - max(start, occupied.lower)
        minutes[pid] = minutes.get(pid, 0) + max(0, int(overlap.total_seconds() // 60))
    return minutes


def _pending_offers(unit: FulfilmentUnit, ids: list[UUID], now: datetime) -> set[UUID]:
    buffer = timedelta(minutes=settings.M1_TURNAROUND_MINUTES)
    end = unit.requested_start + timedelta(minutes=unit.estimated_duration_minutes) + buffer
    rows = PartnerOffer.objects.filter(
        partner_id__in=ids,
        status=PartnerOffer.Status.OFFERED,
        expires_at__gt=now,
        fulfilment_unit__requested_start__lt=end,
    ).exclude(fulfilment_unit=unit)
    return {
        pid
        for pid, start, duration in rows.values_list(
            "partner_id",
            "fulfilment_unit__requested_start",
            "fulfilment_unit__estimated_duration_minutes",
        )
        if start + timedelta(minutes=duration) + buffer > unit.requested_start
    }


def _capacity_reason(
    *,
    unit: FulfilmentUnit,
    start: datetime,
    snapshot: AvailabilitySnapshot,
    pid: UUID,
    instant: bool,
    now: datetime,
) -> str | None:
    duration = unit.estimated_duration_minutes
    if (
        not instant
        and not snapshot.project_visit
        and not accepts_scheduled(
            snapshot._partners[pid], consented=pid in snapshot.scheduled_consented
        )
    ):
        return ExclusionReason.NOT_ACCEPTING_SCHEDULED
    available = (
        snapshot.leave_allows(pid, start, duration)
        if instant
        else snapshot._schedule_allows(pid, starts_at=start, duration_minutes=duration)
    )
    if not available:
        return ExclusionReason.UNAVAILABLE_AT_START
    if snapshot._is_reserved(pid, starts_at=start, duration_minutes=duration):
        return ExclusionReason.ALREADY_BOOKED
    deadline = start + timedelta(minutes=unit.arrival_window_minutes if instant else 0)
    if earliest_reachable(snapshot=snapshot, partner_id=pid, now=now) > deadline:
        return ExclusionReason.CANNOT_ARRIVE
    return None


def _travel_band(km: float | None, instant: bool) -> int | None:
    if km is None:
        return None
    if instant:
        return next((r for r in settings.M1_INSTANT_RADII_KM if km <= r), None)
    return int(km // 5)


def _profile_exclusions(
    partner: PartnerProfile, required: set[UUID], closing: set[UUID]
) -> list[str]:
    reasons: list[str] = []
    app = getattr(partner, "application", None)
    if (
        app is None
        or app.status != PartnerApplication.Status.APPROVED
        or partner.user_id in closing
    ):
        reasons.append(ExclusionReason.APPLICATION_NOT_APPROVED)
    skills = {link.variant_id for link in partner.service_links.all() if link.is_active}
    if not required or not required.issubset(skills):
        reasons.append(ExclusionReason.VARIANT_NOT_OFFERED)
    return reasons


def _last_attempts(ids: list[UUID], *, instant: bool) -> dict[UUID, datetime]:
    mode = BookingGroup.BookingMode.INSTANT if instant else BookingGroup.BookingMode.SCHEDULED
    attempts = AssignmentAttempt.objects.filter(
        candidate_id__in=ids,
        fulfilment_unit__booking_group__booking_mode=mode,
    )
    return {
        row["candidate_id"]: row["at"]
        for row in attempts.values("candidate_id").annotate(at=models.Max("created_at"))
    }


def evaluate_unit_candidates(
    unit: FulfilmentUnit, *, accepting: UUID | None = None, rescheduling_at: datetime | None = None
) -> UnitRanking:
    """Use the same checks for initial dispatch, an acceptance or a new scheduled slot.

    A previous attempt belongs to the initial search. It cannot exclude the partner
    accepting that offer or the partner keeping a booking at a different time.
    """
    now = timezone.now()
    start = rescheduling_at or unit.requested_start
    instant = rescheduling_at is None and is_same_day_unit(unit=unit, now=now)
    area = unit.service_area
    required = set(unit_variant_ids(unit))
    attempted: set[UUID] = set()
    if rescheduling_at is None and accepting is None:
        attempted = set(
            AssignmentAttempt.objects.filter(fulfilment_unit=unit).values_list(
                "candidate_id", flat=True
            )
        )
    pool = (
        PartnerProfile.objects.filter(
            coverage_filter(area, destination=unit.booking_group.address, live=instant)
        )
        .select_related("application", "latest_location")
        .prefetch_related("service_links")
    )
    if accepting is not None:
        pool = pool.filter(pk=accepting)
    profiles = {p.id: p for p in pool}
    ids = list(profiles)
    snapshot = snapshot_for_pool(
        partners=profiles,
        area=area,
        destination=unit.booking_group.address,
        horizon_start=start,
        horizon_end=start
        + timedelta(minutes=unit.estimated_duration_minutes + settings.M1_TURNAROUND_MINUTES),
        exclude_unit_id=unit.id,
    )
    closing = set(
        pending_deletion_user_ids().filter(user_id__in=[p.user_id for p in profiles.values()])
    )
    online = active_sessions(ids, now) if instant else frozenset()
    pending = _pending_offers(unit, ids, now) if instant and accepting is None else set()
    workload = (
        _workload(ids, unit=unit, starts_at=start, instant=instant) if accepting is None else {}
    )
    last = _last_attempts(ids, instant=instant) if accepting is None else {}
    distances = {
        pid: distance_to(partner, snapshot.destination, instant=instant)
        for pid, partner in profiles.items()
    }
    bands = {pid: _travel_band(km, instant) for pid, km in distances.items()}
    known = [
        value
        for pid, value in bands.items()
        if value is not None and pid not in snapshot.outside_range
    ]
    # Legacy profiles have no recorded base. Keep them in rotation at the pool's
    # middle priority, without claiming an unmeasured distance.
    middle = median_low(known) if known else None
    ranked = []
    for pid, partner in profiles.items():
        reasons = _profile_exclusions(partner, required, closing)
        if pid in attempted:
            reasons.append(ExclusionReason.ALREADY_ATTEMPTED)
        if pid in pending:
            reasons.append(ExclusionReason.PENDING_OFFER)
        if instant and (reason := instant_status(partner, online=pid in online)):
            reasons.append(reason)
        km = distances[pid]
        if not reasons and not in_range(partner, km, instant=instant):
            reasons.append(ExclusionReason.TOO_FAR)
        if not reasons and (
            reason := _capacity_reason(
                unit=unit, start=start, snapshot=snapshot, pid=pid, instant=instant, now=now
            )
        ):
            reasons.append(reason)
        band = bands[pid]
        minutes = workload.get(pid, 0)
        recent = last.get(pid)
        stamp = recent.timestamp() if recent else float("-inf")
        rotation = (stamp, minutes) if instant else (minutes, stamp)
        factors: dict[str, object] = {
            "distance_band": band,
            "booked_minutes": minutes,
            "last_attempt_at": recent.isoformat() if recent else None,
            "tiebreak_partner_id": str(pid),
        }
        priority = band if band is not None else middle
        key = (priority is None, priority, *rotation, str(pid))
        ranked.append(
            (key, CandidateEvaluation(partner=partner, exclusions=tuple(reasons), factors=factors))
        )
    return UnitRanking(tuple(item for _, item in sorted(ranked, key=lambda pair: pair[0])))

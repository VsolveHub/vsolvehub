"""Deterministic candidate ordering, recorded so Operations can explain it.

There is no business ranking in M1. Candidate order is a stable sort on Partner UUID —
arbitrary, but reproducible. Explainability here is therefore not about justifying a
score, because no code computes one. It is about recording honestly what actually decided
the order, and giving every Partner who was considered and passed over a named reason
rather than silent absence from a queryset.

The pool is bounded to the unit's service area on purpose. A wider pool would be both
unbounded to compute and a disclosure of Partner identities with no bearing on the job.
The boundary is written into the document so a reader can see where the explanation stops.

Same-day units also require an active `PartnerOnlineSession` (spec §11.1). Advance
units do not — nobody toggles online on Sunday for a Tuesday job. The boundary is the
same horizon as reachability: `requested_start <= now + M1_TODAY_LEAD_TIME_MINUTES`.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final
from uuid import UUID

from django.conf import settings
from django.db import models
from django.utils import timezone
from psycopg.types.range import Range

from apps.assignments.models import AssignmentAttempt, Reservation
from apps.carts.availability import schedule_available_partner_ids
from apps.carts.models import BookingGroup, FulfilmentUnit
from apps.identity.account_status import account_is_closing, pending_deletion_user_ids
from apps.mobile.models import PushDevice
from apps.partners.models import (
    PartnerApplication,
    PartnerLocation,
    PartnerOnlineSession,
    PartnerProfile,
    PartnerPushSubscription,
    PartnerShift,
)

logger = logging.getLogger(__name__)

RANKING_POLICY: Final[str] = "service_area_stable_uuid"
RANKING_POLICY_VERSION: Final[int] = 1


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
    LOCATION_STALE = "location_stale", "Location fix is stale"
    ALREADY_BOOKED = "already_booked", "Already booked at the requested time"
    #: Paused from instant and same-day offers after missed visits (`fulfilment.visit_clock`).
    INSTANT_PAUSED = "instant_paused", "Paused from instant jobs after missed visits"


@dataclass(frozen=True, slots=True)
class CandidateEvaluation:
    partner: PartnerProfile
    exclusions: tuple[str, ...]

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

        ranked: list[dict[str, object]] = [
            {
                "partner_id": str(partner.id),
                "rank": index,
                "factors": {"tiebreak_partner_id": str(partner.id)},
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


def _exclusions_for(  # noqa: PLR0912
    *,
    candidate: PartnerProfile,
    required: frozenset[str],
    attempted: frozenset[str],
    online_partner_ids: frozenset[UUID],
    require_online: bool,
    feature_push_gated: bool,
    active_shift_ids: frozenset[UUID],
    push_capable_ids: frozenset[UUID],
    fresh_location_ids: frozenset[UUID],
    schedule_available_ids: frozenset[UUID],
    booked_ids: frozenset[UUID],
    closing_user_ids: frozenset[UUID] | None = None,
    freshness_cutoff: datetime | None = None,
    unit_id: UUID | None = None,
    now: datetime | None = None,
) -> tuple[str, ...]:
    reasons: list[str] = []
    application = getattr(candidate, "application", None)
    closing = (
        candidate.user_id in closing_user_ids
        if closing_user_ids is not None
        else account_is_closing(candidate.user_id)
    )
    if application is None or closing or application.status != PartnerApplication.Status.APPROVED:
        reasons.append(ExclusionReason.APPLICATION_NOT_APPROVED)
    offered = {str(link.variant_id) for link in candidate.service_links.all() if link.is_active}
    if not required or not required.issubset(offered):
        reasons.append(ExclusionReason.VARIANT_NOT_OFFERED)
    if str(candidate.id) in attempted:
        reasons.append(ExclusionReason.ALREADY_ATTEMPTED)

    paused_until = candidate.instant_paused_until
    if require_online and paused_until is not None and paused_until > (now or timezone.now()):
        reasons.append(ExclusionReason.INSTANT_PAUSED)
    elif require_online:
        if feature_push_gated:
            if candidate.id not in active_shift_ids:
                reasons.append(ExclusionReason.NO_ACTIVE_SHIFT)
            elif candidate.id not in push_capable_ids:
                sub = (
                    PartnerPushSubscription.objects.filter(partner_id=candidate.id)
                    .order_by("-updated_at")
                    .first()
                )
                if sub is None:
                    reasons.append(ExclusionReason.NO_ACTIVE_PUSH_SUBSCRIPTION)
                    logger.info(
                        "dispatch_candidate_excluded_no_active_subscription",
                        extra={
                            "partner_id": str(candidate.id),
                            "unit_id": str(unit_id) if unit_id else "",
                            "exclusion_reason": "NO_ACTIVE_PUSH_SUBSCRIPTION",
                        },
                    )
                elif sub.permission_state.lower() == "denied":
                    reasons.append(ExclusionReason.PUSH_PERMISSION_DENIED)
                    logger.info(
                        "dispatch_candidate_excluded_permission_denied",
                        extra={
                            "partner_id": str(candidate.id),
                            "unit_id": str(unit_id) if unit_id else "",
                            "exclusion_reason": "PUSH_PERMISSION_DENIED",
                        },
                    )
                elif not sub.opted_in or not sub.is_active:
                    reasons.append(ExclusionReason.PUSH_OPTED_OUT)
                    logger.info(
                        "dispatch_candidate_excluded_opted_out",
                        extra={
                            "partner_id": str(candidate.id),
                            "unit_id": str(unit_id) if unit_id else "",
                            "exclusion_reason": "PUSH_OPTED_OUT",
                        },
                    )
                elif freshness_cutoff and sub.last_verified_at < freshness_cutoff:
                    reasons.append(ExclusionReason.PUSH_SUBSCRIPTION_STALE)
                    logger.info(
                        "dispatch_candidate_excluded_stale_subscription",
                        extra={
                            "partner_id": str(candidate.id),
                            "unit_id": str(unit_id) if unit_id else "",
                            "exclusion_reason": "PUSH_SUBSCRIPTION_STALE",
                        },
                    )
                else:
                    reasons.append(ExclusionReason.NO_ACTIVE_PUSH_SUBSCRIPTION)
                    logger.info(
                        "dispatch_candidate_excluded_no_active_subscription",
                        extra={
                            "partner_id": str(candidate.id),
                            "unit_id": str(unit_id) if unit_id else "",
                            "exclusion_reason": "NO_ACTIVE_PUSH_SUBSCRIPTION",
                        },
                    )
            elif candidate.id not in fresh_location_ids:
                reasons.append(ExclusionReason.LOCATION_STALE)
        elif candidate.id not in online_partner_ids:
            reasons.append(ExclusionReason.OFFLINE_FOR_SAME_DAY)

    # Availability is read last so a Partner excluded for the wrong service is not also
    # reported as unavailable.
    if not reasons and candidate.id not in schedule_available_ids:
        reasons.append(ExclusionReason.UNAVAILABLE_AT_START)
    if not reasons and candidate.id in booked_ids:
        reasons.append(ExclusionReason.ALREADY_BOOKED)
    return tuple(reasons)


def _booked_partner_ids(*, unit: FulfilmentUnit, partner_ids: list[UUID]) -> frozenset[UUID]:
    """Partners in the pool holding a live reservation that overlaps this unit's occupied range.

    Widened by `M1_TURNAROUND_MINUTES`, the same range `directly_assign` and `accept_unit_offer`
    write and the planner's `_eligible_partner_ids` probes, so a Partner ranking treats as free is
    one the exclusion constraint will accept. The unit's own holds are left out: a held unit's
    Partner is not busy with somebody else, and Operations reads this ranking for held units.
    """

    if not partner_ids:
        return frozenset()
    occupied = Range(
        unit.requested_start,
        unit.requested_start
        + timedelta(minutes=unit.estimated_duration_minutes + settings.M1_TURNAROUND_MINUTES),
        "[)",
    )
    return frozenset(
        Reservation.objects.filter(
            partner_id__in=partner_ids,
            status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
            occupied_range__overlap=occupied,
        )
        .exclude(fulfilment_unit=unit)
        .values_list("partner_id", flat=True)
        .distinct()
    )


def evaluate_unit_candidates(unit: FulfilmentUnit) -> UnitRanking:
    """Classify every Partner in the unit's service area as ranked or excluded."""

    required = frozenset(str(value) for value in unit_variant_ids(unit))
    attempted = frozenset(
        str(value)
        for value in AssignmentAttempt.objects.filter(fulfilment_unit=unit).values_list(
            "candidate_id", flat=True
        )
    )
    pool = list(
        PartnerProfile.objects.filter(
            service_area_links__service_area=unit.service_area,
            service_area_links__is_active=True,
        )
        .select_related("application")
        .prefetch_related("service_links")
        .distinct()
        .order_by("id")
    )
    pool_ids = [partner.id for partner in pool]
    require_online = is_same_day_unit(unit=unit)
    feature_push_gated = getattr(settings, "FEATURE_PUSH_GATED_INSTANT", False)
    now = timezone.now()
    freshness_days = getattr(settings, "PUSH_SUBSCRIPTION_FRESHNESS_DAYS", 30)
    freshness_cutoff = now - timedelta(days=freshness_days) if feature_push_gated else None

    online_partner_ids: frozenset[UUID] = frozenset()
    active_shift_ids: frozenset[UUID] = frozenset()
    push_capable_ids: frozenset[UUID] = frozenset()
    fresh_location_ids: frozenset[UUID] = frozenset()

    if require_online and pool_ids:
        if feature_push_gated:
            now = timezone.now()
            active_shift_ids = frozenset(
                PartnerShift.objects.filter(
                    partner_id__in=pool_ids,
                    ended_at__isnull=True,
                    scheduled_end_at__gt=now,
                ).values_list("partner_id", flat=True)
            )
            web_push_ids = frozenset(
                PartnerPushSubscription.objects.filter(
                    partner_id__in=pool_ids,
                    is_active=True,
                    opted_in=True,
                    last_verified_at__gte=freshness_cutoff,
                )
                .exclude(
                    permission_state__iexact="denied",
                )
                .values_list("partner_id", flat=True)
            )
            # PartnerPushSubscription above holds the partner app's OneSignal subscriptions too
            # (platform ANDROID/IOS). Expo devices count only while that path is the one in use.
            mobile_push_ids: frozenset[UUID] = (
                frozenset(
                    PushDevice.objects.filter(
                        user__partner_profile__id__in=pool_ids,
                        disabled_at__isnull=True,
                        session__revoked_at__isnull=True,
                        session__expires_at__gt=now,
                    ).values_list("user__partner_profile__id", flat=True)
                )
                if getattr(settings, "MOBILE_PUSH_PROVIDER", "") != "onesignal"
                else frozenset()
            )
            push_capable_ids = web_push_ids | mobile_push_ids
            max_age = getattr(settings, "PARTNER_LOCATION_MAX_AGE_MINUTES", 30)
            fresh_location_ids = frozenset(
                PartnerLocation.objects.filter(
                    partner_id__in=pool_ids,
                    captured_at__gte=now - timedelta(minutes=max_age),
                ).values_list("partner_id", flat=True)
            )
        else:
            online_partner_ids = frozenset(
                PartnerOnlineSession.objects.filter(
                    partner_id__in=pool_ids,
                    ended_at__isnull=True,
                ).values_list("partner_id", flat=True)
            )

    schedule_available_ids = schedule_available_partner_ids(
        partner_ids=pool_ids,
        area=unit.service_area,
        starts_at=unit.requested_start,
        duration_minutes=unit.estimated_duration_minutes,
    )
    booked_ids = _booked_partner_ids(unit=unit, partner_ids=pool_ids)

    # One bounded lookup, rather than a deletion query for every candidate.
    closing_user_ids = frozenset(
        pending_deletion_user_ids().filter(user_id__in=[candidate.user_id for candidate in pool])
    )
    evaluations: list[CandidateEvaluation] = []
    for candidate in pool:
        exclusions = _exclusions_for(
            candidate=candidate,
            required=required,
            attempted=attempted,
            online_partner_ids=online_partner_ids,
            require_online=require_online,
            feature_push_gated=feature_push_gated,
            active_shift_ids=active_shift_ids,
            push_capable_ids=push_capable_ids,
            fresh_location_ids=fresh_location_ids,
            schedule_available_ids=schedule_available_ids,
            booked_ids=booked_ids,
            closing_user_ids=closing_user_ids,
            freshness_cutoff=now
            - timedelta(days=getattr(settings, "PUSH_SUBSCRIPTION_FRESHNESS_DAYS", 30))
            if feature_push_gated
            else None,
            unit_id=unit.id,
            now=now,
        )
        if not exclusions:
            logger.info(
                "instant_candidate_included",
                extra={
                    "partner_id": str(candidate.id),
                    "unit_id": str(unit.id),
                },
            )
        else:
            logger.info(
                "instant_candidate_excluded",
                extra={
                    "partner_id": str(candidate.id),
                    "unit_id": str(unit.id),
                    "reasons": list(exclusions),
                },
            )
        evaluations.append(CandidateEvaluation(partner=candidate, exclusions=exclusions))

    return UnitRanking(evaluations=tuple(evaluations))

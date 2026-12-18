"""Server-side travel and live presence rules. A base never stands in for a GPS fix."""

import math
from collections.abc import Collection
from datetime import datetime, timedelta
from decimal import Decimal
from uuid import UUID

from django.conf import settings
from django.db.models import Q, QuerySet
from django.utils import timezone

from apps.partners.models import (
    PartnerConsent,
    PartnerLocation,
    PartnerOnlineSession,
    PartnerProfile,
    PartnerPushSubscription,
)

_EARTH_RADIUS_KM = 6371
Point = tuple[Decimal, Decimal]

#: The partner's own recorded agreement that scheduled jobs are assigned to them during their
#: saved hours without a per-job offer, even while they are offline. A `PartnerConsent` receipt
#: (time, hashed IP and device) is the evidence; a client checkbox alone never is. Bump the
#: version when the agreement's wording changes, and partners are asked again.
SCHEDULED_CONSENT_PURPOSE = "scheduled-auto-assignment"
SCHEDULED_CONSENT_VERSION = "2026-12-18"


def scheduled_consent_ids(ids: Collection[UUID]) -> frozenset[UUID]:
    """Partners holding an active receipt for the current scheduled-assignment agreement."""
    if not ids:
        return frozenset()
    return frozenset(
        PartnerConsent.objects.filter(
            partner_id__in=list(ids),
            purpose=SCHEDULED_CONSENT_PURPOSE,
            document_version=SCHEDULED_CONSENT_VERSION,
            withdrawn_at__isnull=True,
        ).values_list("partner_id", flat=True)
    )


def accepts_scheduled(partner: PartnerProfile, *, consented: bool | None = None) -> bool:
    """One rule for scheduled auto-assignment: opted in, not paused, not instant-only."""
    if partner.instant_only or partner.scheduled_paused:
        return False
    if consented is None:
        consented = partner.id in scheduled_consent_ids([partner.id])
    return consented


def usable_location_fix(location: PartnerLocation | None) -> PartnerLocation | None:
    """One location freshness and accuracy rule for every booking path."""
    if (
        location is None
        or not 0 < location.accuracy_m <= settings.PARTNER_LOCATION_MAX_ACCURACY_METERS
    ):
        return None
    age = timezone.now() - location.captured_at
    return (
        location
        if timedelta() <= age <= timedelta(seconds=settings.PARTNER_LOCATION_STALE_SECONDS)
        else None
    )


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * _EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def phone_subscriptions() -> QuerySet[PartnerPushSubscription]:
    if settings.MOBILE_PUSH_PROVIDER != "onesignal":
        return PartnerPushSubscription.objects.none()
    return PartnerPushSubscription.objects.filter(
        platform__in=(
            PartnerPushSubscription.Platform.ANDROID,
            PartnerPushSubscription.Platform.IOS,
        ),
        opted_in=True,
        is_active=True,
        last_verified_at__gte=timezone.now()
        - timedelta(days=settings.PUSH_SUBSCRIPTION_FRESHNESS_DAYS),
    ).exclude(permission_state__iexact="denied")


def active_sessions(ids: Collection[UUID], now: datetime) -> frozenset[UUID]:
    """An ended session is final. Bound stale DB rows even between expiry sweeps."""
    short = now - timedelta(
        seconds=settings.PARTNER_PRESENCE_TTL_SECONDS + settings.PARTNER_PRESENCE_DB_TOUCH_SECONDS
    )
    long = now - timedelta(seconds=settings.PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS)
    sessions = PartnerOnlineSession.objects.filter(
        partner_id__in=ids, ended_at__isnull=True
    ).filter(
        Q(last_persisted_heartbeat_at__gte=short)
        | Q(
            last_persisted_heartbeat_at__gte=long,
            partner_id__in=phone_subscriptions().values("partner_id"),
        )
    )
    return frozenset(sessions.values_list("partner_id", flat=True))


def instant_status(partner: PartnerProfile, *, online: bool | None = None) -> str | None:
    now = timezone.now()
    reporting = online is None
    if reporting:
        online = partner.id in active_sessions([partner.id], now)
    if not online:
        return "OFFLINE_FOR_SAME_DAY"
    if partner.instant_paused_until and partner.instant_paused_until > now:
        return "instant_paused"
    if usable_location_fix(getattr(partner, "latest_location", None)) is None:
        return "location_stale"
    if reporting and off_today(partner, now):
        # Pool matching uses the actual job interval and its own area's calendar.
        # Report a global block only when every active area is off today.
        return "on_leave"
    return None


def off_today(partner: PartnerProfile, now: datetime) -> bool:
    """Whether today is a day off in every one of the Partner's active areas."""
    days_off = partner.availability_exceptions.filter(
        date=timezone.localdate(now), is_available=False
    ).values("service_area_id")
    return (
        not partner.service_area_links.filter(is_active=True)
        .exclude(service_area_id__in=days_off)
        .exists()
        and days_off.exists()
    )


def distance_to(
    partner: PartnerProfile, destination: Point | None, *, instant: bool = False
) -> float | None:
    if destination is None:
        return None
    if instant:
        fix = usable_location_fix(getattr(partner, "latest_location", None))
        if fix is None:
            return None
        lat, lon = fix.latitude, fix.longitude
    elif partner.base_latitude is not None and partner.base_longitude is not None:
        lat, lon = partner.base_latitude, partner.base_longitude
    else:
        return None
    return _haversine_km(float(lat), float(lon), float(destination[0]), float(destination[1]))


def in_range(partner: PartnerProfile, km: float | None, *, instant: bool = False) -> bool:
    if instant and (km is None or km > settings.M1_INSTANT_RADII_KM[-1]):
        return False
    return partner.travel_radius_km is None or (km is not None and km <= partner.travel_radius_km)

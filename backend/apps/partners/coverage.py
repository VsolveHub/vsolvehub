"""Location-based service coverage. PIN points describe the preview, never a job boundary."""

import logging
import re
from decimal import Decimal
from typing import Any
from uuid import UUID

from django.conf import settings
from django.core.cache import cache
from django.db.models import Exists, OuterRef, Q, Subquery
from kombu.exceptions import OperationalError  # type: ignore[import-untyped]
from rest_framework import serializers

from apps.locations.geocoding import GeocodingError, reverse_geocode, search_places
from apps.locations.models import Address, PostalCode, ServiceArea, ServiceAreaPostalCode
from apps.locations.pauses import paused_area_slugs
from apps.partners.dispatch import _haversine_km
from apps.partners.models import PartnerProfile, PartnerServiceArea

logger = logging.getLogger(__name__)
_INDIA_LATITUDE_BOUNDS = (6, 38)
_INDIA_LONGITUDE_BOUNDS = (68, 98)
_MIN_KM_PER_DEGREE = 80


def confirm_pin(base: dict[str, Any]) -> None:
    """Verify the PIN against the same server geocoder used by both clients."""
    try:
        result = reverse_geocode(latitude=base["base_latitude"], longitude=base["base_longitude"])
    except GeocodingError as exc:
        raise serializers.ValidationError(
            "Could not confirm the starting place. Try again."
        ) from exc
    if result.country_code != "IN" or result.postal_code.strip() != base["base_postal_code"]:
        raise serializers.ValidationError("The PIN does not match this starting point.")


#: Cached when the geocoder answered but could not place a PIN. A stable fact, unlike a failed
#: lookup (`False`, retried after a minute): the PIN is left out of the preview without marking
#: every preview incomplete. Coverage itself never depends on it; jobs use the customer's address.
_UNPLACED = "unplaced"


def _key(code: str) -> str:
    return f"coverage:pin:{settings.GEOCODING_PROVIDER}:{code}"


def locate_postal_codes(codes: list[str]) -> None:
    """Resolve public PINs only, outside draft writes and the booking path."""
    for pin in PostalCode.objects.filter(code__in=codes, is_active=True):
        key = _key(pin.code)
        if cache.get(key) is not None:
            continue
        try:
            results = search_places(query=f"{pin.code}, {pin.city}, {pin.state}, India")
        except GeocodingError:
            cache.set(key, False, timeout=60)
            continue
        match = next((r for r in results if re.search(rf"\b{pin.code}\b", r.label)), None)
        cache.set(
            key,
            (match.latitude, match.longitude) if match else _UNPLACED,
            timeout=settings.GEOCODING_CACHE_SECONDS,
        )


def _km_from_base(base: dict[str, Any], point: tuple[float, float]) -> float:
    return _haversine_km(
        float(base["base_latitude"]),
        float(base["base_longitude"]),
        float(point[0]),
        float(point[1]),
    )


def nearby_areas(
    base: dict[str, Any], *, partner: PartnerProfile | None, refresh: bool = False
) -> tuple[list[ServiceArea], bool]:
    """Include the confirmed origin even if its PIN's representative point is far away."""
    links = ServiceAreaPostalCode.objects.filter(
        postal_code__is_active=True,
        service_area__is_active=True,
        service_area__is_accepting_partners=True,
    ).select_related("postal_code", "service_area")
    if partner:
        links = links.exclude(
            service_area_id__in=partner.service_area_links.filter(is_active=False).values(
                "service_area_id"
            )
        )
    paused, all_paused = paused_area_slugs()
    if all_paused:
        return [], False
    rows = list(links.exclude(service_area__slug__in=paused))
    keys = {_key(link.postal_code.code) for link in rows}
    points = cache.get_many(keys)
    incomplete = False
    missing: set[str] = set()
    found: dict[UUID, tuple[float, ServiceArea]] = {}
    for link in rows:
        code = link.postal_code.code
        point = (0.0, 0.0) if code == base["base_postal_code"] else points.get(_key(code))
        if point is None:
            missing.add(code)
            continue
        if point == _UNPLACED:
            continue
        if not point:
            incomplete = True
            continue
        km = 0.0 if code == base["base_postal_code"] else _km_from_base(base, point)
        if km <= base["travel_radius_km"] and (
            link.service_area_id not in found or km < found[link.service_area_id][0]
        ):
            found[link.service_area_id] = (km, link.service_area)
    if refresh and missing:
        cold = [
            code for code in sorted(missing) if cache.add(_key(code) + ":queued", 1, timeout=60)
        ]
        if len(cold) == 1:
            # A single cold lookup also works in local development without a worker.
            locate_postal_codes(cold)
            return nearby_areas(base, partner=partner)
        from apps.partners.tasks import refresh_postal_codes  # noqa: PLC0415

        try:
            for index in range(0, len(cold), 10):
                refresh_postal_codes.delay(cold[index : index + 10])
        except OperationalError:
            logger.warning("Could not queue the service area preview refresh", exc_info=True)
    ordered = sorted(found.values(), key=lambda pair: (pair[0], pair[1].name))
    return [area for _, area in ordered], incomplete or bool(missing)


def _near_destination(destination: Address, *, live: bool) -> Q:
    """Cheap superset of the largest dispatch circle for Indian addresses.

    Within India's latitude range one degree spans more than 80 km on either axis.
    Exact distance, including a partner's smaller limit, is checked by the caller.
    """
    lat, lon = destination.latitude, destination.longitude
    if lat is None or lon is None:
        return Q()
    south, north = _INDIA_LATITUDE_BOUNDS
    west, east = _INDIA_LONGITUDE_BOUNDS
    if not (south <= lat <= north and west <= lon <= east):
        return Q()
    lat, lon = Decimal(str(lat)), Decimal(str(lon))
    span = Decimal(max(PartnerProfile.TRAVEL_RADII_KM)) / _MIN_KM_PER_DEGREE
    nearby = Q(
        base_latitude__range=(lat - span, lat + span),
        base_longitude__range=(lon - span, lon + span),
    )
    if live:
        nearby |= Q(
            latest_location__latitude__range=(lat - span, lat + span),
            latest_location__longitude__range=(lon - span, lon + span),
        )
    return nearby


def coverage_filter(
    area: ServiceArea | None, *, destination: Address | None = None, live: bool = False
) -> Q:
    """An explicitly disabled link wins. A newly opened area needs no backfill.

    Callers still enforce distance against the actual job, service scope and approval.
    """
    if area is None or not area.is_active:
        return Q(pk__in=[])
    links = PartnerServiceArea.objects.filter(partner_id=OuterRef("pk"))
    target = links.filter(service_area=area)
    explicit = Q(Exists(target.filter(is_active=True)))
    if not area.is_accepting_partners:
        return explicit
    nearby = _near_destination(destination, live=live) if destination is not None else Q()
    return explicit | (
        Q(base_postal_code__gt="", travel_radius_km__isnull=False)
        & nearby
        & Q(Exists(links.filter(is_active=True)))
        & ~Q(Exists(target))
    )


def serves_area(partner: PartnerProfile, area: ServiceArea | None) -> bool:
    return PartnerProfile.objects.filter(coverage_filter(area), pk=partner.pk).exists()


def calendar_filter(area: ServiceArea) -> Q:
    """Linked areas retain their own hours. Extra areas use the existing shared week."""
    links = PartnerServiceArea.objects.filter(partner_id=OuterRef("partner_id"))
    source = links.filter(is_active=True).order_by("enabled_at", "pk").values("service_area_id")[:1]
    target = links.filter(service_area=area)
    linked = Q(service_area=area) & (
        Q(partner__base_postal_code="") | Q(Exists(target.filter(is_active=True)))
    )
    return linked | (
        Q(partner__base_postal_code__gt="", service_area_id=Subquery(source)) & ~Q(Exists(target))
    )

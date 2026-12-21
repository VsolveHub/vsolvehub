"""A Partner adds a PIN code themselves (contract 1.162.0).

Until now only Operations added an area after approval, and the partner apps offered a WhatsApp
message instead. The rules are the ones Operations already use:

* An open area covering the PIN is added at once, with the weekly hours the Partner already keeps
  (`add_area_to_approved_partner`).
* A PIN no open area covers is saved as a request in the queue Operations already work
  (`PartnerAreaRequest`); their Notify adds it when the area opens, the same as at registration.

The Partner's side of it has four limits:

* An area Operations switched off for this Partner (an inactive link), a PIN they marked not
  valid, or an open area that offers none of the Partner's work is never added from the app. The
  answer is "talk to us".
* A PIN farther than the travel distance from the starting point is not added beside it. Scheduled
  jobs are measured from the starting point (`dispatch.in_range`), so that area would never send
  work. The Partner is asked whether they work from there now; only ``move_base`` moves it.
* A Partner with no hours anywhere confirms a week first. Hours are never invented here.
* At most five PINs wait at a time, the same as at registration.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import time
from decimal import Decimal
from typing import Any

from django.db import models, transaction
from django.utils import timezone

from apps.identity.account_status import account_is_closing
from apps.identity.models import User
from apps.locations.geocoding import GeocodingError, reverse_geocode, search_places
from apps.locations.models import (
    PostalCode,
    ServiceArea,
    ServiceAreaPostalCode,
    ServiceAreaService,
)
from apps.partners.coverage import locate_postal_codes, nearby_areas
from apps.partners.dispatch import _haversine_km
from apps.partners.exceptions import PartnerApplicationNotFoundError, PartnerDomainError
from apps.partners.models import (
    PartnerApplication,
    PartnerAreaRequest,
    PartnerAvailabilityRule,
    PartnerProfile,
    PartnerServiceArea,
)
from apps.partners.selectors import partner_area_request_rows

from .application import MAX_PARTNER_AREA_REQUESTS, update_work_preferences
from .base import _application_for_update
from .operations_areas import add_area_to_approved_partner

_COORDINATE = Decimal("0.000001")
#: Request statuses that still wait on Operations (`partner_area_request_rows`). `DONE` (the
#: Partner already works there) and `NOT_VALID` (Operations declined it) are not waiting.
WAITING_STATUSES = ("WAITING", "AREA_FULL", "READY")


class AreaPinOutcome(models.TextChoices):
    ADDED = "ADDED", "Added"
    ALREADY_YOURS = "ALREADY_YOURS", "Already one of your areas"
    MOVE_NEEDED = "MOVE_NEEDED", "Farther than your travel distance"
    HOURS_NEEDED = "HOURS_NEEDED", "Weekly hours needed"
    REQUESTED = "REQUESTED", "Saved: not served yet"
    AREA_FULL = "AREA_FULL", "Saved: area full"
    NOT_ALLOWED = "NOT_ALLOWED", "Operations decide this one"


@dataclass(frozen=True)
class AreaPinResult:
    outcome: AreaPinOutcome
    postal_code: str
    place: str | None = None
    area_name: str | None = None
    #: How far the PIN is from the starting point, for `MOVE_NEEDED` only.
    distance_km: int | None = None
    base_postal_code: str = ""
    #: The Partner's areas a move would leave, for `MOVE_NEEDED` only.
    leaving_area_names: tuple[str, ...] = ()


@dataclass(frozen=True)
class WeeklyHours:
    weekday: int
    starts_at: time
    ends_at: time


def _approved_services_application(user: User, *, lock: bool) -> PartnerApplication:
    if lock:
        application = _application_for_update(user)
    else:
        found = (
            PartnerApplication.objects.select_related("partner").filter(partner__user=user).first()
        )
        if found is None:
            raise PartnerApplicationNotFoundError
        application = found
    if (
        account_is_closing(application.partner.user_id)
        or application.track != PartnerApplication.Track.SERVICES
        or application.status != PartnerApplication.Status.APPROVED
    ):
        raise PartnerDomainError(
            code="partner_not_approved",
            message="Only an approved service partner can add PIN codes here.",
            status_code=409,
        )
    return application


def partner_area_pins(*, user: User) -> dict[str, Any]:
    """Where the Partner works, and the PIN codes still waiting on Operations."""
    application = _approved_services_application(user, lock=False)
    partner = application.partner
    areas = sorted(
        (
            {"service_area_id": link.service_area_id, "name": link.service_area.name}
            for link in partner.service_area_links.select_related("service_area")
            if link.is_active and link.service_area.is_active
        ),
        key=lambda row: str(row["name"]),
    )
    requests = [
        row for row in partner_area_request_rows(application) if row["status"] in WAITING_STATUSES
    ]
    return {"areas": areas, "requests": requests, "max_requests": MAX_PARTNER_AREA_REQUESTS}


def _covering_areas(pin: str) -> list[ServiceArea]:
    """Active areas holding this PIN: one open to partners first, then by name."""
    areas = [
        link.service_area
        for link in ServiceAreaPostalCode.objects.filter(
            postal_code__code=pin, postal_code__is_active=True, service_area__is_active=True
        ).select_related("service_area")
    ]
    return sorted(areas, key=lambda area: (not area.is_accepting_partners, area.name))


def _offering_work(partner: PartnerProfile, areas: list[ServiceArea]) -> list[ServiceArea]:
    """The areas offering at least one of the Partner's services (Operations refuse the rest)."""
    variants = partner.service_links.filter(is_active=True).values("variant_id")
    if not variants.exists():
        return areas
    offering = set(
        ServiceAreaService.objects.filter(
            service_area__in=areas, is_active=True, variant_id__in=variants
        ).values_list("service_area_id", flat=True)
    )
    return [area for area in areas if area.id in offering]


def _needs_hours(partner: PartnerProfile) -> bool:
    """No weekly hours to carry over, and the Partner's fixed-price work needs some.

    The same condition `add_area_to_approved_partner` refuses on; asked here first so the
    Partner confirms a week before anything is saved.
    """
    if partner.instant_only or not partner.service_links.filter(is_active=True).exists():
        return False
    held = partner.service_area_links.filter(is_active=True).values("service_area_id")
    return not PartnerAvailabilityRule.objects.filter(
        partner=partner, is_active=True, service_area_id__in=held
    ).exists()


def _in_pin(point: tuple[Decimal, Decimal], pin: str) -> bool:
    found = reverse_geocode(latitude=point[0], longitude=point[1])
    return found.country_code == "IN" and found.postal_code.strip() == pin


def _pin_point(pin: str, hint: tuple[Decimal, Decimal] | None) -> tuple[Decimal, Decimal]:
    """A point the geocoder places inside this PIN, by the rule `coverage.confirm_pin` keeps.

    The Partner's own position when it is inside the PIN ("Use my location"), otherwise the
    first place search result that reverse-geocodes back to it.
    """
    try:
        if hint is not None and _in_pin(hint, pin):
            return hint
        postal = PostalCode.objects.filter(code=pin).first()
        query = f"{pin}, {postal.city}, {postal.state}, India" if postal else f"{pin}, India"
        for place in search_places(query=query):
            if not re.search(rf"\b{pin}\b", place.label):
                continue
            point = (
                Decimal(place.latitude).quantize(_COORDINATE),
                Decimal(place.longitude).quantize(_COORDINATE),
            )
            if _in_pin(point, pin):
                return point
    except GeocodingError as exc:
        raise PartnerDomainError(
            code="postal_code_not_located",
            message="We could not check this PIN code on the map. Try again.",
            status_code=503,
            retryable=True,
        ) from exc
    raise PartnerDomainError(
        code="postal_code_not_located",
        message="We could not find this PIN code on the map. Use your location instead.",
        status_code=422,
    )


def _warm_pin_points() -> None:
    """Resolve every open PIN's point first, as `set_partner_work_base` does.

    A move retires far areas only when the nearby-area list is complete (`_set_radius_areas`);
    a cold cache would otherwise keep areas the Partner was told they would leave.
    """
    locate_postal_codes(
        list(
            ServiceAreaPostalCode.objects.filter(
                service_area__is_active=True, postal_code__is_active=True
            ).values_list("postal_code__code", flat=True)
        )
    )


def _areas_left_behind(partner: PartnerProfile, base: dict[str, Any]) -> tuple[str, ...]:
    """The Partner's areas a move to ``base`` would retire, said before they agree to it."""
    held = partner.service_area_links.filter(is_active=True).values("service_area_id")
    locate_postal_codes(
        list(
            ServiceAreaPostalCode.objects.filter(service_area_id__in=held).values_list(
                "postal_code__code", flat=True
            )
        )
    )
    kept = {area.id for area in nearby_areas(base, partner=partner)[0]}
    return tuple(
        sorted(
            link.service_area.name
            for link in partner.service_area_links.filter(is_active=True).select_related(
                "service_area"
            )
            if link.service_area_id not in kept
        )
    )


def _week(hours: Sequence[WeeklyHours]) -> tuple[tuple[int, time, time], ...]:
    return tuple((row.weekday, row.starts_at, row.ends_at) for row in hours)


def _request(
    application: PartnerApplication, pin: str, place: str | None, *, full: bool
) -> AreaPinResult:
    existing = PartnerAreaRequest.objects.filter(application=application, postal_code=pin).first()
    if existing is not None and existing.dismissed_at is not None:
        return AreaPinResult(AreaPinOutcome.NOT_ALLOWED, pin, place)
    if existing is None:
        waiting = [
            row
            for row in partner_area_request_rows(application)
            if row["status"] in WAITING_STATUSES
        ]
        if len(waiting) >= MAX_PARTNER_AREA_REQUESTS:
            raise PartnerDomainError(
                code="partner_area_requests_limit",
                message=f"You can request at most {MAX_PARTNER_AREA_REQUESTS} postal codes.",
                status_code=409,
            )
        PartnerAreaRequest.objects.create(application=application, postal_code=pin)
    return AreaPinResult(AreaPinOutcome.AREA_FULL if full else AreaPinOutcome.REQUESTED, pin, place)


def _move_base(
    *,
    user: User,
    partner: PartnerProfile,
    base: dict[str, Any],
    area: ServiceArea,
    hours: Sequence[WeeklyHours],
) -> None:
    """The Partner works from this PIN now: move the starting point, as their profile screen does.

    `update_work_preferences` derives the areas around the new point, retires the far ones and
    carries the shared week over. The PIN's own area is then stamped as the Partner's choice.
    """
    _warm_pin_points()
    update_work_preferences(user=user, work_base=base)
    link = PartnerServiceArea.objects.filter(
        partner=partner, service_area=area, is_active=True
    ).first()
    if link is None:
        # Not derived (the area is paused for bookings): link it the way Operations would.
        add_area_to_approved_partner(
            partner_id=partner.id,
            service_area_id=area.id,
            default_week=_week(hours),
            notify=False,
            added_by_partner=True,
        )
        return
    link.added_by_partner_at = timezone.now()
    link.save(update_fields=("added_by_partner_at",))
    if (
        hours
        and not PartnerAvailabilityRule.objects.filter(
            partner=partner, service_area=area, is_active=True
        ).exists()
    ):
        PartnerAvailabilityRule.objects.bulk_create(
            PartnerAvailabilityRule(
                partner=partner,
                service_area=area,
                weekday=row.weekday,
                starts_at=row.starts_at,
                ends_at=row.ends_at,
                ends_next_day=False,
                is_active=True,
            )
            for row in hours
        )


@transaction.atomic
def add_partner_area_pin(
    *,
    user: User,
    postal_code: str,
    move_base: bool = False,
    weekly_hours: Sequence[WeeklyHours] = (),
    latitude: Decimal | None = None,
    longitude: Decimal | None = None,
) -> AreaPinResult:
    """Add one PIN code for the signed-in Partner, or say what stands in the way.

    Every answer except `ADDED`, `REQUESTED` and `AREA_FULL` changes nothing, so the app can ask
    and send the same PIN again with ``move_base`` or ``weekly_hours``.
    """
    application = _approved_services_application(user, lock=True)
    partner = application.partner
    pin = postal_code.strip()
    place = PostalCode.objects.filter(code=pin).values_list("city", flat=True).first()
    covering = _covering_areas(pin)
    links = {link.service_area_id: link for link in partner.service_area_links.all()}

    held = [area for area in covering if area.id in links and links[area.id].is_active]
    if held:
        return AreaPinResult(AreaPinOutcome.ALREADY_YOURS, pin, place, area_name=held[0].name)
    open_areas = [area for area in covering if area.is_accepting_partners]
    if not open_areas:
        return _request(application, pin, place, full=bool(covering))
    excluded = [area for area in open_areas if area.id in links]
    if excluded:
        # An inactive link is an Operations exclusion (`coverage.nearby_areas`).
        return AreaPinResult(AreaPinOutcome.NOT_ALLOWED, pin, place, area_name=excluded[0].name)
    offering = _offering_work(partner, open_areas)
    if not offering:
        return AreaPinResult(AreaPinOutcome.NOT_ALLOWED, pin, place, area_name=open_areas[0].name)
    area = offering[0]
    hint = (latitude, longitude) if latitude is not None and longitude is not None else None
    return _add_open_area(
        user=user,
        partner=partner,
        area=area,
        pin=pin,
        place=place,
        move_base=move_base,
        weekly_hours=weekly_hours,
        hint=hint,
    )


def _far_move(
    partner: PartnerProfile, pin: str, hint: tuple[Decimal, Decimal] | None
) -> tuple[dict[str, Any], float] | None:
    """The starting point a move to this PIN would set, when it is beyond the travel distance.

    None for a Partner with no starting point (they chose areas, not a distance) and for a PIN
    inside their distance: scheduled jobs there are already in range.
    """
    base_lat, base_lon = partner.base_latitude, partner.base_longitude
    radius = partner.travel_radius_km
    if not partner.base_postal_code or not radius or base_lat is None or base_lon is None:
        return None
    point = _pin_point(pin, hint)
    km = _haversine_km(float(base_lat), float(base_lon), float(point[0]), float(point[1]))
    if km <= radius:
        return None
    base = {
        "base_latitude": point[0],
        "base_longitude": point[1],
        "base_postal_code": pin,
        "travel_radius_km": radius,
    }
    return base, km


def _add_open_area(
    *,
    user: User,
    partner: PartnerProfile,
    area: ServiceArea,
    pin: str,
    place: str | None,
    move_base: bool,
    weekly_hours: Sequence[WeeklyHours],
    hint: tuple[Decimal, Decimal] | None,
) -> AreaPinResult:
    def answer(outcome: AreaPinOutcome, **extra: Any) -> AreaPinResult:
        return AreaPinResult(outcome, pin, place, area_name=area.name, **extra)

    move = _far_move(partner, pin, hint)
    if move is not None and not move_base:
        base, km = move
        return answer(
            AreaPinOutcome.MOVE_NEEDED,
            distance_km=round(km),
            base_postal_code=partner.base_postal_code,
            leaving_area_names=_areas_left_behind(partner, base),
        )
    if _needs_hours(partner) and not weekly_hours:
        return answer(AreaPinOutcome.HOURS_NEEDED)
    if move is not None:
        _move_base(user=user, partner=partner, base=move[0], area=area, hours=weekly_hours)
    else:
        add_area_to_approved_partner(
            partner_id=partner.id,
            service_area_id=area.id,
            default_week=_week(weekly_hours),
            notify=False,
            added_by_partner=True,
        )
    return answer(AreaPinOutcome.ADDED)


@transaction.atomic
def remove_partner_area_pin_request(*, user: User, postal_code: str) -> None:
    """Take back a PIN still waiting on Operations. One they declined stays on their record."""
    application = _approved_services_application(user, lock=True)
    deleted, _ = PartnerAreaRequest.objects.filter(
        application=application, postal_code=postal_code.strip(), dismissed_at__isnull=True
    ).delete()
    if not deleted:
        raise PartnerDomainError(
            code="area_request_not_found",
            message="This PIN code is not waiting.",
            status_code=404,
        )

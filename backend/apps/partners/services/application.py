"""The Partner-authored application aggregate.

Everything the applying Partner drives themselves: creating and editing the draft, resolving the
skill/service/area selection, recording consent receipts, and the submission command that closes
the draft. Reviewer-side decisions on the same row live in `review`; document handling lives in
`documents`.
"""

import uuid
from collections.abc import Iterable, Sequence

from django.db import transaction
from django.utils import timezone

from apps.catalog.models import Service, ServiceVariant
from apps.identity.accounts import partner_signup_blocked
from apps.identity.hashing import keyed_hash
from apps.identity.models import Role, User, UserRole
from apps.locations.models import ServiceArea, ServiceAreaService
from apps.partners.capabilities import (
    WorkRequestInput,
    has_work_requests,
    replace_draft_work_requests,
    send_draft_work_requests,
)
from apps.partners.coverage import nearby_areas
from apps.partners.exceptions import (
    PartnerApplicationIncompleteError,
    PartnerDomainError,
    PartnerEligibilityError,
    PartnerServiceAreasUnavailableError,
    PartnerTransitionError,
    PartnerVersionConflictError,
    RidesTrackNotOpenError,
)
from apps.partners.models import (
    PartnerApplication,
    PartnerAreaRequest,
    PartnerAvailabilityException,
    PartnerAvailabilityRule,
    PartnerConsent,
    PartnerConsentDocument,
    PartnerDocument,
    PartnerProfile,
    PartnerService,
    PartnerServiceArea,
    PartnerSkill,
    Skill,
)
from apps.partners.selectors import employer_missing_fields, required_document_kinds

from .base import (
    PARTNER_APPLICATION_PROGRESS_PURPOSE,
    _application_for_update,
    _assert_version,
    _base_application_is_complete,
    _notify_application_event,
    _record_transition,
)
from .schedule import assert_schedule_ready, record_scheduled_consent


def assert_partner_signup_allowed(user: User) -> None:
    """Refuse a new Partner account to a number Operations had suspended or turned away."""

    if partner_signup_blocked(user):
        raise PartnerEligibilityError(
            "A new Partner account cannot be opened for this number. Contact Vsolve support.",
        )


def _ensure_partner_role(user: User) -> None:
    role, _created = Role.objects.get_or_create(
        code="partner",
        defaults={"name": "Partner", "is_system": True},
    )
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)


def _set_active_skills(*, partner: PartnerProfile, skills: Iterable[Skill]) -> None:
    selected = list(skills)
    PartnerSkill.objects.filter(partner=partner).exclude(
        skill_id__in=[skill.id for skill in selected],
    ).update(is_active=False)
    for skill in selected:
        PartnerSkill.objects.update_or_create(
            partner=partner,
            skill=skill,
            defaults={"is_active": True},
        )


def _set_active_services(
    *,
    partner: PartnerProfile,
    variants: Iterable[ServiceVariant],
) -> None:
    selected = list(variants)
    PartnerService.objects.filter(partner=partner).exclude(
        variant_id__in=[variant.id for variant in selected],
    ).update(is_active=False)
    for variant in selected:
        PartnerService.objects.update_or_create(
            partner=partner,
            variant=variant,
            defaults={"is_active": True},
        )


def _set_active_service_areas(
    *,
    partner: PartnerProfile,
    service_areas: Iterable[ServiceArea],
) -> None:
    selected = list(service_areas)
    PartnerServiceArea.objects.filter(partner=partner).exclude(
        service_area_id__in=[area.id for area in selected],
    ).update(is_active=False)
    for area in selected:
        PartnerServiceArea.objects.update_or_create(
            partner=partner,
            service_area=area,
            defaults={"is_active": True},
        )


def _common_calendar[Row: tuple[object, ...]](
    areas: set[uuid.UUID], rows: Iterable[tuple[uuid.UUID, Row]]
) -> set[Row]:
    by_area: dict[uuid.UUID, set[Row]] = {area: set() for area in areas}
    for area, values in rows:
        by_area[area].add(values)
    common = next(iter(by_area.values()))
    if any(values != common for values in by_area.values()):
        raise PartnerApplicationIncompleteError(
            "Your schedules differ. Review your hours before changing coverage."
        )
    return common


def _set_radius_areas(
    partner: PartnerProfile, areas: Sequence[ServiceArea], *, retire: bool = True
) -> None:
    """Keep review links and the confirmed common schedule together on a move.

    Inactive links are Operations exclusions. Retire superseded radius links instead
    of turning them into permanent exclusions. Never invent a schedule for a move.
    `retire=False` when the nearby-area calculation was incomplete (a geocoding failure or a
    cold cache): it may add areas but never removes a saved one on the strength of a gap.
    """
    selected = {area.id for area in areas}
    active = PartnerServiceArea.objects.filter(partner=partner, is_active=True)
    old = set(active.values_list("service_area_id", flat=True))
    additions = selected - old
    if old:
        rules = PartnerAvailabilityRule.objects.filter(partner=partner)
        exceptions = PartnerAvailabilityException.objects.filter(partner=partner)
        week = _common_calendar(
            old,
            (
                (r.service_area_id, (r.weekday, r.starts_at, r.ends_at, r.ends_next_day))
                for r in rules.filter(service_area_id__in=old, is_active=True)
            ),
        )
        dates = _common_calendar(
            old,
            (
                (
                    e.service_area_id,
                    (e.date, e.is_available, e.starts_at, e.ends_at, e.ends_next_day, e.reason),
                )
                for e in exceptions.filter(service_area_id__in=old)
            ),
        )
        if additions:
            rules.filter(service_area_id__in=additions).delete()
            exceptions.filter(service_area_id__in=additions).delete()
            PartnerAvailabilityRule.objects.bulk_create(
                [
                    PartnerAvailabilityRule(
                        partner=partner,
                        service_area_id=area_id,
                        weekday=day,
                        starts_at=start,
                        ends_at=end,
                        ends_next_day=overnight,
                    )
                    for area_id in additions
                    for day, start, end, overnight in week
                ]
            )
            PartnerAvailabilityException.objects.bulk_create(
                [
                    PartnerAvailabilityException(
                        partner=partner,
                        service_area_id=area_id,
                        date=day,
                        is_available=available,
                        starts_at=start,
                        ends_at=end,
                        ends_next_day=overnight,
                        reason=reason,
                    )
                    for area_id in additions
                    for day, available, start, end, overnight, reason in dates
                ]
            )
    retired = old - selected if retire else set()
    active.filter(service_area_id__in=retired).delete()
    PartnerAvailabilityRule.objects.filter(partner=partner, service_area_id__in=retired).update(
        is_active=False
    )
    PartnerServiceArea.objects.bulk_create(
        [PartnerServiceArea(partner=partner, service_area_id=area_id) for area_id in additions]
    )


def _validate_service_configuration(
    *,
    skills: Sequence[Skill],
    variants: Sequence[ServiceVariant],
    service_areas: Sequence[ServiceArea],
    require_complete: bool = False,
    allow_area_requests: bool = False,
    has_other_work: bool = False,
) -> None:
    """Check the trades, fixed-price services and areas an application carries.

    `has_other_work` is true when the Partner has asked for team or project work: a crew lead or
    an interiors firm may send an application with no fixed-price service at all.
    """
    has_areas = bool(service_areas)
    if require_complete and (
        (not variants and not has_other_work)
        or (variants and not skills)
        or (not has_areas and not allow_area_requests)
        or any(not skill.is_active for skill in skills)
        or any(
            not variant.is_active or variant.service.status != Service.Status.ACTIVE
            for variant in variants
        )
        or any(not area.is_active for area in service_areas)
    ):
        raise PartnerApplicationIncompleteError(
            "Choose the work you do and the areas you work in before sending.",
        )

    skill_codes = {skill.code for skill in skills}
    missing_skills = sorted(
        {variant.required_skill_code for variant in variants} - skill_codes,
    )
    if missing_skills and (skills or require_complete):
        raise PartnerApplicationIncompleteError(
            f"Select the required skills for: {', '.join(missing_skills)}.",
        )

    # T9: Checked only when at least 1 area is ticked; unchanged otherwise
    if has_areas:
        area_ids = {area.id for area in service_areas}
        for variant in variants:
            if not ServiceAreaService.objects.filter(
                variant=variant,
                service_area_id__in=area_ids,
                is_active=True,
                service_area__is_active=True,
            ).exists():
                raise PartnerApplicationIncompleteError(
                    f"{variant.name} is not enabled in any selected service area.",
                )


def _draft_application_for_update(
    *,
    user: User,
    expected_version: int | None,
    display_name: str | None,
    biography: str | None,
    experience_years: int | None,
) -> tuple[PartnerProfile, PartnerApplication]:
    partner = PartnerProfile.objects.select_for_update().filter(user=user).first()
    if partner is None:
        if expected_version is not None:
            raise PartnerVersionConflictError
        assert_partner_signup_allowed(user)
        partner = PartnerProfile.objects.create(
            user=user,
            display_name=display_name or "",
            biography=biography or "",
            experience_years=experience_years if experience_years is not None else 0,
        )
        application = PartnerApplication.objects.create(partner=partner)
        _ensure_partner_role(user)
        _record_transition(
            application=application,
            from_status="",
            actor=user,
            reason_code="application_created",
        )
        return partner, application

    application = PartnerApplication.objects.select_for_update().get(partner=partner)
    if expected_version is None:
        if application.version == 1 and application.status == PartnerApplication.Status.DRAFT:
            expected_version = 1
        else:
            raise PartnerVersionConflictError
    _assert_version(application, expected_version)
    if not application.is_editable:
        raise PartnerTransitionError("This application cannot be edited in its current state.")
    return partner, application


def _resolve_application_skills(
    *, partner: PartnerProfile, skill_codes: Sequence[str] | None
) -> list[Skill]:
    if skill_codes is None:
        return list(
            Skill.objects.filter(
                partner_links__partner=partner,
                partner_links__is_active=True,
            ).order_by("code"),
        )
    skills = list(Skill.objects.filter(code__in=skill_codes, is_active=True).order_by("code"))
    if len(skills) != len(set(skill_codes)):
        raise PartnerApplicationIncompleteError("One or more selected skills are unavailable.")
    return skills


def _resolve_application_variants(
    *, partner: PartnerProfile, variant_ids: Sequence[uuid.UUID] | None
) -> list[ServiceVariant]:
    if variant_ids is None:
        return list(
            ServiceVariant.objects.filter(
                partner_links__partner=partner,
                partner_links__is_active=True,
            ).select_related("service"),
        )
    variants = list(
        ServiceVariant.objects.filter(
            id__in=variant_ids,
            is_active=True,
            service__status=Service.Status.ACTIVE,
        ).select_related("service"),
    )
    if len(variants) != len(set(variant_ids)):
        raise PartnerApplicationIncompleteError("One or more selected services are unavailable.")
    return variants


def _resolve_application_service_areas(
    *, partner: PartnerProfile, service_area_ids: Sequence[uuid.UUID] | None
) -> list[ServiceArea]:
    if service_area_ids is None:
        return list(
            ServiceArea.objects.filter(
                partner_links__partner=partner,
                partner_links__is_active=True,
            ),
        )
    service_areas = list(
        ServiceArea.objects.filter(
            id__in=service_area_ids,
            is_active=True,
            is_accepting_partners=True,
        ),
    )
    if len(service_areas) != len(set(service_area_ids)):
        available_ids = {area.id for area in service_areas}
        unavailable_ids = [uid for uid in set(service_area_ids) if uid not in available_ids]
        raise PartnerServiceAreasUnavailableError(unavailable_ids)
    return service_areas


def _record_partner_consents(
    *,
    partner: PartnerProfile,
    consents: Sequence[dict[str, str]] | None,
    request_ip: str,
    device_identifier: str,
    scheduled: bool = False,
) -> None:
    """Every agreement given in this request: published documents, and the scheduled opt-in."""
    if scheduled:
        record_scheduled_consent(
            partner=partner, request_ip=request_ip, device_identifier=device_identifier
        )
    request_ip_hash = keyed_hash(request_ip)
    device_hash = keyed_hash(device_identifier) if device_identifier else ""
    for consent in consents or ():
        document = PartnerConsentDocument.objects.filter(
            purpose=consent["purpose"],
            document_version=consent["document_version"],
            is_current=True,
            published_at__lte=timezone.now(),
            retired_at__isnull=True,
        ).first()
        if document is None:
            raise PartnerApplicationIncompleteError(
                "One or more consent documents are unavailable or out of date.",
            )
        receipt, _created = PartnerConsent.objects.get_or_create(
            partner=partner,
            purpose=consent["purpose"],
            document_version=consent["document_version"],
            defaults={
                "document": document,
                "request_ip_hash": request_ip_hash,
                "device_hash": device_hash,
            },
        )
        if receipt.document_id is None:
            receipt.document = document
            receipt.save(update_fields=("document",))


MAX_PARTNER_AREA_REQUESTS = 5


def _set_requested_postal_codes(
    *,
    application: PartnerApplication,
    requested_postal_codes: Sequence[str] | None,
) -> None:
    if requested_postal_codes is None:
        return

    if application.track not in (PartnerApplication.Track.SERVICES, "", None):
        raise PartnerDomainError(
            code="track_does_not_use_areas",
            message="Area requests are only available for services partners.",
            status_code=400,
        )

    from django.core.exceptions import ValidationError  # noqa: PLC0415

    from apps.locations.models import indian_postal_code_validator  # noqa: PLC0415

    cleaned_pins: list[str] = []
    seen: set[str] = set()
    for raw in requested_postal_codes:
        pin = str(raw).strip()
        if not pin or pin in seen:
            continue
        try:
            indian_postal_code_validator(pin)
            # Indian PINs never start with 0 (FLOW.md: first digit 1-9, as the apps check).
            if pin.startswith("0"):
                raise ValidationError("Enter a valid six-digit Indian postal code.")
        except ValidationError as exc:
            raise PartnerDomainError(
                code="invalid_postal_code",
                message="Enter a valid six-digit Indian postal code.",
                status_code=400,
            ) from exc
        seen.add(pin)
        cleaned_pins.append(pin)

    if len(cleaned_pins) > MAX_PARTNER_AREA_REQUESTS:
        raise PartnerDomainError(
            code="partner_area_requests_limit",
            message=f"You can request at most {MAX_PARTNER_AREA_REQUESTS} postal codes.",
            status_code=400,
        )

    existing_qs = PartnerAreaRequest.objects.filter(application=application)
    existing_by_pin = {r.postal_code: r for r in existing_qs}

    # A PIN Operations marked "Not valid" stays on record as dismissed: removing and re-adding it
    # must not bring it back as a fresh request.
    to_delete = {
        pin
        for pin, row in existing_by_pin.items()
        if pin not in cleaned_pins and row.dismissed_at is None
    }
    if to_delete:
        existing_qs.filter(postal_code__in=to_delete).delete()

    for pin in cleaned_pins:
        if pin not in existing_by_pin:
            PartnerAreaRequest.objects.create(
                application=application,
                postal_code=pin,
            )


def _update_partner_profile(
    partner: PartnerProfile,
    *,
    display_name: str | None = None,
    experience_years: int | None = None,
    experience_band: str | None = None,
    work_base: dict[str, object] | None = None,
    instant_only: bool | None = None,
    scheduled_paused: bool | None = None,
    biography: str | None = None,
    default_location_text: str | None = None,
) -> None:
    changes: dict[str, object] = {}
    if experience_band is not None:
        if (
            experience_years is not None
            or experience_band not in PartnerProfile.ExperienceBand.values
        ):
            raise PartnerApplicationIncompleteError("Choose one experience band.")
        changes.update(experience_years=None, experience_band=experience_band)
    elif experience_years is not None:
        changes.update(experience_years=experience_years, experience_band="")
    if work_base is not None:
        fields = {"base_latitude", "base_longitude", "travel_radius_km"}
        if (
            set(work_base) - {"base_postal_code"} != fields
            or work_base["travel_radius_km"] not in PartnerProfile.TRAVEL_RADII_KM
        ):
            raise PartnerApplicationIncompleteError(
                "Confirm your working location and travel distance."
            )
        if partner.base_postal_code and not work_base.get("base_postal_code"):
            raise PartnerApplicationIncompleteError(
                "Confirm the starting PIN before changing coverage."
            )
        changes.update(work_base)
    changes.update(
        {
            key: value
            for key, value in (
                ("display_name", display_name),
                ("instant_only", instant_only),
                ("scheduled_paused", scheduled_paused),
                ("biography", biography),
                ("default_location_text", default_location_text),
            )
            if value is not None
        }
    )
    if changes:
        for key, value in changes.items():
            setattr(partner, key, value)
        partner.save(update_fields=(*changes, "updated_at"))


@transaction.atomic
def update_work_preferences(
    *,
    user: User,
    work_base: dict[str, object] | None = None,
    instant_only: bool | None = None,
    scheduled_paused: bool | None = None,
    scheduled_consent: bool | None = None,
    biography: str | None = None,
    default_location_text: str | None = None,
    request_ip: str = "",
    device_identifier: str = "",
) -> None:
    application = _application_for_update(user)
    if (
        application.track != PartnerApplication.Track.SERVICES
        or application.status != PartnerApplication.Status.APPROVED
    ):
        raise PartnerTransitionError(
            "Only approved service partners can change work preferences here."
        )
    _update_partner_profile(
        application.partner,
        work_base=work_base,
        instant_only=instant_only,
        scheduled_paused=scheduled_paused,
        biography=biography,
        default_location_text=default_location_text,
    )
    if work_base and work_base.get("base_postal_code"):
        areas, incomplete = nearby_areas(work_base, partner=application.partner)
        if not areas:
            raise PartnerApplicationIncompleteError(
                "No open service area found near this location."
            )
        _set_radius_areas(application.partner, areas, retire=not incomplete)
    if scheduled_consent:
        record_scheduled_consent(
            partner=application.partner,
            request_ip=request_ip,
            device_identifier=device_identifier,
        )
    if instant_only is False or scheduled_paused is False or scheduled_consent:
        assert_schedule_ready(application)


def _require_rides_open_for_captain(user: User, application: PartnerApplication) -> None:
    """Captains join only while Rides is open to them (`RIDES_ACCESS`): before launch, testers.
    Raised inside the caller's transaction, so a refused first save leaves no profile behind."""
    if application.track not in (
        PartnerApplication.Track.RIDE_CAPTAIN,
        PartnerApplication.Track.SHARED_DRIVER,
    ):
        return
    from apps.rides.access import rides_open_to  # noqa: PLC0415

    if not rides_open_to(user):
        raise RidesTrackNotOpenError


@transaction.atomic
def update_partner_application(
    *,
    user: User,
    expected_version: int | None,
    display_name: str | None,
    biography: str | None,
    experience_years: int | None,
    skill_codes: Sequence[str] | None,
    service_variant_ids: Sequence[uuid.UUID] | None,
    service_area_ids: Sequence[uuid.UUID] | None,
    requested_postal_codes: Sequence[str] | None = None,
    consents: Sequence[dict[str, str]] | None,
    request_ip: str,
    device_identifier: str,
    track: str | None = None,
    work_requests: Sequence[WorkRequestInput] | None = None,
    work_base: dict[str, object] | None = None,
    experience_band: str | None = None,
    instant_only: bool | None = None,
    scheduled_consent: bool | None = None,
) -> PartnerApplication:
    partner, application = _draft_application_for_update(
        user=user,
        expected_version=expected_version,
        display_name=display_name,
        biography=biography,
        experience_years=experience_years,
    )
    if track is not None:
        application.track = PartnerApplication.Track(track)
    _require_rides_open_for_captain(user, application)
    skills = _resolve_application_skills(partner=partner, skill_codes=skill_codes)
    variants = _resolve_application_variants(
        partner=partner,
        variant_ids=service_variant_ids,
    )
    automatic = bool(work_base and work_base.get("base_postal_code"))
    if (automatic or partner.base_postal_code) and service_area_ids is not None:
        raise PartnerApplicationIncompleteError(
            "Your starting point determines your service areas."
        )
    complete = True
    if automatic and work_base is not None:
        service_areas, incomplete = nearby_areas(work_base, partner=partner)
        complete = not incomplete
        if not service_areas:
            raise PartnerApplicationIncompleteError("No open service area found. Request your PIN.")
    else:
        service_areas = _resolve_application_service_areas(
            partner=partner, service_area_ids=service_area_ids
        )
    _validate_service_configuration(
        skills=skills,
        variants=variants,
        service_areas=service_areas,
    )

    if (
        experience_band is not None
        or work_base is not None
        or instant_only is not None
        or scheduled_consent is not None
    ) and application.track != PartnerApplication.Track.SERVICES:
        raise PartnerTransitionError("Work preferences are for service partners only.")
    _update_partner_profile(
        partner,
        display_name=display_name,
        biography=biography,
        experience_years=experience_years,
        experience_band=experience_band,
        work_base=work_base,
        instant_only=instant_only,
    )
    if skill_codes is not None:
        _set_active_skills(partner=partner, skills=skills)
    if service_variant_ids is not None:
        _set_active_services(partner=partner, variants=variants)
    if automatic:
        _set_radius_areas(partner, service_areas, retire=complete)
    elif service_area_ids is not None:
        _set_active_service_areas(partner=partner, service_areas=service_areas)
    if work_requests is not None:
        replace_draft_work_requests(partner=partner, requests=work_requests, actor=user)
    if requested_postal_codes is not None:
        _set_requested_postal_codes(
            application=application,
            requested_postal_codes=requested_postal_codes,
        )

    _record_partner_consents(
        partner=partner,
        consents=consents,
        request_ip=request_ip,
        device_identifier=device_identifier,
        scheduled=bool(scheduled_consent),
    )

    application.version += 1
    application.save(update_fields=("track", "version", "updated_at"))
    return application


EMPLOYER_MISSING_MESSAGES = {
    "hiring_as": "Choose who is hiring before sending.",
    "display_name": "Add your name before sending.",
    "legal_name": "Add your business's legal name before sending.",
    "legal_structure": "Choose your business's legal structure before sending.",
    "business_category": "Choose your business's industry before sending.",
    "company_size": "Choose your business's size before sending.",
    "business_proof_type": "Choose which business proof you will upload before sending.",
    "gstin": "Add a valid GSTIN before sending.",
    "address": "Add your business address before sending.",
    "area": "Add your area before sending.",
    "city": "Add your city before sending.",
    "state": "Add your state before sending.",
    "pin_code": "Add your pin code before sending.",
    "latitude": "Pin your business on the map before sending.",
    "longitude": "Pin your business on the map before sending.",
    "poster_role": "Choose your role before sending.",
    "id_document_type": "Choose which ID you will upload before sending.",
}


@transaction.atomic
def submit_partner_application(
    *,
    user: User,
    expected_version: int,
) -> PartnerApplication:
    application = _application_for_update(user)
    _assert_version(application, expected_version)
    if not application.is_editable:
        raise PartnerTransitionError("This application cannot be submitted in its current state.")
    _require_rides_open_for_captain(user, application)
    partner = application.partner
    skills = list(
        Skill.objects.filter(
            partner_links__partner=partner,
            partner_links__is_active=True,
        ),
    )
    variants = list(
        ServiceVariant.objects.filter(
            partner_links__partner=partner,
            partner_links__is_active=True,
        ).select_related("service"),
    )
    service_areas = list(
        ServiceArea.objects.filter(
            partner_links__partner=partner,
            partner_links__is_active=True,
        ),
    )
    if application.track not in (
        PartnerApplication.Track.STAY_HOST,
        PartnerApplication.Track.RENTAL_OWNER,
        PartnerApplication.Track.RIDE_CAPTAIN,
        PartnerApplication.Track.SHARED_DRIVER,
        # Same short application as a stay host: who they are and the agreements. Without this
        # an employer was asked for trades, areas and hours that this track never shows.
        PartnerApplication.Track.EMPLOYER,
    ):
        # The apps already refuse to continue past "About you" without it; the server says the
        # same, so a client that skips the screen cannot send an application the review expects
        # to read experience from.
        if not partner.experience_band and not partner.experience_years:
            raise PartnerApplicationIncompleteError(
                "Tell us how many years of experience you have before submitting.",
            )
        has_requests = application.area_requests.filter(dismissed_at__isnull=True).exists()
        _validate_service_configuration(
            skills=skills,
            variants=variants,
            service_areas=service_areas,
            require_complete=True,
            allow_area_requests=has_requests,
            has_other_work=has_work_requests(partner),
        )
        assert_schedule_ready(application)
    if application.track == PartnerApplication.Track.EMPLOYER:
        missing = employer_missing_fields(partner)
        if missing:
            raise PartnerApplicationIncompleteError(EMPLOYER_MISSING_MESSAGES[missing[0]])
    if not _base_application_is_complete(application, allow_area_requests=True):
        raise PartnerApplicationIncompleteError(
            "Complete your profile, services, areas, skills, and required consents "
            "before submitting.",
        )
    if any(
        not PartnerDocument.objects.filter(application=application, kind=kind).exists()
        for kind in required_document_kinds(application)
    ):
        raise PartnerApplicationIncompleteError(
            "Upload every required document before submitting.",
        )
    if application.track == PartnerApplication.Track.RIDE_CAPTAIN:
        # The vehicle locks once the application is sent (the reviewer checks its documents), so
        # an application without one would be approved with no way to add it.
        from apps.rides.models import CaptainVehicle  # noqa: PLC0415

        if not CaptainVehicle.objects.filter(partner=partner).exists():
            raise PartnerApplicationIncompleteError("Add your vehicle details before submitting.")
    if application.track == PartnerApplication.Track.SHARED_DRIVER:
        from apps.shared_trips.models import SharedCar  # noqa: PLC0415

        if not SharedCar.objects.filter(partner=partner, terms_accepted_at__isnull=False).exists():
            raise PartnerApplicationIncompleteError(
                "Add your car details and accept the owner terms before submitting."
            )

    # Team and project work goes into review with the application: one send, one review.
    send_draft_work_requests(partner=partner, actor=user)

    previous_status = application.status
    if (
        application.track == PartnerApplication.Track.EMPLOYER
        and previous_status == PartnerApplication.Status.CHANGES_REQUIRED
    ):
        # Old ticks may be about details that have since changed.
        application.employer_checks.all().delete()
    application.status = PartnerApplication.Status.SUBMITTED
    application.submitted_at = timezone.now()
    application.change_request_message = ""
    application.version += 1
    application.save(
        update_fields=(
            "status",
            "submitted_at",
            "change_request_message",
            "version",
            "updated_at",
        ),
    )
    _record_transition(
        application=application,
        from_status=previous_status,
        actor=user,
        reason_code=(
            "application_resubmitted"
            if previous_status == PartnerApplication.Status.CHANGES_REQUIRED
            else "application_submitted"
        ),
    )
    _notify_application_event(
        application=application,
        template_code="partner_application_submitted",
        purpose=PARTNER_APPLICATION_PROGRESS_PURPOSE,
        idempotency_key=f"partner-application:{application.id}:v{application.version}",
    )
    return application

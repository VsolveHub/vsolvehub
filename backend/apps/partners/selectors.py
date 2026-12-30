"""Bounded Partner read services."""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.db.models import Count, Prefetch, Q, QuerySet
from django.utils import timezone

from apps.identity.models import User
from apps.locations.models import ServiceArea
from apps.partners.coverage import calendar_filter
from apps.partners.gstin import PAN_HOLDER_STRUCTURE, GstinInvalidError, validate_gstin
from apps.partners.models import (
    EmployerProfile,
    EmployerReviewCheck,
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerAvailabilityRule,
    PartnerBusinessProfile,
    PartnerConsent,
    PartnerConsentDocument,
    PartnerDocument,
    PartnerProfile,
    PartnerService,
    PartnerServiceArea,
    PartnerSkill,
    Skill,
)


@dataclass(frozen=True, slots=True)
class PartnerPresenceState:
    is_online: bool
    session_id: uuid.UUID | None


def applicant_service_areas() -> QuerySet[ServiceArea]:
    return (
        ServiceArea.objects.filter(
            is_active=True,
            is_accepting_partners=True,
        )
        .prefetch_related("postal_code_links__postal_code")
        .only("id", "slug", "name", "zone", "timezone", "is_accepting_partners")
    )


def partner_area_request_rows(application: PartnerApplication) -> list[dict[str, Any]]:
    """Evaluates live status for an application's requested postal codes per FLOW.md §4."""
    requests = list(
        application.area_requests.all().select_related("dismissed_by").order_by("created_at", "id")
    )
    if not requests:
        return []

    pins = {req.postal_code for req in requests}
    from apps.locations.models import (  # noqa: PLC0415
        PostalCode,
        ServiceArea,
        ServiceAreaPostalCode,
    )
    from apps.partners.models import PartnerServiceArea  # noqa: PLC0415

    postal_codes_map = {pc.code: pc.city for pc in PostalCode.objects.filter(code__in=pins)}

    links = list(
        ServiceAreaPostalCode.objects.filter(
            postal_code__code__in=pins,
            service_area__is_active=True,
        ).select_related("service_area", "postal_code")
    )

    partner_area_ids = set(
        PartnerServiceArea.objects.filter(
            partner=application.partner,
            is_active=True,
        ).values_list("service_area_id", flat=True)
    )

    links_by_pin: dict[str, list[ServiceArea]] = {}
    for link in links:
        pin = link.postal_code.code
        links_by_pin.setdefault(pin, []).append(link.service_area)

    rows: list[dict[str, Any]] = []
    for req in requests:
        pin = req.postal_code
        place = postal_codes_map.get(pin)
        covering_areas = links_by_pin.get(pin, [])

        covering_area = None
        if req.dismissed_at is not None:
            status = "NOT_VALID"
        else:
            held = [a for a in covering_areas if a.id in partner_area_ids]
            if held:
                status = "DONE"
                covering_area = held[0]
            else:
                ready = [a for a in covering_areas if a.is_accepting_partners]
                if ready:
                    status = "READY"
                    covering_area = ready[0]
                elif covering_areas:
                    status = "AREA_FULL"
                    covering_area = covering_areas[0]
                else:
                    status = "WAITING"

        rows.append(
            {
                "id": req.id,
                "postal_code": pin,
                "place": place,
                "status": status,
                "covering_area_id": covering_area.id if covering_area else None,
                "covering_area_name": covering_area.name if covering_area else None,
                "created_at": req.created_at,
                "notified_at": req.notified_at,
                "dismissed_at": req.dismissed_at,
            }
        )
    return rows


#: Catalog categories that are not trades on the "Work you do" step. Stays, rentals and hiring are
#: their own ways to join, chosen on the first screen. `workforce-and-projects` is the retired
#: category whose services were re-filed under the trades.
WORK_CATALOG_EXCLUDED_CATEGORY_SLUGS: tuple[str, ...] = (
    "rooms-pg-hostel",
    "rooms-pg-hostel-hotels",
    "rental-services",
    "workforce-and-projects",
    "career-jobs",
)


def _work_variant(variant: Any) -> dict[str, object]:
    """One variant as "Work you do" shows it: how the work comes in and what it will ask."""
    from apps.partners.capabilities import (  # noqa: PLC0415
        asks_for,
        published_registration_questions,
        work_kind_for,
    )
    from apps.partners.capability_options import requires_insurance_for  # noqa: PLC0415

    configurations = getattr(variant, "active_m2_configurations", None) or []
    schema = configurations[0].registration_question_schema if configurations else None
    return {
        "id": variant.id,
        "code": variant.code,
        "name": variant.name,
        "required_skill_code": variant.required_skill_code,
        "work_kind": work_kind_for(variant.booking_archetype) or "FIXED_PRICE",
        "asks": list(asks_for(variant.booking_archetype)) if configurations else [],
        "registration_questions": (
            published_registration_questions(archetype=variant.booking_archetype, schema=schema)
            if configurations
            else []
        ),
        "requires_insurance": bool(configurations) and requires_insurance_for(variant),
    }


def partner_work_catalog() -> list[dict[str, object]]:
    """Trade categories, their groups and services, for the "Work you do" step.

    Every kind of work a Partner can do in one list: fixed-price jobs, team work paid per day, and
    visit-then-quote work. Each service names its group (the photo tile a customer taps), so the
    step can show the same tiles the customer app does.
    """
    from apps.catalog.models import Category  # noqa: PLC0415
    from apps.catalog.selectors import work_catalog_services  # noqa: PLC0415

    # Every active trade is listed, including one with nothing to offer yet: the step tells the
    # applicant "nothing is open here yet" rather than hiding it.
    categories: dict[object, dict[str, object]] = {
        category.id: {
            "id": category.id,
            "slug": category.slug,
            "name": category.name,
            "icon_key": category.icon_key,
            "image_url": category.image_url,
            "services": [],
        }
        for category in Category.objects.filter(is_active=True)
        .exclude(slug__in=WORK_CATALOG_EXCLUDED_CATEGORY_SLUGS)
        .order_by("display_order", "name")
    }
    for service in work_catalog_services(
        excluded_category_slugs=WORK_CATALOG_EXCLUDED_CATEGORY_SLUGS,
    ):
        variants = [
            *getattr(service, "public_variants", []),
            *getattr(service, "listing_variants", []),
            *getattr(service, "work_request_variants", []),
        ]
        if not variants:
            continue
        entry = categories.get(service.subcategory.category_id)
        if entry is None:
            continue
        services = entry["services"]
        assert isinstance(services, list)  # noqa: S101 - narrows the type for mypy
        subcategory = service.subcategory
        services.append(
            {
                "id": service.id,
                "slug": service.slug,
                "name": service.name,
                "group": {
                    "id": subcategory.id,
                    "slug": subcategory.slug,
                    "name": subcategory.name,
                    "icon_key": subcategory.icon_key,
                    "image_url": subcategory.image_url,
                    "display_order": subcategory.display_order,
                },
                "variants": [_work_variant(variant) for variant in variants],
            },
        )
    return list(categories.values())


def applicant_skills() -> QuerySet[Skill]:
    return Skill.objects.filter(is_active=True).only("code", "name", "description")


def required_partner_consent_documents() -> QuerySet[PartnerConsentDocument]:
    return PartnerConsentDocument.objects.filter(
        is_current=True,
        is_required_for_submission=True,
        published_at__lte=timezone.now(),
        retired_at__isnull=True,
    ).only(
        "purpose",
        "title",
        "document_version",
        "document_url",
        "is_required_for_submission",
        "published_at",
    )


MIN_EMPLOYER_NAME_LENGTH = 2

#: Documents a ride captain uploads on top of the identity documents every partner provides.
RIDE_CAPTAIN_DOCUMENT_KINDS = (
    PartnerDocument.Kind.DRIVING_LICENCE,
    PartnerDocument.Kind.VEHICLE_RC,
    PartnerDocument.Kind.VEHICLE_INSURANCE,
)


#: A shared-ride car owner's papers: a captain's, plus the photo passengers see.
SHARED_DRIVER_DOCUMENT_KINDS = (*RIDE_CAPTAIN_DOCUMENT_KINDS, PartnerDocument.Kind.CAR_PHOTO)


def _offers_private_outstation(application: PartnerApplication) -> bool:
    """Whether this captain drives a vehicle that can take private outstation trips."""
    from apps.rides.models import (  # noqa: PLC0415 - rides imports partners
        KIND_VEHICLE_TYPES,
        CaptainVehicle,
        RideKind,
    )

    return CaptainVehicle.objects.filter(
        partner_id=application.partner_id,
        vehicle_type__in=KIND_VEHICLE_TYPES[RideKind.OUTSTATION],
    ).exists()


def required_document_kinds(application: PartnerApplication) -> tuple[str, ...]:
    """The document kinds this application must hold to be submitted and approved.

    A ride captain or car owner also needs their driving papers.
    """
    if application.track != PartnerApplication.Track.EMPLOYER:
        driving = {
            PartnerApplication.Track.RIDE_CAPTAIN: RIDE_CAPTAIN_DOCUMENT_KINDS,
            PartnerApplication.Track.SHARED_DRIVER: SHARED_DRIVER_DOCUMENT_KINDS,
        }.get(PartnerApplication.Track(application.track), ())
        return (*settings.PARTNER_REQUIRED_DOCUMENT_KINDS, *(str(kind) for kind in driving))
    kind = PartnerDocument.Kind
    employer = getattr(application.partner, "employer_profile", None)
    if employer is None:
        return (kind.GOVERNMENT_ID,)
    if employer.hiring_as == EmployerProfile.HiringAs.INDIVIDUAL:
        return (kind.GOVERNMENT_ID, kind.SELFIE)
    if employer.hiring_as == EmployerProfile.HiringAs.BUSINESS:
        kinds: tuple[str, ...] = (kind.GOVERNMENT_ID, kind.BUSINESS_PROOF)
        if employer.poster_role != EmployerProfile.PosterRole.OWNER:
            kinds += (kind.AUTHORIZATION_LETTER,)
        return kinds
    return (kind.GOVERNMENT_ID,)


def offered_document_kinds(application: PartnerApplication) -> tuple[str, ...]:
    """The document slots the apps show. An employer is offered exactly what it must upload.

    A ride captain is offered the usual identity slots plus the three driving documents, and the
    commercial permit when their vehicle can take private outstation trips.
    """
    if application.track == PartnerApplication.Track.EMPLOYER:
        return required_document_kinds(application)
    offered = (PartnerDocument.Kind.GOVERNMENT_ID, PartnerDocument.Kind.ADDRESS_PROOF)
    if application.track == PartnerApplication.Track.RIDE_CAPTAIN:
        permit = (
            (PartnerDocument.Kind.COMMERCIAL_PERMIT,)
            if _offers_private_outstation(application)
            else ()
        )
        return offered + RIDE_CAPTAIN_DOCUMENT_KINDS + permit
    if application.track == PartnerApplication.Track.SHARED_DRIVER:
        return (PartnerDocument.Kind.GOVERNMENT_ID, *SHARED_DRIVER_DOCUMENT_KINDS)
    return offered


def employer_missing_fields(partner: PartnerProfile) -> list[str]:
    """What an employer still has to give before submitting, in screen order.

    The one rule for submitting an employer application and for the apps' "details complete"
    step. `trade_name`, `email`, `logo` and `website_url` are optional.
    """
    employer = getattr(partner, "employer_profile", None)
    if employer is None or not employer.hiring_as:
        return ["hiring_as"]
    missing: list[str] = []
    if len(partner.display_name.strip()) < MIN_EMPLOYER_NAME_LENGTH:
        missing.append("display_name")
    if employer.hiring_as == EmployerProfile.HiringAs.INDIVIDUAL:
        return missing + _blank_fields(employer, ("area", "city", "pin_code", "id_document_type"))

    business = getattr(partner, "business_profile", None)
    missing += _blank_fields(
        business,
        ("legal_name", "legal_structure", "business_category", "company_size"),
    )
    missing += _blank_fields(business, ("business_proof_type",))
    if business is not None and business.gst_registered and not _gstin_is_valid(business.gstin):
        missing.append("gstin")
    missing += _blank_fields(business, ("address", "area", "city", "state", "pin_code"))
    if business is None or business.latitude is None or business.longitude is None:
        missing += ["latitude", "longitude"]
    return missing + _blank_fields(employer, ("poster_role", "id_document_type"))


def required_check_codes(partner: PartnerProfile) -> list[str]:
    """The manual checks Operations must pass before approving this employer, in review order."""
    employer = getattr(partner, "employer_profile", None)
    if employer is None:
        return []
    code = EmployerReviewCheck.Code
    if employer.hiring_as == EmployerProfile.HiringAs.INDIVIDUAL:
        return [code.NAME_MATCHES_ID, code.SELFIE_MATCHES_ID]
    if employer.hiring_as != EmployerProfile.HiringAs.BUSINESS:
        return []
    business = getattr(partner, "business_profile", None)
    has_gst = business is not None and business.gst_registered
    return [
        *([code.GST_ACTIVE_ON_PORTAL] if has_gst else []),
        code.PROOF_MATCHES_BUSINESS,
        code.POSTER_ID_MATCHES,
        code.AUTHORITY_CONFIRMED,
    ]


def _hint(code: str, *, warn: bool, ok: str, warning: str) -> dict[str, str]:
    return {"code": code, "level": "WARN" if warn else "OK", "message": warning if warn else ok}


def _gstin_hints(partner: PartnerProfile, business: PartnerBusinessProfile) -> list[dict[str, str]]:
    try:
        facts = validate_gstin(business.gstin)
    except GstinInvalidError:
        return []
    others = (
        PartnerBusinessProfile.objects.filter(gstin=facts.gstin)
        .exclude(partner=partner)
        .select_related("partner")
    )
    names = sorted({other.legal_name or other.partner.display_name for other in others})
    structure = business.get_legal_structure_display() or "not given"
    return [
        _hint(
            "GSTIN_STATE_MISMATCH",
            warn=facts.state_name.casefold() != business.state.strip().casefold(),
            ok="The GSTIN's state matches the business state.",
            warning=(
                f"The GSTIN is for {facts.state_name}, but the state given is {business.state}."
            ),
        ),
        _hint(
            "PAN_TYPE_MISMATCH",
            warn=PAN_HOLDER_STRUCTURE.get(facts.pan_holder_letter) != business.legal_structure,
            ok="The PAN's holder type fits the legal structure.",
            warning=(
                f"The PAN's 4th letter ({facts.pan_holder_letter}) does not fit the legal "
                f"structure ({structure})."
            ),
        ),
        _hint(
            "DUPLICATE_GSTIN",
            warn=bool(names),
            ok="No other business uses this GSTIN.",
            warning=f"Another business already uses this GSTIN: {', '.join(names)}.",
        ),
    ]


def employer_hints(partner: PartnerProfile) -> list[dict[str, str]]:
    """Read-only pointers for the reviewer; they never block anything.

    Each applicable check gives one hint, OK or WARN. Business only: an individual has no GSTIN
    or proof to compare.
    """
    employer = getattr(partner, "employer_profile", None)
    business = getattr(partner, "business_profile", None)
    if employer is None or employer.hiring_as != EmployerProfile.HiringAs.BUSINESS:
        return []
    if business is None:
        return []
    hints: list[dict[str, str]] = []
    if business.gst_registered:
        hints += _gstin_hints(partner, business)
    else:
        hints.append(
            _hint(
                "NO_GST",
                warn=True,
                ok="",
                warning="Check the business proof carefully.",
            )
        )
    if business.business_proof_type == PartnerBusinessProfile.BusinessProofType.UDYAM:
        hints.append(
            _hint(
                "UDYAM_PROOF",
                warn=True,
                ok="",
                warning="Udyam is self-declared. Look for other signs the business is real.",
            )
        )
    return hints


def employer_checks_for(application: PartnerApplication) -> list[dict[str, Any]]:
    """Every check this employer needs, each with its result so far (`result` is null if unset)."""
    recorded = {
        check.code: check
        for check in EmployerReviewCheck.objects.filter(application=application).select_related(
            "checked_by"
        )
    }
    rows: list[dict[str, Any]] = []
    for code in required_check_codes(application.partner):
        check = recorded.get(code)
        rows.append(
            {
                "code": code,
                "label": EmployerReviewCheck.Code(code).label,
                "result": check.result if check else None,
                "note": check.note if check else "",
                "checked_by_name": check.checked_by.full_name if check else "",
                "checked_at": check.checked_at if check else None,
            }
        )
    return rows


def _blank_fields(source: object | None, names: Sequence[str]) -> list[str]:
    """The names whose value is missing or blank on `source` (all of them when it is missing)."""
    return [name for name in names if source is None or not str(getattr(source, name)).strip()]


def _gstin_is_valid(raw: str) -> bool:
    try:
        validate_gstin(raw)
    except GstinInvalidError:
        return False
    return True


def partner_has_required_consents(partner: PartnerProfile) -> bool:
    """Whether the Partner holds a live receipt for every agreement submission requires.

    Compared by document id, so a receipt for a superseded version does not count: republishing
    the legal text re-prompts every applicant. No published requirement means nobody can submit,
    rather than everybody — an empty legal set is a deployment fault, not a waiver.
    """
    required_ids = set(required_partner_consent_documents().values_list("id", flat=True))
    if not required_ids:
        return False
    accepted_ids = set(
        PartnerConsent.objects.filter(
            partner=partner,
            document_id__in=required_ids,
            withdrawn_at__isnull=True,
        ).values_list("document_id", flat=True),
    )
    return required_ids.issubset(accepted_ids)


def partner_application_for_user(user: User) -> PartnerApplication | None:
    return (
        PartnerApplication.objects.filter(partner__user=user)
        .select_related("partner", "reviewed_by")
        .prefetch_related(
            "partner__skill_links__skill",
            "partner__service_links__variant",
            "partner__service_area_links__service_area",
            "partner__consents",
            Prefetch(
                "documents",
                queryset=PartnerDocument.objects.order_by("kind", "-version"),
            ),
            "transitions",
        )
        .first()
    )


def partner_profile_for_user(user: User) -> PartnerProfile | None:
    return PartnerProfile.objects.filter(user=user).select_related("application").first()


def operations_partner_application_queue(
    *,
    actor: User,
    status: str | None,
    assigned_to_me: bool,
    unassigned: bool,
    track: str | None = None,
    area_pending: bool = False,
) -> QuerySet[PartnerApplication]:
    queryset = PartnerApplication.objects.select_related(
        "partner",
        "review_assigned_to",
    )
    if track is not None:
        queryset = queryset.filter(track=track)
    if area_pending:
        queryset = (
            queryset.filter(
                status__in=(
                    PartnerApplication.Status.SUBMITTED,
                    PartnerApplication.Status.UNDER_REVIEW,
                ),
                area_requests__dismissed_at__isnull=True,
            )
            .exclude(
                partner__service_area_links__is_active=True,
            )
            .distinct()
        )
    elif status is None:
        queryset = queryset.filter(
            status__in=(
                PartnerApplication.Status.SUBMITTED,
                PartnerApplication.Status.UNDER_REVIEW,
                PartnerApplication.Status.CHANGES_REQUIRED,
            ),
        )
    else:
        queryset = queryset.filter(status=status)
    if assigned_to_me:
        queryset = queryset.filter(review_assigned_to=actor)
    if unassigned:
        queryset = queryset.filter(review_assigned_to__isnull=True)
    return queryset.order_by("submitted_at", "id")


#: Fewer digits than this is too short to be a number anyone is looking for.
MIN_PHONE_SEARCH_DIGITS = 4
#: An Indian mobile number without its country code.
MOBILE_DIGITS = 10


def directory_search(query: str) -> Q:
    """A name, or a mobile number however it was typed.

    Phones are stored as `+91XXXXXXXXXX`. Spaces, dashes and a leading `+91`/`0` are dropped and
    the last ten digits matched, so "98765 43210", "+91 98765-43210" and "098765 43210" all find
    the same Partner; four or more digits match part of a number. Exported for tests.
    """
    match = Q(display_name__icontains=query) | Q(user__full_name__icontains=query)
    digits = "".join(character for character in query if character.isdigit())
    if len(digits) >= MIN_PHONE_SEARCH_DIGITS:
        match |= Q(user__phone_number__contains=digits[-MOBILE_DIGITS:])
    return match


def operations_partner_directory(
    *,
    status: str | None = None,
    skill_codes: Sequence[str] = (),
    query: str = "",
) -> QuerySet[PartnerProfile]:
    """Every Partner on the platform, filtered the way a manager browses them.

    Distinct from `operations_partner_application_queue`, which is a *worklist*: it shows the
    handful of applications awaiting a decision, defaults to the three in-review statuses and is
    ordered by how long somebody has been waiting. This is a *directory* — it shows approved,
    suspended and offboarded Partners too, because "who works for us" is a different question
    from "what needs reviewing today", and answering it from the review queue would hide every
    Partner already approved.

    Skills filter as a union rather than an intersection: picking Electrical and Plumbing in a
    directory means "show me either", which is how a person reads a multi-select. The
    intersection reading belongs to dispatch, where a visit genuinely needs every skill at once
    (`carts.availability._eligible_partners`), and the two must not be confused — this one is
    browsing, that one is staffing.

    Two queries regardless of page size: the page itself, and one prefetch for the skill chips.
    Counts are annotated rather than prefetched, so a Partner serving forty areas costs the same
    as one serving one.
    """

    queryset = (
        PartnerProfile.objects.select_related("application", "user")
        .prefetch_related(
            Prefetch(
                "skill_links",
                queryset=PartnerSkill.objects.filter(is_active=True).select_related("skill"),
            ),
        )
        .annotate(
            service_count=Count(
                "service_links", filter=Q(service_links__is_active=True), distinct=True
            ),
            service_area_count=Count(
                "service_area_links", filter=Q(service_area_links__is_active=True), distinct=True
            ),
        )
    )
    if status is not None:
        queryset = queryset.filter(application__status=status)
    if query.strip():
        queryset = queryset.filter(directory_search(query.strip()))
    if skill_codes:
        queryset = queryset.filter(
            skill_links__skill__code__in=list(skill_codes),
            skill_links__is_active=True,
        )
    # `distinct` because the skill join multiplies rows for a Partner holding several of the
    # filtered skills — without it the directory lists the same person once per matching skill.
    return queryset.distinct().order_by("display_name", "id")


def operations_partner_detail(partner_id: uuid.UUID) -> PartnerProfile | None:
    """One Partner, with everything the management screen shows and nothing it does not.

    Document *rows* are prefetched for their kind and status; their contents are not, and this
    projection deliberately publishes no URL for them. Revealing a document stays behind
    `OperationsPartnerDocumentAccessView`, which mints a short-lived link and records who looked
    — a management screen that rendered them inline would route around that audit entirely.
    """

    return (
        PartnerProfile.objects.filter(id=partner_id)
        .select_related("application", "application__reviewed_by", "user")
        .prefetch_related(
            Prefetch(
                "skill_links",
                queryset=PartnerSkill.objects.filter(is_active=True).select_related("skill"),
            ),
            Prefetch(
                "service_links",
                queryset=PartnerService.objects.filter(is_active=True).select_related(
                    "variant__service"
                ),
            ),
            Prefetch(
                "service_area_links",
                queryset=PartnerServiceArea.objects.filter(is_active=True).select_related(
                    "service_area"
                ),
            ),
            "application__documents",
            "application__transitions",
        )
        .first()
    )


def operations_partner_application_detail(
    application_id: uuid.UUID,
) -> PartnerApplication | None:
    return (
        PartnerApplication.objects.filter(id=application_id)
        .select_related("partner", "reviewed_by", "review_assigned_to")
        .prefetch_related(
            "partner__skill_links__skill",
            "partner__service_links__variant",
            "partner__service_area_links__service_area",
            "partner__consents",
            Prefetch(
                "documents",
                queryset=PartnerDocument.objects.order_by("kind", "-version"),
            ),
            "transitions",
        )
        .first()
    )


def partner_schedule(
    partner: PartnerProfile,
) -> tuple[
    QuerySet[PartnerAvailabilityRule],
    QuerySet[PartnerAvailabilityException],
]:
    rules = PartnerAvailabilityRule.objects.filter(partner=partner).select_related("service_area")
    exceptions = PartnerAvailabilityException.objects.filter(partner=partner).select_related(
        "service_area",
    )
    if partner.base_postal_code:
        active_ids = partner.service_area_links.filter(is_active=True).values("service_area_id")
        rules = rules.filter(service_area_id__in=active_ids, is_active=True)
        exceptions = exceptions.filter(service_area_id__in=active_ids)
    return rules, exceptions


def partner_available_during(
    *,
    partner: PartnerProfile,
    service_area: ServiceArea,
    starts_at: datetime,
    duration_minutes: int,
) -> bool:
    """Return explicit schedule availability for one occupied range; empty means unavailable."""

    from apps.partners.schedule_windows import schedule_covers  # noqa: PLC0415

    return schedule_covers(
        area=service_area,
        rules=list(
            PartnerAvailabilityRule.objects.filter(
                calendar_filter(service_area),
                partner=partner,
                is_active=True,
            )
        ),
        exceptions=list(
            PartnerAvailabilityException.objects.filter(
                calendar_filter(service_area),
                partner=partner,
            )
        ),
        starts_at=starts_at,
        duration_minutes=duration_minutes,
    )


def availability_window_contains(
    local_start: datetime,
    local_end: datetime,
    *,
    starts_at: time,
    ends_at: time,
    ends_next_day: bool,
) -> bool:
    opens = datetime.combine(local_start.date(), starts_at, tzinfo=local_start.tzinfo)
    closes_date = local_start.date() + timedelta(days=1) if ends_next_day else local_start.date()
    closes = datetime.combine(closes_date, ends_at, tzinfo=local_start.tzinfo)
    return opens <= local_start and local_end <= closes


def presence_cache_key(partner_id: uuid.UUID) -> str:
    return f"partner:presence:{partner_id}"


def partner_presence_state(partner: PartnerProfile) -> PartnerPresenceState:
    try:
        payload = cache.get(presence_cache_key(partner.id))
    except Exception:
        return PartnerPresenceState(False, None)
    if not isinstance(payload, dict):
        return PartnerPresenceState(False, None)
    raw_session_id = payload.get("session_id")
    try:
        session_id = uuid.UUID(str(raw_session_id))
    except (TypeError, ValueError):
        return PartnerPresenceState(False, None)
    return PartnerPresenceState(True, session_id)

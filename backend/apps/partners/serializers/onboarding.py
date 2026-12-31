"""Onboarding: the application a Partner submits, and the person it turns into.

Covers the applicant's own draft/submit contracts, the document upload and
finalize handshake, the consent and skill vocabularies the form offers, the
Operations review-queue and transition projections, and the profile reads that
answer *who is this Partner* as distinct from *what did they fill in to join*.

The boundary: everything here is about the application record and the profile it
belongs to. Scheduling and presence live in `availability`; the Operations
management directory lives in `directory`; the M2 capability, insurance, gate and
crew contracts live in `m2`.
"""

import re
from datetime import datetime
from typing import Any

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.partners.capabilities import (
    WORK_KIND_CHOICES,
    WorkRequestInput,
    work_kind_for,
    work_requests_for,
)
from apps.partners.coverage import confirm_pin
from apps.partners.gstin import GstinInvalidError
from apps.partners.gstin import validate_gstin as parse_gstin
from apps.partners.models import (
    EmployerProfile,
    EmployerReviewCheck,
    PartnerApplication,
    PartnerApplicationTransition,
    PartnerBusinessProfile,
    PartnerCapability,
    PartnerConsent,
    PartnerConsentDocument,
    PartnerDocument,
    PartnerProfile,
    Skill,
)
from apps.partners.selectors import (
    employer_checks_for,
    employer_hints,
    employer_missing_fields,
    offered_document_kinds,
    partner_has_required_consents,
    required_document_kinds,
)
from apps.payouts.models import PartnerPayoutAccount

#: Serializer context value for the applicant reading their own application. Without it the
#: payload is the Operations view, with every reason and the reviewer's id.
APPLICANT_AUDIENCE = "applicant"


class PartnerConsentInputSerializer(serializers.Serializer[dict[str, object]]):
    purpose = serializers.SlugField(max_length=100)
    document_version = serializers.CharField(max_length=80)


class PartnerWorkRequestInputSerializer(serializers.Serializer[dict[str, object]]):
    """One team or project service the Partner asks for, with its details.

    A draft may leave details out; they are required when the application or request is sent.
    """

    variant_id = serializers.UUIDField()
    max_crew_size = serializers.IntegerField(
        required=False, allow_null=True, min_value=1, max_value=10000
    )
    max_project_value_paise = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    registration_answers = serializers.DictField(required=False, default=dict)


class WorkBaseSerializer(serializers.Serializer[dict[str, object]]):
    """With a confirmed PIN the server derives coverage. Older clients keep explicit areas."""

    base_postal_code = serializers.RegexField(r"^[1-9][0-9]{5}$", required=False)

    base_latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-90, max_value=90
    )
    base_longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-180, max_value=180
    )
    travel_radius_km = serializers.ChoiceField(choices=PartnerProfile.TRAVEL_RADII_KM)

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        if not {"base_latitude", "base_longitude", "travel_radius_km"}.issubset(attrs):
            raise serializers.ValidationError("Confirm both coordinates and the travel distance.")
        if "base_postal_code" in attrs:
            confirm_pin(attrs)
        return attrs


class CoveragePreviewSerializer(serializers.Serializer[dict[str, object]]):
    areas = serializers.ListField(child=serializers.CharField(), read_only=True)
    pending = serializers.BooleanField(read_only=True)


class PartnerApplicationUpdateSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(required=False, min_value=1)
    #: ``STAY_HOST`` for partners who list their own property; they skip trades, areas and hours.
    track = serializers.ChoiceField(choices=PartnerApplication.Track.choices, required=False)
    display_name = serializers.CharField(required=False, max_length=120, trim_whitespace=True)
    biography = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    experience_years = serializers.IntegerField(required=False, min_value=0, max_value=80)
    experience_band = serializers.ChoiceField(
        choices=PartnerProfile.ExperienceBand.choices, required=False
    )
    work_base = WorkBaseSerializer(required=False)
    instant_only = serializers.BooleanField(required=False)
    #: True records the partner's own opt-in to scheduled jobs being assigned during their
    #: hours, even when offline (`dispatch.SCHEDULED_CONSENT_PURPOSE`). Never pre-ticked.
    scheduled_consent = serializers.BooleanField(required=False, write_only=True)
    skill_codes = serializers.ListField(
        child=serializers.SlugField(max_length=100),
        required=False,
    )
    service_variant_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
    )
    service_area_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
    )
    requested_postal_codes = serializers.ListField(
        child=serializers.CharField(max_length=6),
        required=False,
    )
    consents = PartnerConsentInputSerializer(many=True, required=False)
    #: The team and project services the Partner asks for, as a whole list: a service left out is
    #: taken off the application. Fixed-price services stay in `service_variant_ids`.
    work_requests = serializers.ListField(
        child=PartnerWorkRequestInputSerializer(),
        required=False,
    )
    device_identifier = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=128,
        write_only=True,
    )

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        if "experience_band" in attrs and "experience_years" in attrs:
            raise serializers.ValidationError(
                {"experience_band": "Choose a band or enter exact years."}
            )
        if attrs.get("scheduled_consent") is False:
            raise serializers.ValidationError(
                {"scheduled_consent": "Choose instant jobs only to stop scheduled jobs."}
            )
        for field in ("skill_codes", "service_variant_ids", "service_area_ids"):
            values = attrs.get(field)
            if isinstance(values, list) and len(values) != len(set(values)):
                raise serializers.ValidationError({field: "Duplicate values are not allowed."})
        work_requests = attrs.get("work_requests")
        if isinstance(work_requests, list):
            ids = [item["variant_id"] for item in work_requests]
            if len(ids) != len(set(ids)):
                raise serializers.ValidationError(
                    {"work_requests": "Each service may be asked for once."},
                )
        consents = attrs.get("consents")
        if isinstance(consents, list):
            purposes = [consent["purpose"] for consent in consents]
            if len(purposes) != len(set(purposes)):
                raise serializers.ValidationError(
                    {"consents": "Only one acceptance per consent purpose is allowed."},
                )
        mutable_fields = set(attrs) - {"expected_version", "device_identifier"}
        if not mutable_fields:
            raise serializers.ValidationError(
                "Supply at least one application field to update.",
            )
        return attrs


class PartnerDocumentUploadRequestSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)
    kind = serializers.ChoiceField(choices=PartnerDocument.Kind.choices)
    content_type = serializers.ChoiceField(
        choices=("image/jpeg", "image/png", "application/pdf"),
    )
    size_bytes = serializers.IntegerField(min_value=1, max_value=20 * 1024 * 1024)
    sha256 = serializers.RegexField(regex=r"^[0-9a-f]{64}$", max_length=64)


class PartnerDocumentUploadSerializer(serializers.Serializer[dict[str, object]]):
    id = serializers.UUIDField(read_only=True)
    kind = serializers.ChoiceField(choices=PartnerDocument.Kind.choices, read_only=True)
    object_key = serializers.CharField(read_only=True)
    content_type = serializers.CharField(read_only=True)
    size_bytes = serializers.IntegerField(read_only=True)
    sha256 = serializers.CharField(read_only=True)
    upload_url = serializers.URLField(read_only=True)
    upload_token = serializers.CharField(read_only=True)
    resumable_url = serializers.URLField(read_only=True)
    expires_at = serializers.DateTimeField(read_only=True)


class PartnerDocumentFinalizeSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)
    upload_id = serializers.UUIDField()


class ExpectedVersionSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)


class OperationsRemoveAreaSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)
    service_area_id = serializers.UUIDField()
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class OperationsTransitionSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)
    target_status = serializers.ChoiceField(
        choices=(
            PartnerApplication.Status.UNDER_REVIEW,
            PartnerApplication.Status.CHANGES_REQUIRED,
            PartnerApplication.Status.APPROVED,
            PartnerApplication.Status.DECLINED,
            PartnerApplication.Status.SUSPENDED,
            PartnerApplication.Status.OFFBOARDED,
        ),
    )
    # Optional for the decisions that do not need one, so leaving it out means "no reason". The
    # default matters: the service takes ``reason`` as a required argument, and an omitted field
    # used to reach it as a missing keyword — a 500 on every Approve with the reason box empty.
    reason = serializers.CharField(required=False, allow_blank=True, max_length=2000, default="")


class OperationsDocumentReviewSerializer(serializers.Serializer[dict[str, object]]):
    decision = serializers.ChoiceField(
        choices=(PartnerDocument.Status.APPROVED, PartnerDocument.Status.REJECTED),
    )
    reason = serializers.CharField(required=False, default="", allow_blank=True, max_length=2000)
    expires_on = serializers.DateField(
        required=False,
        allow_null=True,
        help_text=(
            "The last valid day printed on the document. Required to approve a commercial permit, "
            "and a shared-ride driver's licence, registration certificate or insurance."
        ),
    )


class OperationsApplicationQueueQuerySerializer(serializers.Serializer[dict[str, object]]):
    status = serializers.ChoiceField(
        choices=(
            PartnerApplication.Status.SUBMITTED,
            PartnerApplication.Status.UNDER_REVIEW,
            PartnerApplication.Status.CHANGES_REQUIRED,
        ),
        required=False,
    )
    assigned_to_me = serializers.BooleanField(required=False, default=False)
    unassigned = serializers.BooleanField(required=False, default=False)
    track = serializers.ChoiceField(choices=PartnerApplication.Track.choices, required=False)
    area_pending = serializers.BooleanField(required=False, default=False)
    cursor = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        if attrs.get("assigned_to_me") and attrs.get("unassigned"):
            raise serializers.ValidationError(
                "Choose either assigned_to_me or unassigned, not both.",
            )
        return attrs


class PartnerDocumentReviewAccessSerializer(serializers.Serializer[dict[str, object]]):
    review_url = serializers.URLField(read_only=True)
    expires_at = serializers.DateTimeField(read_only=True)


class PartnerDocumentDetailMetadataSerializer(serializers.ModelSerializer[PartnerDocument]):
    label = serializers.CharField(read_only=True)  # type: ignore[assignment]
    file_name = serializers.CharField(read_only=True)
    mime_type = serializers.CharField(source="content_type", read_only=True)
    file_size = serializers.IntegerField(source="size_bytes", read_only=True)
    rejection_reason = serializers.CharField(
        source="review_reason", read_only=True, allow_null=True
    )

    class Meta:
        model = PartnerDocument
        fields = (
            "id",
            "kind",
            "label",
            "status",
            "version",
            "file_name",
            "mime_type",
            "file_size",
            "uploaded_at",
            "rejection_reason",
        )
        read_only_fields = fields


class PartnerDocumentApplicantAccessSerializer(serializers.Serializer[dict[str, object]]):
    document = PartnerDocumentDetailMetadataSerializer(read_only=True)
    access_url = serializers.URLField(read_only=True)
    expires_at = serializers.DateTimeField(read_only=True, required=False)


class PartnerConsentSerializer(serializers.ModelSerializer[PartnerConsent]):
    class Meta:
        model = PartnerConsent
        fields = ("id", "purpose", "document_version", "accepted_at", "withdrawn_at")
        read_only_fields = fields


class PartnerConsentDocumentSerializer(serializers.ModelSerializer[PartnerConsentDocument]):
    class Meta:
        model = PartnerConsentDocument
        fields = (
            "purpose",
            "title",
            "document_version",
            "document_url",
            "is_required_for_submission",
            "published_at",
        )
        read_only_fields = fields


class PartnerSkillOptionSerializer(serializers.ModelSerializer[Skill]):
    """A skill a Partner can claim — and, since Wave C7, the id a rate card is published against.

    `id` was added because of what its absence did on a different screen. `m2_rate_card_publish`
    takes `skill_id` as a uuid, and this was the only endpoint that lists skills; publishing
    `code`, `name` and `description` and withholding the id meant the form that decides **what
    every A3 customer in a city is charged** required an operator to type a uuid they had no way to
    look up. Paste the wrong one and the price is published against the wrong trade, and it is
    priced into every booking made until somebody notices.

    Read-only and additive: the applicant-onboarding chooser that already reads this list is
    unaffected by a field it does not use.
    """

    class Meta:
        model = Skill
        fields = ("id", "code", "name", "description")
        read_only_fields = fields


class PartnerWorkVariantSerializer(serializers.Serializer[dict[str, object]]):
    """One size or kind of a service ("2 burner"). The application stores these ids."""

    id = serializers.UUIDField()
    code = serializers.CharField()
    name = serializers.CharField()
    required_skill_code = serializers.CharField(allow_blank=True)
    #: How the work comes in. `FIXED_PRICE` is stored on the application as a service;
    #: `TEAM_WORK` and `VISIT_AND_QUOTE` are asked for as `work_requests` and approved one by one.
    work_kind = serializers.ChoiceField(choices=WORK_KIND_CHOICES)
    #: The request fields this work needs (`max_crew_size`, `max_project_value_paise`). Empty for
    #: fixed-price work.
    asks = serializers.ListField(child=serializers.CharField())
    #: Extra questions this service asks, from its published schema. Empty is the ordinary state.
    registration_questions = serializers.ListField(child=serializers.JSONField())
    requires_insurance = serializers.BooleanField()


class PartnerWorkGroupSerializer(serializers.Serializer[dict[str, object]]):
    """The group a service sits in: the photo tile a customer taps ("Construction labour")."""

    id = serializers.UUIDField()
    slug = serializers.CharField()
    name = serializers.CharField()
    icon_key = serializers.CharField(allow_blank=True)
    image_url = serializers.CharField(allow_blank=True)
    display_order = serializers.IntegerField()


class PartnerWorkServiceSerializer(serializers.Serializer[dict[str, object]]):
    """A service a Partner can offer ("Gas Stove Repair") with the variants under it."""

    id = serializers.UUIDField()
    slug = serializers.CharField()
    name = serializers.CharField()
    group = PartnerWorkGroupSerializer()
    variants = PartnerWorkVariantSerializer(many=True)


class PartnerWorkRequestSerializer(serializers.Serializer[dict[str, object]]):
    """One team or project service the Partner asked for, and where its review stands."""

    id = serializers.UUIDField()
    variant_id = serializers.UUIDField()
    service_name = serializers.CharField()
    group_name = serializers.CharField()
    category_name = serializers.CharField()
    work_kind = serializers.ChoiceField(choices=WORK_KIND_CHOICES)
    status = serializers.ChoiceField(choices=PartnerCapability.Status.choices)
    max_crew_size = serializers.IntegerField(allow_null=True)
    max_project_value_paise = serializers.IntegerField(allow_null=True)
    registration_answers = serializers.DictField()
    #: Operations' note when they asked for a fix, refused or paused it. Empty otherwise.
    review_notes = serializers.CharField(allow_blank=True)
    requires_insurance = serializers.BooleanField()
    updated_at = serializers.DateTimeField()


class PartnerWorkRequestBatchSerializer(serializers.Serializer[dict[str, object]]):
    requests = PartnerWorkRequestInputSerializer(many=True, allow_empty=False)

    def validate_requests(self, value: list[dict[str, object]]) -> list[dict[str, object]]:
        ids = [item["variant_id"] for item in value]
        if len(ids) != len(set(ids)):
            raise serializers.ValidationError("Each service may be asked for once.")
        return value


class PartnerWorkRequestListSerializer(serializers.Serializer[dict[str, object]]):
    work_requests = PartnerWorkRequestSerializer(many=True)


def work_request_payload(capability: PartnerCapability) -> dict[str, object]:
    """One capability as a work request: the shape both the Partner and Operations read."""
    service = capability.variant.service
    return {
        "id": capability.id,
        "variant_id": capability.variant_id,
        "service_name": service.name,
        "group_name": service.subcategory.name,
        "category_name": service.subcategory.category.name,
        "work_kind": work_kind_for(capability.archetype) or "FIXED_PRICE",
        "status": capability.status,
        "max_crew_size": capability.max_crew_size,
        "max_project_value_paise": capability.max_project_value_paise,
        "registration_answers": capability.registration_answers or {},
        "review_notes": capability.review_notes,
        "requires_insurance": capability.requires_insurance,
        "updated_at": capability.updated_at,
    }


def work_request_inputs(items: list[dict[str, Any]]) -> list[WorkRequestInput]:
    return [
        WorkRequestInput(
            variant_id=item["variant_id"],
            max_crew_size=item.get("max_crew_size"),
            max_project_value_paise=item.get("max_project_value_paise"),
            registration_answers=dict(item.get("registration_answers") or {}),
        )
        for item in items
    ]


class PartnerWorkCategorySerializer(serializers.Serializer[dict[str, object]]):
    """A trade on "Your work" with every service a Partner can offer under it."""

    id = serializers.UUIDField()
    slug = serializers.CharField()
    name = serializers.CharField()
    icon_key = serializers.CharField(allow_blank=True)
    image_url = serializers.CharField(allow_blank=True)
    services = PartnerWorkServiceSerializer(many=True)


class PartnerDocumentSerializer(serializers.ModelSerializer[PartnerDocument]):
    file_name = serializers.CharField(read_only=True)
    can_replace = serializers.SerializerMethodField()

    class Meta:
        model = PartnerDocument
        fields = (
            "id",
            "kind",
            "version",
            "content_type",
            "size_bytes",
            "sha256",
            "scan_status",
            "scanned_at",
            "status",
            "review_reason",
            "uploaded_at",
            "reviewed_at",
            "file_name",
            "can_replace",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.BooleanField())
    def get_can_replace(document: PartnerDocument) -> bool:
        """Whether the Partner may upload a new version of this document right now.

        Only the newest version of a kind can be replaced, and only when the application allows
        it (`PartnerApplication.allows_document_change`, the rule the upload endpoint enforces).
        Clients render a Replace action from this flag and nothing else.
        """
        application = document.application
        latest = max(
            (other for other in application.documents.all() if other.kind == document.kind),
            key=lambda other: other.version,
            default=None,
        )
        if latest is None or latest.pk != document.pk:
            return False
        return application.allows_document_change(latest)


class OperationsApplicationQueueItemSerializer(
    serializers.ModelSerializer[PartnerApplication],
):
    display_name = serializers.CharField(source="partner.display_name", read_only=True)
    review_assigned_to_id = serializers.UUIDField(read_only=True, allow_null=True)
    area_pending = serializers.SerializerMethodField()
    area_tag = serializers.SerializerMethodField()

    class Meta:
        model = PartnerApplication
        fields = (
            "id",
            "status",
            "track",
            "version",
            "display_name",
            "submitted_at",
            "review_assigned_to_id",
            "review_assigned_at",
            "updated_at",
            "area_pending",
            "area_tag",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.BooleanField())
    def get_area_pending(application: PartnerApplication) -> bool:
        has_linked_areas = application.partner.service_area_links.filter(is_active=True).exists()
        has_open_requests = application.area_requests.filter(dismissed_at__isnull=True).exists()
        return not has_linked_areas and has_open_requests

    @staticmethod
    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_area_tag(application: PartnerApplication) -> str | None:
        from apps.partners.selectors import partner_area_request_rows  # noqa: PLC0415

        requests = partner_area_request_rows(application)
        active_areas_count = application.partner.service_area_links.filter(is_active=True).count()

        if not requests:
            return None

        ready_req = next((r for r in requests if r["status"] == "READY"), None)
        if ready_req:
            area_name = ready_req.get("covering_area_name") or "open area"
            return f"Ready · now in {area_name}"

        if active_areas_count == 0:
            pin = requests[0]["postal_code"]
            return f"Area pending · {pin}"

        open_requests = [r for r in requests if r["status"] in ("WAITING", "AREA_FULL")]
        if open_requests:
            plural_areas = "area" if active_areas_count == 1 else "areas"
            plural_pins = "PIN" if len(open_requests) == 1 else "PINs"
            return f"{active_areas_count} {plural_areas} · {len(open_requests)} {plural_pins} asked"

        return None


class OperationsApplicationQueuePageSerializer(serializers.Serializer[dict[str, object]]):
    next = serializers.URLField(read_only=True, allow_null=True)
    previous = serializers.URLField(read_only=True, allow_null=True)
    results = OperationsApplicationQueueItemSerializer(many=True, read_only=True)


class PartnerApplicationTransitionSerializer(
    serializers.ModelSerializer[PartnerApplicationTransition],
):
    class Meta:
        model = PartnerApplicationTransition
        fields = (
            "id",
            "from_status",
            "to_status",
            "reason_code",
            "reason",
            "application_version",
            "occurred_at",
        )
        read_only_fields = fields


class PartnerProfileUpdateSerializer(serializers.Serializer[dict[str, object]]):
    """What a Partner may change about themselves without a review.

    `default_location_text` is the registered pickup / address used to prefill A7
    rental ads (still editable per asset).

    **Not** `display_name`. It is the name on the application Operations checked
    against the Partner's ID, so it is fixed once the application is sent; before
    that it is edited on the application itself.

    **Not** `phone_number`. That is the login credential: changing it moves who
    can sign in, so it belongs behind an OTP challenge on the *new* number, not
    behind a field on a profile form. A `PATCH` that accepted it would either let
    a hijacked session lock the real Partner out, or let a typo do the same by
    accident.

    Skills and service areas are absent for a different reason: Operations
    reviewed them, and a field here would silently reopen a reviewed decision.
    """

    work_base = WorkBaseSerializer(required=False)
    biography = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    instant_only = serializers.BooleanField(required=False)
    scheduled_paused = serializers.BooleanField(required=False)
    #: The same opt-in as on the application. Required before scheduled jobs are switched on
    #: for a partner who has not agreed to the current version yet.
    scheduled_consent = serializers.BooleanField(required=False, write_only=True)
    device_identifier = serializers.CharField(
        required=False, allow_blank=True, max_length=128, write_only=True
    )
    default_location_text = serializers.CharField(
        max_length=240, required=False, allow_blank=True, trim_whitespace=True
    )

    @staticmethod
    def validate_default_location_text(value: str) -> str:
        return value.strip()

    @staticmethod
    def validate_scheduled_consent(value: bool) -> bool:
        if not value:
            raise serializers.ValidationError("Choose instant jobs only to stop scheduled jobs.")
        return value


class PartnerProfileSerializer(serializers.ModelSerializer[PartnerProfile]):
    """Who the Partner is, as distinct from the form they filled in to join.

    `GET /partner/me/` used to return the application, which is why the app had no
    profile screen worth the name: opening "Profile" showed a half-finished
    onboarding draft. An application is a *submission* with a review lifecycle; a
    profile is a standing record of a person who works here. Those stop being the
    same thing the moment onboarding is approved.

    Carries what a Partner would expect to see about themselves and nothing about
    anyone else: no reviewer, no internal review notes, no other Partner's areas.
    `approval_status` is published because it decides whether they can work at
    all, and a Partner is entitled to know that without reading it off a rejected
    request. `instant_paused_until` likewise: a partner paused from instant offers
    after missed visits (`fulfilment.visit_clock`) is told until when, not left to
    wonder why the offers stopped.
    """

    phone_number = serializers.CharField(source="user.phone_number", read_only=True)
    approval_status = serializers.SerializerMethodField()
    skills = serializers.SerializerMethodField()
    service_areas = serializers.SerializerMethodField()
    member_since = serializers.DateTimeField(source="created_at", read_only=True)
    has_payout_account = serializers.SerializerMethodField()
    scheduled_consent_at = serializers.SerializerMethodField()

    class Meta:
        model = PartnerProfile
        fields = (
            "id",
            "display_name",
            "phone_number",
            "biography",
            "experience_years",
            "experience_band",
            "base_postal_code",
            "base_latitude",
            "base_longitude",
            "travel_radius_km",
            "instant_only",
            "scheduled_paused",
            "scheduled_consent_at",
            "approval_status",
            "skills",
            "service_areas",
            "member_since",
            "has_payout_account",
            "default_location_text",
            "instant_paused_until",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_scheduled_consent_at(profile: PartnerProfile) -> datetime | None:
        """When the partner agreed to the current scheduled-assignment terms, or null."""
        from apps.partners.services.schedule import scheduled_consent  # noqa: PLC0415

        receipt = scheduled_consent(profile)
        return None if receipt is None else receipt.accepted_at

    @staticmethod
    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_approval_status(profile: PartnerProfile) -> str | None:
        application = getattr(profile, "application", None)
        return None if application is None else str(application.status)

    @staticmethod
    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_skills(profile: PartnerProfile) -> list[str]:
        """The work this Partner is approved to do, named the way a customer sees it."""
        return sorted(
            {link.variant.service.name for link in profile.service_links.all() if link.is_active}
        )

    @staticmethod
    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_service_areas(profile: PartnerProfile) -> list[str]:
        """Where this Partner works: the areas going online counts them in, and no others.

        The partner apps show this as "Working in" beside the Go online button, so an area
        Operations switched off is left out here exactly as `presence.go_online` leaves it out.
        """
        return sorted(
            {
                link.service_area.name
                for link in profile.service_area_links.all()
                if link.is_active and link.service_area.is_active
            }
        )

    @staticmethod
    @extend_schema_field(serializers.BooleanField())
    def get_has_payout_account(profile: PartnerProfile) -> bool:
        """Whether money has somewhere to go.

        Verified only: a pending or rejected account cannot be paid to, so
        reporting it as "set up" would tell a Partner their earnings are on the
        way when nothing can leave. No account details are published here.
        """
        return PartnerPayoutAccount.objects.filter(
            partner=profile,
            status=PartnerPayoutAccount.Status.VERIFIED,
        ).exists()


class EmployerBusinessSerializer(serializers.ModelSerializer[PartnerBusinessProfile]):
    """An employer's business as the applicant sees it. The logo is a public, absolute URL."""

    logo_url = serializers.SerializerMethodField()

    class Meta:
        model = PartnerBusinessProfile
        fields = (
            "trade_name",
            "legal_name",
            "legal_structure",
            "business_category",
            "company_size",
            "gst_registered",
            "gstin",
            "business_proof_type",
            "address",
            "area",
            "city",
            "state",
            "pin_code",
            "latitude",
            "longitude",
            "logo_url",
            "website_url",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.CharField())
    def get_logo_url(self, business: PartnerBusinessProfile) -> str:
        if not business.logo:
            return ""
        url = business.logo.url
        request = self.context.get("request")
        return str(request.build_absolute_uri(url)) if request is not None else str(url)


class EmployerDetailsSerializer(serializers.ModelSerializer[EmployerProfile]):
    """Who is hiring. `business` is only present for someone hiring for a business."""

    business = serializers.SerializerMethodField()
    missing_fields = serializers.SerializerMethodField()

    class Meta:
        model = EmployerProfile
        fields = (
            "hiring_as",
            "poster_role",
            "id_document_type",
            "email",
            "area",
            "city",
            "pin_code",
            "business",
            "missing_fields",
        )
        read_only_fields = fields

    @extend_schema_field(EmployerBusinessSerializer(allow_null=True))
    def get_business(self, employer: EmployerProfile) -> dict[str, Any] | None:
        business = getattr(employer.partner, "business_profile", None)
        if employer.hiring_as != EmployerProfile.HiringAs.BUSINESS or business is None:
            return None
        return dict(EmployerBusinessSerializer(business, context=self.context).data)

    @staticmethod
    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_missing_fields(employer: EmployerProfile) -> list[str]:
        return employer_missing_fields(employer.partner)


def _validate_pin_code(value: str) -> None:
    if value and not re.fullmatch(r"[1-9][0-9]{5}", value):
        raise serializers.ValidationError("Enter a 6-digit pin code.", code="pin_code_invalid")


class EmployerBusinessInputSerializer(serializers.Serializer[dict[str, object]]):
    trade_name = serializers.CharField(required=False, allow_blank=True, max_length=120)
    legal_name = serializers.CharField(required=False, allow_blank=True, max_length=200)
    legal_structure = serializers.ChoiceField(
        choices=PartnerBusinessProfile.LegalStructure.choices, required=False, allow_blank=True
    )
    business_category = serializers.ChoiceField(
        choices=PartnerBusinessProfile.BusinessCategory.choices, required=False, allow_blank=True
    )
    company_size = serializers.ChoiceField(
        choices=PartnerBusinessProfile.CompanySize.choices, required=False, allow_blank=True
    )
    gst_registered = serializers.BooleanField(required=False)
    gstin = serializers.CharField(required=False, allow_blank=True, max_length=20)
    business_proof_type = serializers.ChoiceField(
        choices=PartnerBusinessProfile.BusinessProofType.choices, required=False, allow_blank=True
    )
    address = serializers.CharField(required=False, allow_blank=True, max_length=240)
    area = serializers.CharField(required=False, allow_blank=True, max_length=120)
    city = serializers.CharField(required=False, allow_blank=True, max_length=80)
    state = serializers.CharField(required=False, allow_blank=True, max_length=40)
    pin_code = serializers.CharField(
        required=False, allow_blank=True, max_length=6, validators=[_validate_pin_code]
    )
    latitude = serializers.DecimalField(
        max_digits=9,
        decimal_places=6,
        min_value=-90,
        max_value=90,
        required=False,
        allow_null=True,
    )
    longitude = serializers.DecimalField(
        max_digits=9,
        decimal_places=6,
        min_value=-180,
        max_value=180,
        required=False,
        allow_null=True,
    )
    website_url = serializers.URLField(required=False, allow_blank=True, max_length=300)

    def validate_gstin(self, value: str) -> str:
        if not value.strip():
            return ""
        try:
            return parse_gstin(value).gstin
        except GstinInvalidError as exc:
            raise serializers.ValidationError(exc.message, code=exc.code) from exc

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        has_latitude = attrs.get("latitude") is not None
        has_longitude = attrs.get("longitude") is not None
        if ("latitude" in attrs) != ("longitude" in attrs) or has_latitude != has_longitude:
            raise serializers.ValidationError(
                {"latitude": "Send the map pin's latitude and longitude together."},
                code="pin_incomplete",
            )
        return attrs


class EmployerDetailsUpdateSerializer(serializers.Serializer[dict[str, object]]):
    """Save who is hiring. Business facts live in `business`, so a home pin code and a business
    pin code can never be confused."""

    expected_version = serializers.IntegerField(min_value=1)
    display_name = serializers.CharField(required=False, max_length=120, trim_whitespace=True)
    hiring_as = serializers.ChoiceField(choices=EmployerProfile.HiringAs.choices, required=False)
    poster_role = serializers.ChoiceField(
        choices=EmployerProfile.PosterRole.choices, required=False, allow_blank=True
    )
    id_document_type = serializers.ChoiceField(
        choices=EmployerProfile.IdDocumentType.choices, required=False, allow_blank=True
    )
    email = serializers.EmailField(required=False, allow_blank=True, max_length=254)
    area = serializers.CharField(required=False, allow_blank=True, max_length=120)
    city = serializers.CharField(required=False, allow_blank=True, max_length=80)
    pin_code = serializers.CharField(
        required=False, allow_blank=True, max_length=6, validators=[_validate_pin_code]
    )
    business = EmployerBusinessInputSerializer(required=False)


class PartnerApplicationAreaDetailSerializer(serializers.Serializer[dict[str, Any]]):
    service_area_id = serializers.UUIDField()
    name = serializers.CharField()
    zone = serializers.CharField(allow_blank=True)
    hours_set = serializers.BooleanField()
    #: False when the area enables none of the partner's chosen services (the mismatch flag).
    offers_partner_trades = serializers.BooleanField()
    #: When the Partner added this area themselves ("Add PIN code"); null when Operations,
    #: registration or a starting-point move did (1.162.0).
    added_by_partner_at = serializers.DateTimeField(allow_null=True)


class PartnerAreaRequestSerializer(serializers.Serializer[dict[str, object]]):
    id = serializers.UUIDField()
    postal_code = serializers.CharField()
    place = serializers.CharField(allow_null=True)
    status = serializers.CharField()
    covering_area_id = serializers.UUIDField(allow_null=True)
    covering_area_name = serializers.CharField(allow_null=True)
    created_at = serializers.DateTimeField()
    notified_at = serializers.DateTimeField(allow_null=True)
    dismissed_at = serializers.DateTimeField(allow_null=True)


class PartnerApplicationSerializer(serializers.ModelSerializer[PartnerApplication]):
    partner_id = serializers.UUIDField(source="partner.id", read_only=True)
    review_assigned_to_id = serializers.UUIDField(read_only=True, allow_null=True)
    display_name = serializers.CharField(source="partner.display_name", read_only=True)
    biography = serializers.CharField(source="partner.biography", read_only=True)
    experience_years = serializers.IntegerField(
        source="partner.experience_years",
        allow_null=True,
        read_only=True,
    )
    experience_band = serializers.ChoiceField(
        source="partner.experience_band",
        choices=PartnerProfile.ExperienceBand.choices,
        allow_blank=True,
        read_only=True,
    )
    base_postal_code = serializers.CharField(
        source="partner.base_postal_code", read_only=True, allow_blank=True
    )
    base_latitude = serializers.DecimalField(
        source="partner.base_latitude",
        max_digits=9,
        decimal_places=6,
        allow_null=True,
        read_only=True,
    )
    base_longitude = serializers.DecimalField(
        source="partner.base_longitude",
        max_digits=9,
        decimal_places=6,
        allow_null=True,
        read_only=True,
    )
    travel_radius_km = serializers.IntegerField(
        source="partner.travel_radius_km", allow_null=True, read_only=True
    )
    instant_only = serializers.BooleanField(source="partner.instant_only", read_only=True)
    scheduled_paused = serializers.BooleanField(source="partner.scheduled_paused", read_only=True)
    working_hours_required = serializers.SerializerMethodField()
    scheduled_consent_at = serializers.SerializerMethodField()

    def get_working_hours_required(self, app: PartnerApplication) -> bool:
        from apps.partners.services.schedule import requires_hours  # noqa: PLC0415

        return requires_hours(app)

    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_scheduled_consent_at(self, app: PartnerApplication) -> datetime | None:
        """When the partner agreed to the current scheduled-assignment terms, or null."""
        from apps.partners.services.schedule import scheduled_consent  # noqa: PLC0415

        receipt = scheduled_consent(app.partner)
        return None if receipt is None else receipt.accepted_at

    skill_codes = serializers.SerializerMethodField()
    service_variant_ids = serializers.SerializerMethodField()
    service_area_ids = serializers.SerializerMethodField()
    requested_postal_codes = serializers.SerializerMethodField()
    area_requests = serializers.SerializerMethodField()
    area_details = serializers.SerializerMethodField()
    services_not_offered = serializers.SerializerMethodField()
    work_requests = serializers.SerializerMethodField()
    consents = PartnerConsentSerializer(source="partner.consents", many=True, read_only=True)
    documents = PartnerDocumentSerializer(many=True, read_only=True)
    transitions = PartnerApplicationTransitionSerializer(many=True, read_only=True)
    can_edit = serializers.BooleanField(source="is_editable", read_only=True)
    required_document_kinds = serializers.SerializerMethodField()
    offered_document_kinds = serializers.SerializerMethodField()
    employer = serializers.SerializerMethodField()
    consents_complete = serializers.SerializerMethodField()
    business_details_complete = serializers.SerializerMethodField()

    class Meta:
        model = PartnerApplication
        fields = (
            "id",
            "partner_id",
            "status",
            "track",
            "version",
            "display_name",
            "biography",
            "experience_years",
            "experience_band",
            "base_postal_code",
            "base_latitude",
            "base_longitude",
            "travel_radius_km",
            "instant_only",
            "scheduled_paused",
            "working_hours_required",
            "scheduled_consent_at",
            "skill_codes",
            "service_variant_ids",
            "service_area_ids",
            "requested_postal_codes",
            "area_requests",
            "area_details",
            "services_not_offered",
            "work_requests",
            "change_request_message",
            "submitted_at",
            "review_assigned_to_id",
            "review_assigned_at",
            "reviewed_at",
            "consents",
            "documents",
            "transitions",
            "can_edit",
            "required_document_kinds",
            "offered_document_kinds",
            "employer",
            "consents_complete",
            "business_details_complete",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(
        serializers.ListField(child=serializers.ChoiceField(choices=PartnerDocument.Kind.choices))
    )
    def get_required_document_kinds(application: PartnerApplication) -> list[str]:
        """The document kinds submission and approval require — the server's list, not a copy."""
        return list(required_document_kinds(application))

    @staticmethod
    @extend_schema_field(
        serializers.ListField(child=serializers.ChoiceField(choices=PartnerDocument.Kind.choices))
    )
    def get_offered_document_kinds(application: PartnerApplication) -> list[str]:
        """The document slots to show: for an employer, exactly what its type must upload."""
        return list(offered_document_kinds(application))

    @extend_schema_field(EmployerDetailsSerializer(allow_null=True))
    def get_employer(self, application: PartnerApplication) -> dict[str, Any] | None:
        """Who is hiring and what is still missing. Null for every other track."""
        if application.track != PartnerApplication.Track.EMPLOYER:
            return None
        profile = getattr(application.partner, "employer_profile", None) or EmployerProfile(
            partner=application.partner
        )
        return dict(EmployerDetailsSerializer(profile, context=self.context).data)

    @staticmethod
    @extend_schema_field(serializers.BooleanField())
    def get_consents_complete(application: PartnerApplication) -> bool:
        """Every agreement currently required for submission is accepted, at its current version."""
        return partner_has_required_consents(application.partner)

    @staticmethod
    @extend_schema_field(serializers.BooleanField())
    def get_business_details_complete(application: PartnerApplication) -> bool:
        """An employer has given every detail its type needs (the server's own rule). Always
        true for other tracks, which are not asked."""
        if application.track != PartnerApplication.Track.EMPLOYER:
            return True
        return not employer_missing_fields(application.partner)

    @staticmethod
    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_requested_postal_codes(application: PartnerApplication) -> list[str]:
        return list(
            application.area_requests.filter(dismissed_at__isnull=True)
            .order_by("created_at", "id")
            .values_list("postal_code", flat=True)
        )

    @staticmethod
    @extend_schema_field(PartnerAreaRequestSerializer(many=True))
    def get_area_requests(application: PartnerApplication) -> list[dict[str, Any]]:
        from apps.partners.selectors import partner_area_request_rows  # noqa: PLC0415

        return partner_area_request_rows(application)

    @staticmethod
    @extend_schema_field(PartnerApplicationAreaDetailSerializer(many=True))
    def get_area_details(application: PartnerApplication) -> list[dict[str, Any]]:
        """Each chosen area with its zone, whether hours are set, and whether it offers any of the
        partner's services. For Operations; the applicant's view leaves it empty."""
        from apps.partners.models import PartnerAvailabilityRule  # noqa: PLC0415

        partner = application.partner
        variant_ids = {link.variant_id for link in partner.service_links.all() if link.is_active}
        hours_areas = set(
            PartnerAvailabilityRule.objects.filter(partner=partner, is_active=True).values_list(
                "service_area_id", flat=True
            )
        )
        details: list[dict[str, Any]] = []
        for link in partner.service_area_links.select_related("service_area").all():
            if not link.is_active:
                continue
            area = link.service_area
            offered = set(
                area.service_links.filter(is_active=True).values_list("variant_id", flat=True)
            )
            details.append(
                {
                    "service_area_id": area.id,
                    "name": area.name,
                    "zone": area.zone,
                    "hours_set": area.id in hours_areas,
                    # A partner with no services chosen yet is not flagged.
                    "offers_partner_trades": not variant_ids or bool(variant_ids & offered),
                    "added_by_partner_at": link.added_by_partner_at,
                }
            )
        return sorted(details, key=lambda item: item["name"])

    @staticmethod
    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_services_not_offered(application: PartnerApplication) -> list[str]:
        """Chosen services no chosen area offers. Empty when every one is offered somewhere, or
        when no area is chosen yet (the area-pending banner covers that)."""
        partner = application.partner
        area_ids = [
            link.service_area_id for link in partner.service_area_links.all() if link.is_active
        ]
        if not area_ids:
            return []
        from apps.locations.models import ServiceAreaService  # noqa: PLC0415

        offered = set(
            ServiceAreaService.objects.filter(
                service_area_id__in=area_ids, is_active=True
            ).values_list("variant_id", flat=True)
        )
        return sorted(
            {
                link.variant.name
                for link in partner.service_links.select_related("variant").all()
                if link.is_active and link.variant_id not in offered
            }
        )

    def to_representation(self, instance: PartnerApplication) -> dict[str, Any]:
        """The applicant's own view drops what belongs to Operations.

        A reviewer's words reach the applicant only when they were written for them — a request
        for changes. Decline, suspension and approval notes stay in the audit trail, as does a
        reviewer handing the application back to the queue and who that reviewer is.
        """
        data = super().to_representation(instance)
        if self.context.get("audience") != APPLICANT_AUDIENCE:
            return data
        data["review_assigned_to_id"] = None
        data["area_details"] = []
        data["services_not_offered"] = []
        data["transitions"] = [
            {
                **transition,
                "reason": transition["reason"]
                if transition["to_status"] == PartnerApplication.Status.CHANGES_REQUIRED
                else "",
            }
            for transition in data["transitions"]
            if transition["reason_code"] != "application_review_released"
        ]
        return data

    @staticmethod
    @extend_schema_field(PartnerWorkRequestSerializer(many=True))
    def get_work_requests(application: PartnerApplication) -> list[dict[str, object]]:
        return [
            work_request_payload(capability)
            for capability in work_requests_for(application.partner)
        ]

    def get_skill_codes(self, application: PartnerApplication) -> list[str]:
        return [link.skill.code for link in application.partner.skill_links.all() if link.is_active]

    def get_service_variant_ids(self, application: PartnerApplication) -> list[str]:
        return [
            str(link.variant_id)
            for link in application.partner.service_links.all()
            if link.is_active
        ]

    def get_service_area_ids(self, application: PartnerApplication) -> list[str]:
        return [
            str(link.service_area_id)
            for link in application.partner.service_area_links.all()
            if link.is_active
        ]


class EmployerHintSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField()
    level = serializers.ChoiceField(choices=("OK", "WARN"))
    message = serializers.CharField()


class EmployerCheckSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.ChoiceField(choices=EmployerReviewCheck.Code.choices)
    label = serializers.CharField()  # type: ignore[assignment]
    result = serializers.ChoiceField(choices=EmployerReviewCheck.Result.choices, allow_null=True)
    note = serializers.CharField(allow_blank=True)
    checked_by_name = serializers.CharField(allow_blank=True)
    checked_at = serializers.DateTimeField(allow_null=True)


class EmployerCheckInputSerializer(serializers.Serializer[dict[str, object]]):
    result = serializers.ChoiceField(choices=EmployerReviewCheck.Result.choices)
    note = serializers.CharField(required=False, allow_blank=True, max_length=480, default="")


class OperationsPartnerApplicationDetailSerializer(PartnerApplicationSerializer):
    """The application as Operations reads it: the applicant's view plus what only a reviewer sees.

    A separate class, not extra fields on `PartnerApplicationSerializer`, so the hints and checks
    cannot reach an applicant whichever serializer context a view forgets to pass.
    """

    employer_hints = serializers.SerializerMethodField()
    employer_checks = serializers.SerializerMethodField()

    class Meta(PartnerApplicationSerializer.Meta):
        fields = (  # type: ignore[assignment]
            *PartnerApplicationSerializer.Meta.fields,
            "employer_hints",
            "employer_checks",
        )
        read_only_fields = fields  # type: ignore[assignment]

    @extend_schema_field(EmployerHintSerializer(many=True))
    def get_employer_hints(self, application: PartnerApplication) -> list[dict[str, Any]]:
        if application.track != PartnerApplication.Track.EMPLOYER:
            return []
        return [dict(hint) for hint in employer_hints(application.partner)]

    @extend_schema_field(EmployerCheckSerializer(many=True))
    def get_employer_checks(self, application: PartnerApplication) -> list[dict[str, Any]]:
        if application.track != PartnerApplication.Track.EMPLOYER:
            return []
        return [dict(row) for row in employer_checks_for(application)]

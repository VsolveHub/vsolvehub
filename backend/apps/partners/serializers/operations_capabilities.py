"""Operations' capability-review surface: a queue row and one decision."""

from typing import Any

from rest_framework import serializers

from apps.catalog.models import ServiceVariant
from apps.partners.models import PartnerCapability
from apps.partners.services.operations_capabilities import DECISIONS


class OperationsCapabilityAreaSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField(read_only=True)
    name = serializers.CharField(read_only=True)


class OperationsCapabilityRequestSerializer(serializers.Serializer[dict[str, Any]]):
    """One capability request as a reviewer reads it: who, what trade, where, how big a crew."""

    id = serializers.UUIDField(read_only=True)
    partner_id = serializers.UUIDField(read_only=True)
    partner_name = serializers.CharField(read_only=True)
    variant_id = serializers.UUIDField(read_only=True)
    trade_name = serializers.CharField(read_only=True)
    #: The service, its group (the customer's photo tile) and its category, so a reviewer reads
    #: "Construction · Construction labour · Mason" rather than a bare variant name.
    service_name = serializers.CharField(read_only=True)
    group_name = serializers.CharField(read_only=True)
    category_name = serializers.CharField(read_only=True)
    archetype = serializers.ChoiceField(
        choices=ServiceVariant.BookingArchetype.choices, read_only=True
    )
    status = serializers.ChoiceField(choices=PartnerCapability.Status.choices, read_only=True)
    areas = OperationsCapabilityAreaSerializer(many=True, read_only=True)
    #: People currently active on the partner's roster, counted from the roster itself rather than
    #: taken from the partner's own claim.
    crew_size = serializers.IntegerField(read_only=True)
    #: What the partner said they can field. Null when they gave no number.
    max_crew_size = serializers.IntegerField(read_only=True, allow_null=True)
    #: The biggest job a project partner said they take, in paise. Null when they gave none.
    max_project_value_paise = serializers.IntegerField(read_only=True, allow_null=True)
    #: Whether the partner's application has been approved. A request from an applicant is
    #: decided with their application, on the application's review screen.
    application_status = serializers.CharField(read_only=True)
    #: The last note a reviewer left (changes asked for, rejection or suspension reason).
    review_notes = serializers.CharField(read_only=True, allow_blank=True)
    requested_at = serializers.DateTimeField(read_only=True)
    reviewed_at = serializers.DateTimeField(read_only=True, allow_null=True)


class OperationsCapabilityRequestListSerializer(serializers.Serializer[dict[str, Any]]):
    results = OperationsCapabilityRequestSerializer(many=True, read_only=True)


class OperationsCapabilityListQuerySerializer(serializers.Serializer[dict[str, Any]]):
    status = serializers.ChoiceField(
        choices=PartnerCapability.Status.choices, required=False, allow_blank=True
    )
    #: One or more archetypes (`?archetype=A3_TIME_BLOCK&archetype=A5_CUSTOM_PROJECT`).
    archetype = serializers.MultipleChoiceField(
        choices=ServiceVariant.BookingArchetype.choices, required=False
    )
    partner_id = serializers.UUIDField(required=False)


class OperationsCapabilityDecisionSerializer(serializers.Serializer[dict[str, Any]]):
    """`action` is one of five; `note` is required to ask for changes, reject or suspend."""

    action = serializers.ChoiceField(choices=[(name, name) for name in DECISIONS])
    note = serializers.CharField(required=False, allow_blank=True, default="", max_length=2000)

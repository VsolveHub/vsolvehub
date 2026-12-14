from __future__ import annotations

from rest_framework import serializers

from apps.legal.registry import AUDIENCES, GROUPS
from apps.legal.services import ACCEPTANCE_SOURCES


class LegalCompanySerializer(serializers.Serializer[dict[str, object]]):
    company_name = serializers.CharField()
    registered_office = serializers.CharField()
    support_email = serializers.EmailField()
    support_phone = serializers.CharField(help_text="As printed, e.g. `+91 879 056 4634`.")
    support_phone_e164 = serializers.CharField()
    support_hours = serializers.CharField()
    grievance_officer = serializers.CharField()


class LegalBlockSerializer(serializers.Serializer[dict[str, object]]):
    type = serializers.ChoiceField(choices=("heading", "paragraph", "list", "table"))
    text = serializers.CharField(allow_blank=True, help_text="Heading and paragraph text.")
    level = serializers.IntegerField(help_text="2 for a numbered clause, 3 below it; else 0.")
    anchor = serializers.CharField(allow_blank=True, help_text="Link target for a heading.")
    items = serializers.ListField(child=serializers.CharField(), help_text="List items.")
    rows = serializers.ListField(
        child=serializers.ListField(child=serializers.CharField(allow_blank=True)),
        help_text="Table rows; the first row is the header.",
    )


class LegalDocumentSummarySerializer(serializers.Serializer[dict[str, object]]):
    slug = serializers.SlugField()
    title = serializers.CharField()
    group = serializers.ChoiceField(choices=GROUPS)
    audience = serializers.ChoiceField(choices=AUDIENCES)
    version = serializers.CharField()


class LegalDocumentListSerializer(serializers.Serializer[dict[str, object]]):
    effective_date = serializers.DateField()
    version = serializers.CharField()
    company = LegalCompanySerializer()
    documents = LegalDocumentSummarySerializer(many=True)


class LegalDocumentSerializer(LegalDocumentSummarySerializer):
    effective_date = serializers.DateField()
    summary = serializers.ListField(
        child=serializers.CharField(), help_text="The 'In short' points; may be empty."
    )
    blocks = LegalBlockSerializer(many=True)
    company = LegalCompanySerializer()


class BookingTermsSerializer(serializers.Serializer[dict[str, object]]):
    documents = LegalDocumentSummarySerializer(many=True)


class LegalAcceptanceCreateSerializer(serializers.Serializer[dict[str, object]]):
    documents = serializers.ListField(
        child=serializers.SlugField(max_length=80), min_length=1, max_length=12
    )
    shown_at = serializers.ChoiceField(
        choices=ACCEPTANCE_SOURCES, help_text="Where the screen showed the documents."
    )


class LegalAcceptanceItemSerializer(serializers.Serializer[dict[str, object]]):
    slug = serializers.SlugField()
    version = serializers.CharField()
    accepted_at = serializers.DateTimeField()


class LegalAcceptanceSerializer(serializers.Serializer[dict[str, object]]):
    accepted = LegalAcceptanceItemSerializer(many=True)

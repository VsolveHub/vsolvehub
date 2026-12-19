"""Purchase history and buyer-authorized document downloads."""

from typing import Any
from uuid import UUID

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, extend_schema_field
from rest_framework import serializers
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.permissions import IsPartnerUser
from apps.stay.documents import stay_document_pdf
from apps.stay.models import StayContactPass, StayDocument


class StayDocumentSummarySerializer(serializers.ModelSerializer[StayDocument]):
    class Meta:
        model = StayDocument
        fields = ("id", "number", "kind", "total_paise", "issued_at")


class ContactPurchaseSerializer(serializers.ModelSerializer[StayContactPass]):
    package = serializers.CharField(source="plan.name", default="Contact package")
    contacts_left = serializers.SerializerMethodField()
    expires_at = serializers.DateTimeField(source="ends_at", allow_null=True)
    is_usable = serializers.SerializerMethodField()
    documents = serializers.SerializerMethodField()
    amount_paise = serializers.IntegerField(source="payment_attempt.amount_paise")
    paid_at = serializers.DateTimeField(source="payment_attempt.captured_at")

    class Meta:
        model = StayContactPass
        fields = (
            "id",
            "package",
            "contacts_left",
            "expires_at",
            "is_usable",
            "amount_paise",
            "paid_at",
            "documents",
        )

    def get_is_usable(self, obj: StayContactPass) -> bool:
        """Whether the credits can still be spent: an active pass that has not run out its time."""
        if obj.status != StayContactPass.Status.ACTIVE:
            return False
        return obj.ends_at is None or obj.ends_at > timezone.now()

    def get_contacts_left(self, obj: StayContactPass) -> int:
        """Credits the customer can still use. An expired or unpaid pass has none."""
        if not self.get_is_usable(obj):
            return 0
        return max(0, obj.credits_total - obj.credits_used)

    @extend_schema_field(StayDocumentSummarySerializer(many=True))
    def get_documents(self, obj: StayContactPass) -> list[dict[str, Any]]:
        return list(
            StayDocumentSummarySerializer(
                StayDocument.objects.filter(payment_attempt_id=obj.payment_attempt_id).order_by(
                    "issued_at"
                ),
                many=True,
            ).data
        )


class ContactPurchaseListView(APIView):
    permission_classes: tuple[type[BasePermission], ...] = (IsAuthenticated,)

    @extend_schema(responses=ContactPurchaseSerializer(many=True))
    def get(self, request: Request) -> Response:
        rows = (
            StayContactPass.objects.filter(
                customer_id=request.user.pk,
                payment_attempt__captured_at__isnull=False,
            )
            .select_related("plan", "payment_attempt")
            .order_by("-payment_attempt__captured_at", "id")
        )
        return Response(ContactPurchaseSerializer(rows, many=True).data)


class StayDocumentPdfView(APIView):
    permission_classes: tuple[type[BasePermission], ...] = (IsAuthenticated,)

    @extend_schema(responses={(200, "application/pdf"): OpenApiTypes.BINARY})
    def get(self, request: Request, document_id: UUID) -> HttpResponse:
        document = get_object_or_404(
            StayDocument.objects.select_related("payment_attempt"),
            pk=document_id,
            buyer=request.user,
        )
        response = HttpResponse(stay_document_pdf(document), content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{document.number}.pdf"'
        response["Cache-Control"] = "private, no-store"
        return response


class PartnerStayDocumentPdfView(StayDocumentPdfView):
    permission_classes: tuple[type[BasePermission], ...] = (IsAuthenticated, IsPartnerUser)

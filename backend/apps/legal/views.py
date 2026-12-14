"""Public reads of the legal documents, and the signed-in user's acceptance of them."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any, cast

from django.utils.cache import patch_cache_control
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.identity.models import User
from apps.legal import company
from apps.legal.booking_terms import booking_documents
from apps.legal.registry import Block, LegalDocument, get_published, published_documents
from apps.legal.serializers import (
    BookingTermsSerializer,
    LegalAcceptanceCreateSerializer,
    LegalAcceptanceSerializer,
    LegalDocumentListSerializer,
    LegalDocumentSerializer,
)
from apps.legal.services import UnknownLegalDocumentError, record_acceptance
from common.errors.serializers import ApiErrorSerializer

# The text changes only with a release, but Rides opening changes what is listed: five minutes.
PUBLIC_MAX_AGE_SECONDS = 300


def company_payload() -> dict[str, str]:
    return {
        "company_name": company.COMPANY_NAME,
        "registered_office": company.REGISTERED_OFFICE,
        "support_email": company.SUPPORT_EMAIL,
        "support_phone": company.SUPPORT_PHONE,
        "support_phone_e164": company.SUPPORT_PHONE_E164,
        "support_hours": company.SUPPORT_HOURS,
        "grievance_officer": company.GRIEVANCE_OFFICER,
    }


def summary_payload(document: LegalDocument) -> dict[str, str]:
    return {
        "slug": document.slug,
        "title": document.title,
        "group": document.group,
        "audience": document.audience,
        "version": document.version,
    }


def _public(response: Response) -> Response:
    patch_cache_control(response, public=True, max_age=PUBLIC_MAX_AGE_SECONDS)
    return response


class LegalDocumentListView(APIView):
    """Every document anyone can read today: the terms, each service's terms and the policies."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["Legal"],
        operation_id="legal_documents_list",
        responses={200: LegalDocumentListSerializer},
    )
    def get(self, _request: Request) -> Response:
        return _public(
            Response(
                {
                    "effective_date": company.EFFECTIVE_DATE,
                    "version": company.DOCUMENTS_VERSION,
                    "company": company_payload(),
                    "documents": [summary_payload(doc) for doc in published_documents()],
                }
            )
        )


class LegalDocumentDetailView(APIView):
    """One document in full, as blocks every client renders the same way."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["Legal"],
        operation_id="legal_document_retrieve",
        responses={200: LegalDocumentSerializer, 404: ApiErrorSerializer},
    )
    def get(self, _request: Request, slug: str) -> Response:
        document = get_published(slug)
        if document is None:
            raise NotFound("There is no published legal document with this name.")
        return _public(
            Response(
                {
                    **summary_payload(document),
                    "effective_date": company.EFFECTIVE_DATE,
                    "summary": list(document.summary),
                    "blocks": [_block_payload(block) for block in document.blocks],
                    "company": company_payload(),
                }
            )
        )


def _block_payload(block: Block) -> dict[str, object]:
    data = asdict(block)
    data["items"] = list(block.items)
    data["rows"] = [list(row) for row in block.rows]
    return data


class BookingTermsView(APIView):
    """The documents to name beside the pay or confirm button of a booking."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["Legal"],
        parameters=[
            OpenApiParameter(
                "category",
                str,
                many=True,
                description="Category slug of each service in the booking. Repeat for several.",
            ),
            OpenApiParameter(
                "subcategory",
                str,
                many=True,
                description="Subcategory slug of each service in the booking. Repeat for several.",
            ),
        ],
        responses={200: BookingTermsSerializer},
    )
    def get(self, request: Request) -> Response:
        documents = booking_documents(
            categories=request.query_params.getlist("category"),
            subcategories=request.query_params.getlist("subcategory"),
        )
        return _public(Response({"documents": [summary_payload(doc) for doc in documents]}))


class LegalAcceptanceView(APIView):
    """Record that the signed-in user accepted the documents the screen showed them."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        tags=["Legal"],
        request=LegalAcceptanceCreateSerializer,
        responses={201: LegalAcceptanceSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = LegalAcceptanceCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = cast("dict[str, Any]", serializer.validated_data)
        try:
            accepted = record_acceptance(
                user=cast("User", request.user), slugs=data["documents"], source=data["shown_at"]
            )
        except UnknownLegalDocumentError as exc:
            raise ValidationError(
                {"documents": [f"Not a published legal document: {', '.join(exc.slugs)}."]}
            ) from exc
        return Response(
            {
                "accepted": [
                    {
                        "slug": document.slug,
                        "version": document.version,
                        "accepted_at": receipt.accepted_at,
                    }
                    for document, receipt in accepted
                ]
            },
            status=status.HTTP_201_CREATED,
        )

"""Operations views for reviewing capability requests (crew leads first)."""

import uuid
from typing import cast

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.identity.models import User
from apps.partners.exceptions import PartnerDomainError
from apps.partners.models import PartnerCapability
from apps.partners.permissions import IsOperationsUser
from apps.partners.serializers.operations_capabilities import (
    OperationsCapabilityDecisionSerializer,
    OperationsCapabilityListQuerySerializer,
    OperationsCapabilityRequestListSerializer,
    OperationsCapabilityRequestSerializer,
)
from apps.partners.services.operations_capabilities import (
    CapabilityRequestRow,
    capability_requests,
    decide_capability,
)
from apps.partners.views.base import _raise_api_error
from common.errors.serializers import ApiErrorSerializer


def _application_status(capability: PartnerCapability) -> str:
    application = getattr(capability.partner, "application", None)
    return application.status if application is not None else ""


def _row_payload(row: CapabilityRequestRow) -> dict[str, object]:
    capability = row.capability
    return {
        "id": capability.id,
        "partner_id": capability.partner_id,
        "partner_name": capability.partner.display_name,
        "variant_id": capability.variant_id,
        "trade_name": capability.variant.name,
        "service_name": capability.variant.service.name,
        "group_name": capability.variant.service.subcategory.name,
        "category_name": capability.variant.service.subcategory.category.name,
        "archetype": capability.archetype,
        "status": capability.status,
        "areas": [{"id": area_id, "name": name} for area_id, name in row.areas],
        "crew_size": row.crew_size,
        "max_crew_size": capability.max_crew_size,
        "max_project_value_paise": capability.max_project_value_paise,
        "application_status": _application_status(capability),
        "review_notes": capability.review_notes,
        "requested_at": capability.created_at,
        "reviewed_at": capability.reviewed_at,
    }


class OperationsCapabilityRequestListView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_capability_request_list",
        parameters=[OperationsCapabilityListQuerySerializer],
        description=(
            "Capability requests (team work is `A3_TIME_BLOCK`, visit-then-quote work is "
            "`A5_CUSTOM_PROJECT`), oldest first, narrowed by `status`, one or more `archetype` "
            "values and `partner_id`. At most 200 rows: a longer list is a missing filter."
        ),
        responses={
            200: OperationsCapabilityRequestListSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
        },
    )
    def get(self, request: Request) -> Response:
        query = OperationsCapabilityListQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        rows = capability_requests(
            status=cast(str | None, query.validated_data.get("status")),
            archetypes=sorted(cast(set[str], query.validated_data.get("archetype") or set())),
            partner_id=cast(uuid.UUID | None, query.validated_data.get("partner_id")),
        )
        return Response({"results": [_row_payload(row) for row in rows]})


class OperationsCapabilityDecisionView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_capability_decide",
        request=OperationsCapabilityDecisionSerializer,
        description=(
            "Take one review decision on a capability request, through the same "
            "`transition_capability` command every status move uses, so it is audited in the "
            "capability's transition record.\n\n"
            "`approve` (from `UNDER_REVIEW`), `request_changes` (needs a `note`), `reject` (needs "
            "a `note`), `suspend` (from `APPROVED`, needs a `note`) and `reinstate` (from "
            "`SUSPENDED`). Idempotent by state: repeating a decision whose outcome is already the "
            "status answers `200` unchanged. Approving an A3 capability records the partner's "
            "acceptance of the live rate cards; suspending routes their committed work."
        ),
        responses={
            200: OperationsCapabilityRequestSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
            404: ApiErrorSerializer,
            409: OpenApiResponse(
                response=ApiErrorSerializer,
                description="`m2_capability_transition_not_allowed` when the move is not "
                "allowed from the current status or a required note is missing.",
            ),
        },
    )
    def post(self, request: Request, capability_id: uuid.UUID) -> Response:
        serializer = OperationsCapabilityDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            decide_capability(
                capability_id=capability_id,
                decision=str(serializer.validated_data["action"]),
                note=str(serializer.validated_data["note"]),
                actor=cast(User, request.user),
            )
        except PartnerDomainError as exc:
            _raise_api_error(exc)
        (row,) = capability_requests(capability_id=capability_id)
        return Response(_row_payload(row))

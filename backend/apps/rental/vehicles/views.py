from typing import Any, NoReturn
from uuid import UUID

from django.conf import settings
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.models import PartnerProfile
from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.rental.exceptions import RentalStateApiError
from apps.rental.services import RentalStateError
from apps.rental.vehicles import listings
from apps.rental.vehicles.access import require_self_drive_open, self_drive_open_to
from apps.rental.vehicles.models import RentalVehicle
from apps.rental.vehicles.papers import start_paper_upload, verify_paper_upload
from apps.rental.vehicles.rules import RuleValues, rules_overview, schedule_rules, withdraw_rules
from apps.rental.vehicles.serializers import (
    OpsSelfDriveRulesSerializer,
    OpsVehicleSerializer,
    PartnerVehicleSerializer,
    SelfDriveAccessSerializer,
    SelfDriveRulesScheduleSerializer,
    VehicleActionSerializer,
    VehicleDecisionSerializer,
    VehiclePaperExpirySerializer,
    VehiclePaperSubmitSerializer,
    VehiclePaperUploadGrantSerializer,
    VehiclePaperUploadSerializer,
    VehicleWriteSerializer,
)
from common.errors.serializers import ApiErrorSerializer
from common.pagination import CURSOR_PARAMETER, NewestFirstPagination, page_serializer, paginated


def refuse(exc: RentalStateError | PermissionError) -> NoReturn:
    if isinstance(exc, PermissionError):
        raise PermissionDenied(detail=str(exc)) from exc
    raise RentalStateApiError(reason=str(exc), code=exc.code) from exc


class SelfDriveAccessView(APIView):
    """Whether self-drive is open to the caller. Signed out: open only at launch."""

    permission_classes = (permissions.AllowAny,)

    @extend_schema(
        operation_id="rentals_vehicles_access_retrieve", responses=SelfDriveAccessSerializer
    )
    def get(self, request: Any) -> Response:
        return Response(SelfDriveAccessSerializer({"open": self_drive_open_to(request.user)}).data)


class OpsSelfDriveRulesView(APIView):
    """The self-drive rules, versioned: what is in force, what is scheduled, and history."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_rules_retrieve", responses=OpsSelfDriveRulesSerializer
    )
    def get(self, _request: Any) -> Response:
        return Response(OpsSelfDriveRulesSerializer(rules_overview()).data)

    @extend_schema(
        operation_id="ops_rentals_vehicles_rules_schedule",
        request=SelfDriveRulesScheduleSerializer,
        responses={201: OpsSelfDriveRulesSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any) -> Response:
        serializer = SelfDriveRulesScheduleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        reference = data.pop("approval_reference")
        effective_from = data.pop("effective_from", None)
        try:
            schedule_rules(
                values=RuleValues(**data),
                approval_reference=reference,
                effective_from=effective_from,
                actor=request.user,
            )
        except RentalStateError as exc:
            refuse(exc)
        return Response(
            OpsSelfDriveRulesSerializer(rules_overview()).data, status=status.HTTP_201_CREATED
        )


class OpsSelfDriveRulesVersionView(APIView):
    """Withdraw a version of the rules that has not started yet."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_rules_withdraw",
        responses={200: OpsSelfDriveRulesSerializer, 400: ApiErrorSerializer},
    )
    def delete(self, _request: Any, version_id: UUID) -> Response:
        try:
            withdraw_rules(version_id=version_id)
        except RentalStateError as exc:
            refuse(exc)
        return Response(OpsSelfDriveRulesSerializer(rules_overview()).data)


def partner_of(request: Any) -> PartnerProfile:
    return get_object_or_404(PartnerProfile, user=request.user)


def own_vehicle(partner: PartnerProfile, vehicle_id: UUID) -> RentalVehicle:
    """Read fresh, with everything the response shows."""
    return get_object_or_404(listings.vehicles_of(partner), pk=vehicle_id)


class PartnerVehicleCollectionView(APIView):
    """The partner's vehicles, newest first, and adding one as a draft."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_list",
        responses=PartnerVehicleSerializer(many=True),
    )
    def get(self, request: Any) -> Response:
        vehicles = listings.vehicles_of(partner_of(request))
        return Response(PartnerVehicleSerializer(vehicles, many=True).data)

    @extend_schema(
        operation_id="partner_rentals_vehicles_create",
        request=VehicleWriteSerializer,
        responses={201: PartnerVehicleSerializer, 400: ApiErrorSerializer, 403: ApiErrorSerializer},
    )
    def post(self, request: Any) -> Response:
        require_self_drive_open(request.user)
        partner = partner_of(request)
        body = VehicleWriteSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            vehicle = listings.create_vehicle(partner=partner, details=body.validated_data)
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(
            PartnerVehicleSerializer(own_vehicle(partner, vehicle.pk)).data,
            status=status.HTTP_201_CREATED,
        )


class PartnerVehicleDetailView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_retrieve", responses=PartnerVehicleSerializer
    )
    def get(self, request: Any, vehicle_id: UUID) -> Response:
        return Response(PartnerVehicleSerializer(own_vehicle(partner_of(request), vehicle_id)).data)

    @extend_schema(
        operation_id="partner_rentals_vehicles_update",
        request=VehicleWriteSerializer(partial=True),
        responses={200: PartnerVehicleSerializer, 400: ApiErrorSerializer},
    )
    def patch(self, request: Any, vehicle_id: UUID) -> Response:
        partner = partner_of(request)
        own_vehicle(partner, vehicle_id)
        body = VehicleWriteSerializer(data=request.data, partial=True)
        body.is_valid(raise_exception=True)
        try:
            listings.update_vehicle(
                partner=partner, vehicle_id=vehicle_id, changes=body.validated_data
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(PartnerVehicleSerializer(own_vehicle(partner, vehicle_id)).data)

    @extend_schema(
        operation_id="partner_rentals_vehicles_delete",
        responses={204: None, 400: ApiErrorSerializer},
    )
    def delete(self, request: Any, vehicle_id: UUID) -> Response:
        partner = partner_of(request)
        own_vehicle(partner, vehicle_id)
        try:
            listings.delete_vehicle(partner=partner, vehicle_id=vehicle_id)
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PartnerVehicleActionView(APIView):
    """Send a vehicle to Operations, or switch an approved one on or off sale."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_action",
        request=VehicleActionSerializer,
        responses={200: PartnerVehicleSerializer, 400: ApiErrorSerializer, 403: ApiErrorSerializer},
    )
    def post(self, request: Any, vehicle_id: UUID) -> Response:
        partner = partner_of(request)
        own_vehicle(partner, vehicle_id)
        body = VehicleActionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        action = body.validated_data["action"]
        if action != "pause":
            require_self_drive_open(request.user)
        try:
            if action == "submit":
                listings.submit_vehicle(partner=partner, vehicle_id=vehicle_id)
            else:
                listings.set_live(partner=partner, vehicle_id=vehicle_id, live=action == "go-live")
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(PartnerVehicleSerializer(own_vehicle(partner, vehicle_id)).data)


class PartnerVehiclePaperCollectionView(APIView):
    """Declare a paper's file and get a private address to PUT it to."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_paper_upload",
        request=VehiclePaperUploadSerializer,
        responses={201: VehiclePaperUploadGrantSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, vehicle_id: UUID) -> Response:
        vehicle = own_vehicle(partner_of(request), vehicle_id)
        body = VehiclePaperUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            grant = start_paper_upload(vehicle=vehicle, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return Response(
            VehiclePaperUploadGrantSerializer(
                {
                    "paper_id": grant.paper.pk,
                    "upload_url": grant.signed.upload_url,
                    "upload_token": grant.signed.upload_token,
                    "expires_at": grant.signed.expires_at,
                    "max_bytes": settings.MAX_VEHICLE_PAPER_SIZE_BYTES,
                }
            ).data,
            status=status.HTTP_201_CREATED,
        )


class PartnerVehiclePaperView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_paper_submit",
        description="The file has been sent. It is checked against what was declared.",
        request=VehiclePaperSubmitSerializer,
        responses={200: PartnerVehicleSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, vehicle_id: UUID, paper_id: UUID) -> Response:
        partner = partner_of(request)
        vehicle = own_vehicle(partner, vehicle_id)
        body = VehiclePaperSubmitSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            paper = verify_paper_upload(vehicle=vehicle, paper_id=paper_id)
            listings.paper_uploaded(
                vehicle_id=vehicle_id,
                paper=paper,
                expires_on=body.validated_data.get("expires_on"),
            )
        except RentalStateError as exc:
            refuse(exc)
        return Response(PartnerVehicleSerializer(own_vehicle(partner, vehicle_id)).data)

    @extend_schema(
        operation_id="partner_rentals_vehicles_paper_expiry",
        description="Add or correct the expiry date of a paper Operations has not approved yet.",
        request=VehiclePaperExpirySerializer,
        responses={200: PartnerVehicleSerializer, 400: ApiErrorSerializer},
    )
    def patch(self, request: Any, vehicle_id: UUID, paper_id: UUID) -> Response:
        partner = partner_of(request)
        own_vehicle(partner, vehicle_id)
        body = VehiclePaperExpirySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            listings.set_paper_expiry(
                vehicle_id=vehicle_id,
                paper_id=paper_id,
                expires_on=body.validated_data["expires_on"],
            )
        except RentalStateError as exc:
            refuse(exc)
        return Response(PartnerVehicleSerializer(own_vehicle(partner, vehicle_id)).data)


class LongestWaitingFirst(NewestFirstPagination):
    ordering = ("submitted_at", "pk")


class OpsVehicleQueueView(APIView):
    """Vehicles waiting for a check, longest waiting first."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_queue",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(OpsVehicleSerializer, "OpsVehiclePage"),
    )
    def get(self, request: Any) -> Response:
        rows = (
            listings.review_queue()
            .select_related("asset__partner__user")
            .prefetch_related("papers", "asset__media")
        )
        return paginated(request, self, rows, OpsVehicleSerializer, pagination=LongestWaitingFirst)


class OpsVehicleDecisionView(APIView):
    """Approve a vehicle and its papers, send it back, or ask for a new paper."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_decide",
        request=VehicleDecisionSerializer,
        responses={204: None, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, vehicle_id: UUID) -> Response:
        body = VehicleDecisionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        decision = {
            "vehicle_id": vehicle_id,
            "revision": data["revision"],
            "actor": request.user,
        }
        try:
            if data["action"] == "approve":
                listings.approve_vehicle(**decision)
            elif data["action"] == "reject":
                listings.reject_vehicle(**decision, reason=data["reason"], detail=data["message"])
            else:
                listings.ask_for_paper(
                    **decision, kinds=data["paper_kinds"], detail=data["message"]
                )
        except RentalStateError as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)

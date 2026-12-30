"""A customer's driving licence, and Operations looking at one a partner reported."""

from typing import Any
from uuid import UUID

from django.conf import settings
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.permissions import IsOperationsUser
from apps.rental.services import RentalStateError
from apps.rental.vehicles import licences
from apps.rental.vehicles.access import require_self_drive_open
from apps.rental.vehicles.browse import visible_vehicles
from apps.rental.vehicles.licence_serializers import (
    LicencePhotoUploadGrantSerializer,
    LicencePhotoUploadSerializer,
    LicenceQuerySerializer,
    LicenceStatusSerializer,
    LicenceSubmitSerializer,
    OpsLicenceSerializer,
)
from apps.rental.vehicles.views import refuse
from common.errors.serializers import ApiErrorSerializer
from common.throttling import ThrottledWriteMixin


class LicencePhotoCollectionView(ThrottledWriteMixin, APIView):
    """Declare the front or back photo and get a private address to PUT it to."""

    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "driving_licence"

    @extend_schema(
        operation_id="rentals_vehicles_licence_photo_upload",
        request=LicencePhotoUploadSerializer,
        responses={
            201: LicencePhotoUploadGrantSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
        },
    )
    def post(self, request: Any) -> Response:
        require_self_drive_open(request.user)
        body = LicencePhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            grant = licences.start_photo_upload(customer=request.user, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return Response(
            LicencePhotoUploadGrantSerializer(
                {
                    "photo_id": grant.photo.pk,
                    "upload_url": grant.signed.upload_url,
                    "expires_at": grant.signed.expires_at,
                    "max_bytes": settings.MAX_DRIVING_LICENCE_PHOTO_BYTES,
                }
            ).data,
            status=status.HTTP_201_CREATED,
        )


class LicenceView(ThrottledWriteMixin, APIView):
    """Where the customer's licence stands for a rental, and adding one."""

    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "driving_licence"

    @extend_schema(
        operation_id="rentals_vehicles_licence_retrieve",
        parameters=[LicenceQuerySerializer],
        responses={
            200: LicenceStatusSerializer,
            403: ApiErrorSerializer,
            404: ApiErrorSerializer,
        },
    )
    def get(self, request: Any) -> Response:
        query = LicenceQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        rental = dict(query.validated_data)
        vehicle_id = rental.pop("vehicle", None)
        if vehicle_id is None:
            rental = {}
        else:
            require_self_drive_open(request.user)
            rental["vehicle"] = get_object_or_404(visible_vehicles(), pk=vehicle_id)
        found = licences.licence_status(customer=request.user, **rental)
        return Response(LicenceStatusSerializer(found).data)

    @extend_schema(
        operation_id="rentals_vehicles_licence_submit",
        description="Both photos have been sent. They are checked against what was declared.",
        request=LicenceSubmitSerializer,
        responses={
            201: LicenceStatusSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
            404: ApiErrorSerializer,
        },
    )
    def post(self, request: Any) -> Response:
        require_self_drive_open(request.user)
        body = LicenceSubmitSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        details = dict(body.validated_data)
        vehicle = get_object_or_404(visible_vehicles(), pk=details.pop("vehicle_id"))
        try:
            licences.submit_licence(customer=request.user, vehicle=vehicle, **details)
        except RentalStateError as exc:
            refuse(exc)
        found = licences.licence_status(customer=request.user)
        return Response(LicenceStatusSerializer(found).data, status=status.HTTP_201_CREATED)


class OpsReportedLicenceView(APIView):
    """The licence a partner reported, while the handover is on hold."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_reported_licence_open",
        description="Only while a licence mismatch is waiting. Each call is recorded.",
        responses={200: OpsLicenceSerializer, 400: ApiErrorSerializer},
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        try:
            licence = licences.open_licence(booking_id=booking_id, actor=request.user)
        except RentalStateError as exc:
            refuse(exc)
        photos = licences.photo_urls(licence)
        response = Response(OpsLicenceSerializer(licence, context={"photos": photos}).data)
        # Identity data: nothing between here and the person's screen may keep a copy.
        response["Cache-Control"] = "no-store"
        return response

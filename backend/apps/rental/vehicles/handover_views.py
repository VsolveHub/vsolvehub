"""Handing a vehicle over, from both sides. `handover` decides what may happen when."""

from typing import Any
from uuid import UUID

from django.conf import settings
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.rental.models import RentalBooking
from apps.rental.services import RentalStateError
from apps.rental.vehicles import conditions, handover
from apps.rental.vehicles.booking_views import _own
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.handover_serializers import (
    CarriedPaperSerializer,
    ConditionAnswerSerializer,
    ConditionPhotoUploadGrantSerializer,
    ConditionPhotoUploadSerializer,
    ConditionRecordRequestSerializer,
    CustomerHandoverSerializer,
    HandoverCodeSerializer,
    HandoverLicenceSerializer,
    LicenceCheckSerializer,
    PartnerConditionPhotoUploadSerializer,
    PartnerHandoverSerializer,
    handover_data,
)
from apps.rental.vehicles.models import ConditionPhoto
from apps.rental.vehicles.views import partner_of, refuse
from common.errors.serializers import ApiErrorSerializer
from common.throttling import ThrottledWriteMixin


def _partners(request: Any, booking_id: UUID) -> RentalBooking:
    booking: RentalBooking = get_object_or_404(
        vehicle_bookings(), pk=booking_id, asset__partner=partner_of(request)
    )
    return booking


def _private(data: Any, code: int = status.HTTP_200_OK) -> Response:
    """Codes and links to private files: nothing on the way may keep a copy."""
    response = Response(data, status=code)
    response["Cache-Control"] = "no-store"
    return response


def _grant(upload: conditions.ConditionUpload) -> Response:
    return _private(
        ConditionPhotoUploadGrantSerializer(
            {
                "photo_id": upload.photo.pk,
                "upload_url": upload.signed.upload_url,
                "expires_at": upload.signed.expires_at,
                "max_bytes": settings.MAX_VEHICLE_CONDITION_PHOTO_BYTES,
            }
        ).data,
        status.HTTP_201_CREATED,
    )


# Partner --------------------------------------------------------------------------------------


class _PartnerView(ThrottledWriteMixin, APIView):
    permission_classes = (IsPartnerUser,)
    throttle_scope = "vehicle_handover"

    def answer(self, request: Any, booking_id: UUID) -> Response:
        """The handover as it is now, read fresh."""
        return _private(handover_data(PartnerHandoverSerializer, _partners(request, booking_id)))


class PartnerHandoverView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_handover_retrieve",
        responses=PartnerHandoverSerializer,
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        return self.answer(request, booking_id)

    @extend_schema(
        operation_id="partner_rentals_vehicles_handover_complete",
        description="Start the rental with the customer's code. Refused until every step is done.",
        request=HandoverCodeSerializer,
        responses={200: PartnerHandoverSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = HandoverCodeSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            handover.hand_over(
                booking=booking,
                partner=booking.asset.partner,
                code=body.validated_data["code"],
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class PartnerHandoverLicenceView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_handover_licence_open",
        description="Only from the payment until the handover. Each call is recorded.",
        responses={200: HandoverLicenceSerializer, 400: ApiErrorSerializer},
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        try:
            licence = handover.open_licence_for_partner(
                booking=booking, partner=booking.asset.partner, actor=request.user
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return _private(HandoverLicenceSerializer(licence).data)

    @extend_schema(
        operation_id="partner_rentals_vehicles_handover_licence_check",
        request=LicenceCheckSerializer,
        responses={200: PartnerHandoverSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = LicenceCheckSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            handover.check_licence(
                booking=booking,
                partner=booking.asset.partner,
                matches=body.validated_data["matches"],
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class PartnerConditionPhotoView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_handover_photo_upload",
        request=PartnerConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = PartnerConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            handover.require_can_photograph(booking=booking, partner=booking.asset.partner)
            upload = conditions.start_upload(
                rental=booking.vehicle_rental,
                taken_by=ConditionPhoto.TakenBy.PARTNER,
                **body.validated_data,
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return _grant(upload)


class PartnerConditionView(_PartnerView):
    """Send the vehicle's condition to the customer, or update it after a difference."""

    @extend_schema(
        operation_id="partner_rentals_vehicles_handover_condition_record",
        request=ConditionRecordRequestSerializer,
        responses={201: PartnerHandoverSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = ConditionRecordRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            handover.record_condition(
                booking=booking, partner=booking.asset.partner, **body.validated_data
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        response = self.answer(request, booking_id)
        response.status_code = status.HTTP_201_CREATED
        return response


# Customer -------------------------------------------------------------------------------------


class MyHandoverView(ThrottledWriteMixin, APIView):
    """The record to check, and the collection code once it is confirmed."""

    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "vehicle_handover"

    @extend_schema(
        operation_id="me_rentals_vehicles_handover_retrieve", responses=CustomerHandoverSerializer
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        return _private(handover_data(CustomerHandoverSerializer, _own(request, booking_id)))

    @extend_schema(
        operation_id="me_rentals_vehicles_handover_answer",
        description="Confirm the record, which makes the collection code, or report a difference.",
        request=ConditionAnswerSerializer,
        responses={200: CustomerHandoverSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = ConditionAnswerSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            handover.answer_condition(booking=booking, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return _private(handover_data(CustomerHandoverSerializer, _own(request, booking_id)))


class MyConditionPhotoView(ThrottledWriteMixin, APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "vehicle_handover"

    @extend_schema(
        operation_id="me_rentals_vehicles_handover_photo_upload",
        request=ConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = ConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            handover.require_can_add_photo(booking)
            upload = conditions.start_upload(
                rental=booking.vehicle_rental,
                taken_by=ConditionPhoto.TakenBy.CUSTOMER,
                angle=ConditionPhoto.Angle.OTHER,
                **body.validated_data,
            )
        except RentalStateError as exc:
            refuse(exc)
        return _grant(upload)


class MyVehiclePapersView(APIView):
    """The registration and insurance, only while the vehicle is with the customer."""

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_rentals_vehicles_papers",
        responses={200: CarriedPaperSerializer(many=True), 400: ApiErrorSerializer},
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        try:
            papers = handover.papers_for_customer(_own(request, booking_id))
        except RentalStateError as exc:
            refuse(exc)
        return _private(CarriedPaperSerializer(papers, many=True).data)


# Operations -----------------------------------------------------------------------------------


class OpsClearLicenceMismatchView(APIView):
    """The mismatch is settled. The partner checks the licence again and goes on."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_licence_mismatch_clear",
        request=None,
        responses={204: None, 400: ApiErrorSerializer, 404: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        get_object_or_404(vehicle_bookings(), pk=booking_id)
        try:
            handover.clear_mismatch(booking_id=booking_id, actor=request.user)
        except RentalStateError as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)

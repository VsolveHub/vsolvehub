"""Booking a vehicle, and following the booking from both sides."""

from typing import Any
from uuid import UUID

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce.serializers import funding_from_validated
from apps.partners.permissions import IsPartnerUser
from apps.rental.models import RentalAsset, RentalBooking
from apps.rental.services import RentalStateError, cancel_booking
from apps.rental.vehicles import bookings
from apps.rental.vehicles.access import require_self_drive_open
from apps.rental.vehicles.booking_serializers import (
    CustomerVehicleRentalSerializer,
    CustomerVehicleTabSerializer,
    PartnerVehicleRentalSerializer,
    PartnerVehicleTabSerializer,
    VehicleBookSerializer,
    VehicleCancelSerializer,
    VehicleDeliveryAnswerSerializer,
)
from apps.rental.vehicles.views import partner_of, refuse
from common.errors.serializers import ApiErrorSerializer
from common.pagination import CURSOR_PARAMETER, page_serializer, paginated


def _own(request: Any, booking_id: UUID) -> RentalBooking:
    booking: RentalBooking = get_object_or_404(
        bookings.vehicle_bookings(), pk=booking_id, customer=request.user
    )
    return booking


class VehicleBookView(APIView):
    """Book for collection and pay (`deposit` included), or ask for a delivery price.

    Sending the same times again returns the same booking, never a second one.
    """

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="rentals_vehicles_book",
        request=VehicleBookSerializer,
        responses={
            201: CustomerVehicleRentalSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
            404: ApiErrorSerializer,
        },
    )
    def post(self, request: Any, vehicle_id: UUID) -> Response:
        require_self_drive_open(request.user)
        body = VehicleBookSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        try:
            booking = bookings.book_vehicle(
                customer=request.user,
                vehicle_id=vehicle_id,
                starts_at=data["starts_at"],
                days=data["days"],
                mode=data["mode"],
                terms_accepted=data["terms_accepted"],
                delivery_address=data.get("delivery_address"),
                delivery_note=data["delivery_note"],
                funding=funding_from_validated(data),
            )
        except RentalAsset.DoesNotExist as exc:
            raise NotFound(detail="This vehicle is no longer listed.") from exc
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(
            CustomerVehicleRentalSerializer(_own(request, booking.pk)).data,
            status=status.HTTP_201_CREATED,
        )


class MyVehicleRentalCollectionView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_rentals_vehicles_list",
        parameters=[CustomerVehicleTabSerializer, CURSOR_PARAMETER],
        responses=page_serializer(CustomerVehicleRentalSerializer, "CustomerVehicleRentalPage"),
    )
    def get(self, request: Any) -> Response:
        query = CustomerVehicleTabSerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        rows = bookings.vehicle_bookings().filter(
            bookings.CUSTOMER_TABS[query.validated_data["tab"]], customer=request.user
        )
        return paginated(request, self, rows, CustomerVehicleRentalSerializer)


class MyVehicleRentalView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_rentals_vehicles_retrieve", responses=CustomerVehicleRentalSerializer
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        return Response(CustomerVehicleRentalSerializer(_own(request, booking_id)).data)


class MyVehicleDeliveryView(APIView):
    """Answer the partner's delivery price, or collect the vehicle yourself instead."""

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_rentals_vehicles_delivery_answer",
        request=VehicleDeliveryAnswerSerializer,
        responses={200: CustomerVehicleRentalSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = VehicleDeliveryAnswerSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        try:
            bookings.answer_delivery(
                booking=booking,
                customer=request.user,
                action=data["action"],
                note=data["note"],
                terms_accepted=data["terms_accepted"],
                funding=funding_from_validated(data),
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(CustomerVehicleRentalSerializer(_own(request, booking_id)).data)


class MyVehicleCancelView(APIView):
    """Cancel before the handover. Whatever was paid goes back in full, once."""

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_rentals_vehicles_cancel",
        request=VehicleCancelSerializer,
        responses={200: CustomerVehicleRentalSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = VehicleCancelSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            cancel_booking(
                booking=booking, customer=request.user, reason=body.validated_data["reason"]
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(CustomerVehicleRentalSerializer(_own(request, booking_id)).data)


class PartnerVehicleRentalCollectionView(APIView):
    """The bookings of the partner's vehicles.

    A delivery price, a decline, sending the vehicle out and cancelling use the addresses every
    rental has, under `/partner/rentals/bookings/{booking_id}`.
    """

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_bookings_list",
        parameters=[PartnerVehicleTabSerializer, CURSOR_PARAMETER],
        responses=page_serializer(PartnerVehicleRentalSerializer, "PartnerVehicleRentalPage"),
    )
    def get(self, request: Any) -> Response:
        query = PartnerVehicleTabSerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        rows = bookings.vehicle_bookings().filter(
            bookings.PARTNER_TABS[query.validated_data["tab"]],
            asset__partner=partner_of(request),
        )
        return paginated(request, self, rows, PartnerVehicleRentalSerializer)


class PartnerVehicleRentalView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_bookings_retrieve",
        responses=PartnerVehicleRentalSerializer,
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        rows = bookings.vehicle_bookings().filter(
            bookings.seen_by_partner(), asset__partner=partner_of(request)
        )
        return Response(PartnerVehicleRentalSerializer(get_object_or_404(rows, pk=booking_id)).data)

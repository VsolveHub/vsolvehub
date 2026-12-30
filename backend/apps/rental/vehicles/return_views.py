"""Taking a vehicle back, from all three sides. `returns` decides what may happen when."""

from typing import Any
from uuid import UUID

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce.serializers import PaymentAttemptSerializer
from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.rental.models import RentalBooking
from apps.rental.services import RentalStateError
from apps.rental.vehicles import conditions, handover, returns
from apps.rental.vehicles.booking_views import _own
from apps.rental.vehicles.bookings import reference_of, vehicle_bookings
from apps.rental.vehicles.handover_serializers import (
    ConditionPhotoUploadGrantSerializer,
    ConditionPhotoUploadSerializer,
    PartnerConditionPhotoUploadSerializer,
)
from apps.rental.vehicles.handover_views import _grant, _partners, _private
from apps.rental.vehicles.models import ConditionPhoto, RentalCharge
from apps.rental.vehicles.return_serializers import (
    ChargeDecisionSerializer,
    ChargeReplySerializer,
    OpsVehicleChargeSerializer,
    ReturnChargesRequestSerializer,
    ReturnInspectionRequestSerializer,
    VehicleReturnSerializer,
    ops_charge_row,
    return_data,
)
from apps.rental.vehicles.views import refuse
from common.errors.serializers import ApiErrorSerializer
from common.throttling import ThrottledWriteMixin

_ANSWERS = {200: VehicleReturnSerializer, 400: ApiErrorSerializer}


def _evidence_upload(booking: RentalBooking, taken_by: str, data: dict[str, Any]) -> Response:
    upload = conditions.start_upload(
        rental=booking.vehicle_rental,
        taken_by=taken_by,
        angle=ConditionPhoto.Angle.OTHER,
        **data,
    )
    return _grant(upload)


# Partner --------------------------------------------------------------------------------------


class _PartnerView(ThrottledWriteMixin, APIView):
    permission_classes = (IsPartnerUser,)
    throttle_scope = "vehicle_handover"

    def answer(self, request: Any, booking_id: UUID) -> Response:
        """The return as it is now, read fresh."""
        booking = _partners(request, booking_id)
        try:
            returns.require_open(booking)
        except RentalStateError as exc:
            refuse(exc)
        return _private(return_data(booking))


class PartnerReturnView(_PartnerView):
    @extend_schema(operation_id="partner_rentals_vehicles_return_retrieve", responses=_ANSWERS)
    def get(self, request: Any, booking_id: UUID) -> Response:
        return self.answer(request, booking_id)


class PartnerReturnPhotoView(_PartnerView):
    """One photo of each side, for the inspection."""

    @extend_schema(
        operation_id="partner_rentals_vehicles_return_photo_upload",
        request=PartnerConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = PartnerConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = dict(body.validated_data)
        try:
            returns.require_can_inspect(booking=booking, partner=booking.asset.partner)
            angle = data.pop("angle")
            if angle not in handover.angles_for(booking.asset.vehicle):
                raise RentalStateError("That photo is not needed.", code="condition_photo_invalid")
            upload = conditions.start_upload(
                rental=booking.vehicle_rental,
                taken_by=ConditionPhoto.TakenBy.PARTNER,
                angle=angle,
                **data,
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return _grant(upload)


class PartnerReturnEvidenceView(_PartnerView):
    """A photo, or a repair bill's photo, to go with a charge."""

    @extend_schema(
        operation_id="partner_rentals_vehicles_return_evidence_upload",
        request=ConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = ConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            returns.require_can_add_evidence(booking=booking, partner=booking.asset.partner)
            return _evidence_upload(booking, ConditionPhoto.TakenBy.PARTNER, body.validated_data)
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)


class PartnerReturnInspectionView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_return_inspect",
        description="The vehicle is back. Ends the rental; the deposit stays held.",
        request=ReturnInspectionRequestSerializer,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = ReturnInspectionRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            returns.inspect(booking=booking, partner=booking.asset.partner, **body.validated_data)
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class PartnerReturnChargesView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_return_charges_send",
        description="Send the charges to the customer, or with none, refund the whole deposit.",
        request=ReturnChargesRequestSerializer,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = ReturnChargesRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            returns.send_charges(
                booking=booking,
                partner=booking.asset.partner,
                claims=body.validated_data["claims"],
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class PartnerNotReturnedView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_return_not_returned",
        description="The customer says it is back and it is not. Stops the inspection time.",
        request=None,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        try:
            returns.not_returned(booking=booking, partner=booking.asset.partner)
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


# Customer -------------------------------------------------------------------------------------


class _CustomerView(ThrottledWriteMixin, APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "vehicle_handover"

    def answer(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        try:
            returns.require_open(booking)
        except RentalStateError as exc:
            refuse(exc)
        return _private(return_data(booking))


class MyReturnView(_CustomerView):
    @extend_schema(operation_id="me_rentals_vehicles_return_retrieve", responses=_ANSWERS)
    def get(self, request: Any, booking_id: UUID) -> Response:
        return self.answer(request, booking_id)

    @extend_schema(
        operation_id="me_rentals_vehicles_return_report",
        description="I have brought it back.",
        request=None,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        _own(request, booking_id)
        try:
            returns.report_return(booking_id=booking_id)
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class MyReturnPhotoView(_CustomerView):
    """A photo to go with a dispute."""

    @extend_schema(
        operation_id="me_rentals_vehicles_return_photo_upload",
        request=ConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = ConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            returns.require_can_dispute(booking)
            return _evidence_upload(booking, ConditionPhoto.TakenBy.CUSTOMER, body.validated_data)
        except RentalStateError as exc:
            refuse(exc)


class MyChargeReplyView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_return_charge_reply",
        description="Accept a charge, or dispute it.",
        request=ChargeReplySerializer,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID, charge_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = ChargeReplySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            returns.answer_charge(booking=booking, charge_id=charge_id, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class MyBalancePaymentView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_return_balance_pay",
        description="Start, or continue, the payment of what is above the deposit.",
        request=None,
        responses={200: PaymentAttemptSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        _own(request, booking_id)
        try:
            attempt = returns.pay_balance(booking_id=booking_id)
        except RentalStateError as exc:
            refuse(exc)
        return _private(PaymentAttemptSerializer(attempt).data)


# Operations -----------------------------------------------------------------------------------


def _ops_row(booking: RentalBooking, charge: RentalCharge) -> dict[str, Any]:
    return ops_charge_row(booking, charge.pk, reference_of(booking.pk))


class OpsVehicleChargeQueueView(APIView):
    """Disputed and unanswered charges, oldest first."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_charges_list",
        responses=OpsVehicleChargeSerializer(many=True),
    )
    def get(self, _request: Any) -> Response:
        charges = list(
            RentalCharge.objects.filter(status=RentalCharge.Status.DISPUTED).order_by("created_at")[
                :100
            ]
        )
        bookings = {
            booking.pk: booking
            for booking in vehicle_bookings().filter(pk__in=[c.rental_id for c in charges])
        }
        return _private([_ops_row(bookings[charge.rental_id], charge) for charge in charges])


class OpsVehicleChargeDecisionView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_charge_decide",
        description="Approve anything from nothing up to what was asked.",
        request=ChargeDecisionSerializer,
        responses={204: None, 400: ApiErrorSerializer, 404: ApiErrorSerializer},
    )
    def post(self, request: Any, charge_id: UUID) -> Response:
        get_object_or_404(RentalCharge, pk=charge_id)
        body = ChargeDecisionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            returns.decide_charge(charge_id=charge_id, actor=request.user, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)

"""After a rental: fines, ratings, the receipt and the partner's dashboard."""

from typing import Any
from uuid import UUID

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce.serializers import PaymentAttemptSerializer
from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.rental.models import RentalBooking
from apps.rental.services import RentalStateError
from apps.rental.vehicles import after, dashboard, receipts
from apps.rental.vehicles.after_serializers import (
    CustomerRatingRequestSerializer,
    FineDisputeSerializer,
    FineRequestSerializer,
    MyAfterSerializer,
    OpsReviewSerializer,
    OpsVehicleFineSerializer,
    PartnerAfterSerializer,
    PartnerReviewsSerializer,
    PublicReviewSerializer,
    RentalReviewRequestSerializer,
    ReviewReplySerializer,
    ReviewVisibilitySerializer,
    ScoreSerializer,
    VehicleDashboardSerializer,
    my_after_data,
    ops_fine_row,
    partner_after_data,
)
from apps.rental.vehicles.booking_views import _own
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.handover_serializers import (
    ConditionPhotoUploadGrantSerializer,
    ConditionPhotoUploadSerializer,
)
from apps.rental.vehicles.handover_views import _partners, _private
from apps.rental.vehicles.models import ConditionPhoto, RentalFine, RentalReview
from apps.rental.vehicles.receipt_serializers import RentalReceiptSerializer
from apps.rental.vehicles.return_serializers import ChargeDecisionSerializer
from apps.rental.vehicles.return_views import _evidence_upload
from apps.rental.vehicles.views import partner_of, refuse
from common.errors.serializers import ApiErrorSerializer
from common.throttling import ThrottledWriteMixin

_REFUSED = {400: ApiErrorSerializer}


class _CustomerView(ThrottledWriteMixin, APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "vehicle_handover"

    def answer(self, request: Any, booking_id: UUID) -> Response:
        return _private(my_after_data(_own(request, booking_id)))


class _PartnerView(ThrottledWriteMixin, APIView):
    permission_classes = (IsPartnerUser,)
    throttle_scope = "vehicle_handover"

    def answer(self, request: Any, booking_id: UUID) -> Response:
        return _private(partner_after_data(_partners(request, booking_id)))


# Customer -------------------------------------------------------------------------------------


class MyAfterView(_CustomerView):
    @extend_schema(operation_id="me_rentals_vehicles_after_retrieve", responses=MyAfterSerializer)
    def get(self, request: Any, booking_id: UUID) -> Response:
        return self.answer(request, booking_id)


class MyFinePhotoView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_fine_photo_upload",
        request=ConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, **_REFUSED},
    )
    def post(self, request: Any, booking_id: UUID, fine_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = ConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.require_can_dispute_fine(booking=booking, fine_id=fine_id)
            return _evidence_upload(booking, ConditionPhoto.TakenBy.CUSTOMER, body.validated_data)
        except RentalStateError as exc:
            refuse(exc)


class MyFineDisputeView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_fine_dispute",
        request=FineDisputeSerializer,
        responses={200: MyAfterSerializer, **_REFUSED},
    )
    def post(self, request: Any, booking_id: UUID, fine_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = FineDisputeSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.dispute_fine(booking=booking, fine_id=fine_id, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class MyFinePaymentView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_fine_pay",
        request=None,
        responses={200: PaymentAttemptSerializer, **_REFUSED},
    )
    def post(self, request: Any, booking_id: UUID, fine_id: UUID) -> Response:
        _own(request, booking_id)
        try:
            attempt = after.pay_fine(booking_id=booking_id, fine_id=fine_id)
        except RentalStateError as exc:
            refuse(exc)
        return _private(PaymentAttemptSerializer(attempt).data)


class MyRentalReviewView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_review",
        request=RentalReviewRequestSerializer,
        responses={200: MyAfterSerializer, **_REFUSED},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = RentalReviewRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.add_review(
                booking=booking, side=RentalReview.Side.CUSTOMER, **body.validated_data
            )
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class MyReceiptView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_receipt_retrieve",
        responses={200: RentalReceiptSerializer, **_REFUSED},
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        try:
            data = receipts.receipt_data(booking)
        except RentalStateError as exc:
            refuse(exc)
        return _private(RentalReceiptSerializer(data).data)


class MyReceiptPdfView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_receipt_pdf",
        responses={(200, "application/pdf"): OpenApiTypes.BINARY, **_REFUSED},
    )
    def get(self, request: Any, booking_id: UUID) -> HttpResponse:
        booking = _own(request, booking_id)
        try:
            content = receipts.receipt_pdf(booking)
        except RentalStateError as exc:
            refuse(exc)
        response = HttpResponse(content, content_type="application/pdf")
        response["Content-Disposition"] = 'attachment; filename="rental-receipt.pdf"'
        response["Cache-Control"] = "no-store"
        return response


# Partner --------------------------------------------------------------------------------------


class PartnerAfterView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_after_retrieve", responses=PartnerAfterSerializer
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        return self.answer(request, booking_id)


class PartnerFinePhotoView(_PartnerView):
    """A photo of the notice."""

    @extend_schema(
        operation_id="partner_rentals_vehicles_fine_photo_upload",
        request=ConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, **_REFUSED},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = ConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.require_can_add_fine(booking=booking, partner=booking.asset.partner)
            return _evidence_upload(booking, ConditionPhoto.TakenBy.PARTNER, body.validated_data)
        except RentalStateError as exc:
            refuse(exc)


class PartnerFineView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_fine_add",
        request=FineRequestSerializer,
        responses={200: PartnerAfterSerializer, **_REFUSED},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = FineRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.add_fine(booking=booking, partner=booking.asset.partner, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class PartnerCustomerRatingView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_customer_rating",
        request=CustomerRatingRequestSerializer,
        responses={200: PartnerAfterSerializer, **_REFUSED},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = CustomerRatingRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.add_review(
                booking=booking,
                side=RentalReview.Side.PARTNER,
                customer_score=body.validated_data["score"],
            )
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


def _partner_reviews(partner: Any, vehicle_id: Any = None) -> dict[str, Any]:
    everything = after.shown_reviews().filter(vehicle__asset__partner=partner)
    chosen = everything.filter(vehicle_id=vehicle_id) if vehicle_id else everything
    return {
        "vehicle": ScoreSerializer(after.score_of(chosen, "vehicle_score")).data,
        "partner": ScoreSerializer(after.score_of(everything, "partner_score")).data,
        "reviews": PublicReviewSerializer(
            chosen.select_related("rental__booking__customer")[:50], many=True
        ).data,
    }


class PartnerReviewsView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_reviews",
        parameters=[OpenApiParameter("vehicle_id", OpenApiTypes.UUID)],
        responses=PartnerReviewsSerializer,
    )
    def get(self, request: Any) -> Response:
        chosen = request.query_params.get("vehicle_id") or None
        if chosen:
            try:
                chosen = UUID(chosen)
            except ValueError:
                chosen = None
        return Response(_partner_reviews(partner_of(request), chosen))


class PartnerReviewReplyView(ThrottledWriteMixin, APIView):
    permission_classes = (IsPartnerUser,)
    throttle_scope = "vehicle_handover"

    @extend_schema(
        operation_id="partner_rentals_vehicles_review_reply",
        request=ReviewReplySerializer,
        responses={204: None, **_REFUSED},
    )
    def post(self, request: Any, review_id: UUID) -> Response:
        body = ReviewReplySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.reply_to_review(
                review_id=review_id,
                partner=partner_of(request),
                reply=body.validated_data["reply"],
            )
        except RentalStateError as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PartnerDashboardView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_dashboard", responses=VehicleDashboardSerializer
    )
    def get(self, request: Any) -> Response:
        data = dashboard.dashboard_of(partner_of(request))
        return Response(VehicleDashboardSerializer(data).data)


# Operations -----------------------------------------------------------------------------------


class OpsVehicleFineQueueView(APIView):
    """Disputed fines and tolls, oldest first."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_fines_list",
        responses=OpsVehicleFineSerializer(many=True),
    )
    def get(self, _request: Any) -> Response:
        fines = list(
            RentalFine.objects.filter(status=RentalFine.Status.DISPUTED)
            .prefetch_related("photos")
            .order_by("created_at")[:100]
        )
        bookings: dict[Any, RentalBooking] = {
            booking.pk: booking
            for booking in vehicle_bookings().filter(pk__in=[fine.rental_id for fine in fines])
        }
        return _private([ops_fine_row(bookings[fine.rental_id], fine) for fine in fines])


class OpsVehicleFineDecisionView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_fine_decide",
        description="Approve anything from nothing up to what was asked.",
        request=ChargeDecisionSerializer,
        responses={204: None, 404: ApiErrorSerializer, **_REFUSED},
    )
    def post(self, request: Any, fine_id: UUID) -> Response:
        get_object_or_404(RentalFine, pk=fine_id)
        body = ChargeDecisionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.decide_fine(fine_id=fine_id, actor=request.user, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class OpsReviewListView(APIView):
    """The newest reviews, hidden ones included."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_reviews_list",
        responses=OpsReviewSerializer(many=True),
    )
    def get(self, _request: Any) -> Response:
        reviews = RentalReview.objects.filter(by=RentalReview.Side.CUSTOMER).select_related(
            "rental__booking__customer", "vehicle__asset__partner"
        )[:100]
        return Response(OpsReviewSerializer(reviews, many=True).data)


class OpsReviewVisibilityView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_review_visibility",
        request=ReviewVisibilitySerializer,
        responses={204: None, 404: ApiErrorSerializer, **_REFUSED},
    )
    def post(self, request: Any, review_id: UUID) -> Response:
        get_object_or_404(RentalReview, pk=review_id)
        body = ReviewVisibilitySerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            after.set_review_hidden(review_id=review_id, actor=request.user, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)

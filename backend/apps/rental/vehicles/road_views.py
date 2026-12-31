"""On the road, from all three sides. `road` decides what may happen when."""

from typing import Any
from uuid import UUID

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce.serializers import PaymentAttemptSerializer
from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.rental.services import RentalStateError
from apps.rental.vehicles import road
from apps.rental.vehicles.booking_views import _own
from apps.rental.vehicles.bookings import reference_of, vehicle_bookings
from apps.rental.vehicles.handover_serializers import (
    ConditionPhotoUploadGrantSerializer,
    ConditionPhotoUploadSerializer,
)
from apps.rental.vehicles.handover_views import _partners, _private
from apps.rental.vehicles.models import ConditionPhoto, RentalIncident
from apps.rental.vehicles.return_views import _evidence_upload
from apps.rental.vehicles.road_serializers import (
    CaseNoteSerializer,
    CaseResolveSerializer,
    ExtensionAnswerSerializer,
    ExtensionQuoteSerializer,
    ExtensionRequestSerializer,
    IncidentReportSerializer,
    OpsRoadCaseSerializer,
    VehicleRoadSerializer,
    ops_case_row,
    road_data,
)
from apps.rental.vehicles.views import partner_of, refuse
from common.errors.serializers import ApiErrorSerializer
from common.throttling import ThrottledWriteMixin

_ANSWERS = {200: VehicleRoadSerializer, 400: ApiErrorSerializer}
_DONE = {204: None, 400: ApiErrorSerializer, 404: ApiErrorSerializer}
#: How many resolved cases Operations still sees.
_RECENT_RESOLVED = 20


class _CustomerView(ThrottledWriteMixin, APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "vehicle_handover"

    def answer(self, request: Any, booking_id: UUID) -> Response:
        return _private(road_data(_own(request, booking_id)))


class MyRoadView(_CustomerView):
    @extend_schema(operation_id="me_rentals_vehicles_road_retrieve", responses=_ANSWERS)
    def get(self, request: Any, booking_id: UUID) -> Response:
        return self.answer(request, booking_id)


class MyExtensionView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_extension_quote",
        parameters=[OpenApiParameter("days", int, required=True)],
        responses={200: ExtensionQuoteSerializer, 400: ApiErrorSerializer},
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        query = ExtensionRequestSerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        try:
            quote = road.quote_extension(booking=booking, days=query.validated_data["days"])
        except RentalStateError as exc:
            refuse(exc)
        return _private(ExtensionQuoteSerializer(quote).data)

    @extend_schema(
        operation_id="me_rentals_vehicles_extension_request",
        request=ExtensionRequestSerializer,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = ExtensionRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            road.request_extension(booking=booking, days=body.validated_data["days"])
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class MyExtensionPaymentView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_extension_pay",
        description="Start, or continue, the payment for the agreed days.",
        request=None,
        responses={200: PaymentAttemptSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        _own(request, booking_id)
        try:
            attempt = road.pay_extension(booking_id=booking_id)
        except RentalStateError as exc:
            refuse(exc)
        return _private(PaymentAttemptSerializer(attempt).data)


class MyIncidentPhotoView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_incident_photo_upload",
        request=ConditionPhotoUploadSerializer,
        responses={201: ConditionPhotoUploadGrantSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = ConditionPhotoUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            road.require_can_report(booking)
            return _evidence_upload(booking, ConditionPhoto.TakenBy.CUSTOMER, body.validated_data)
        except RentalStateError as exc:
            refuse(exc)


class MyIncidentView(_CustomerView):
    @extend_schema(
        operation_id="me_rentals_vehicles_incident_report",
        request=IncidentReportSerializer,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _own(request, booking_id)
        body = IncidentReportSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            road.report_incident(booking=booking, **body.validated_data)
        except RentalStateError as exc:
            refuse(exc)
        return self.answer(request, booking_id)


# Partner --------------------------------------------------------------------------------------


class _PartnerView(ThrottledWriteMixin, APIView):
    permission_classes = (IsPartnerUser,)
    throttle_scope = "vehicle_handover"

    def answer(self, request: Any, booking_id: UUID) -> Response:
        return _private(road_data(_partners(request, booking_id)))


class PartnerRoadView(_PartnerView):
    @extend_schema(operation_id="partner_rentals_vehicles_road_retrieve", responses=_ANSWERS)
    def get(self, request: Any, booking_id: UUID) -> Response:
        return self.answer(request, booking_id)


class PartnerExtensionAnswerView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_extension_answer",
        request=ExtensionAnswerSerializer,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID, extension_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        body = ExtensionAnswerSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            road.answer_extension(
                booking=booking,
                partner=partner_of(request),
                extension_id=extension_id,
                approve=body.validated_data["approve"],
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class PartnerOverdueView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_not_returned_report",
        description="Tell Operations that a late vehicle has not come back.",
        request=None,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        try:
            road.report_not_returned(booking=booking, partner=partner_of(request))
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


class PartnerHelpingView(_PartnerView):
    @extend_schema(
        operation_id="partner_rentals_vehicles_incident_helping",
        description="I am arranging help.",
        request=None,
        responses=_ANSWERS,
    )
    def post(self, request: Any, booking_id: UUID, incident_id: UUID) -> Response:
        booking = _partners(request, booking_id)
        try:
            road.partner_helping(
                booking=booking, partner=partner_of(request), incident_id=incident_id
            )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return self.answer(request, booking_id)


# Operations -----------------------------------------------------------------------------------


class OpsRoadCaseQueueView(APIView):
    """Open cases, the most urgent first, then the last resolved ones."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_rentals_vehicles_cases_list",
        responses=OpsRoadCaseSerializer(many=True),
    )
    def get(self, _request: Any) -> Response:
        cases = RentalIncident.objects.select_related("owner").prefetch_related("photos", "entries")
        waiting = sorted(
            cases.exclude(status=RentalIncident.Status.RESOLVED).order_by("created_at")[:100],
            key=lambda case: road.URGENCY.index(case.kind),
        )
        done = cases.filter(status=RentalIncident.Status.RESOLVED).order_by("-resolved_at")
        rows = [*waiting, *done[:_RECENT_RESOLVED]]
        bookings = {
            booking.pk: booking
            for booking in vehicle_bookings().filter(pk__in=[case.rental_id for case in rows])
        }
        return _private(
            [
                ops_case_row(bookings[case.rental_id], case, reference_of(case.rental_id))
                for case in rows
            ]
        )


class _OpsCaseView(APIView):
    permission_classes = (IsOperationsUser,)

    def done(self, action: Any) -> Response:
        try:
            action()
        except RentalStateError as exc:
            refuse(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class OpsRoadCaseTakeView(_OpsCaseView):
    @extend_schema(operation_id="ops_rentals_vehicles_case_take", request=None, responses=_DONE)
    def post(self, request: Any, incident_id: UUID) -> Response:
        return self.done(lambda: road.take_case(incident_id=incident_id, actor=request.user))


class OpsRoadCaseNoteView(_OpsCaseView):
    @extend_schema(
        operation_id="ops_rentals_vehicles_case_note",
        request=CaseNoteSerializer,
        responses=_DONE,
    )
    def post(self, request: Any, incident_id: UUID) -> Response:
        body = CaseNoteSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return self.done(
            lambda: road.add_note(
                incident_id=incident_id, text=body.validated_data["text"], actor=request.user
            )
        )


class OpsRoadCaseResolveView(_OpsCaseView):
    @extend_schema(
        operation_id="ops_rentals_vehicles_case_resolve",
        request=CaseResolveSerializer,
        responses=_DONE,
    )
    def post(self, request: Any, incident_id: UUID) -> Response:
        body = CaseResolveSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return self.done(
            lambda: road.resolve_case(
                incident_id=incident_id, actor=request.user, **body.validated_data
            )
        )

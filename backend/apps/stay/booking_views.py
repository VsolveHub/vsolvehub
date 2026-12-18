"""HTTP for offline stay bookings and review moderation (proposal 0034). Thin: rules live in
``apps.stay.bookings``, ``apps.stay.inventory`` and ``apps.stay.reviews``."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from django.db.models import Q, QuerySet
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.models import PartnerProfile
from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.stay import bookings, reviews
from apps.stay.exceptions import StayStateApiError, StayStateError
from apps.stay.models import Property, StayInventoryHold, StayReview
from apps.stay.serializers import (
    BookingActionSerializer,
    ManualBookingCreateSerializer,
    OpsBookingActionSerializer,
    OpsReviewActionSerializer,
    OpsStayReviewSerializer,
    StayBookingSerializer,
    StayReviewSerializer,
)
from common.pagination import (
    CURSOR_PARAMETER,
    NewestFirstPagination,
    OperationsNewestFirstPagination,
    page_serializer,
    paginated,
)

TAB_PARAMETER = OpenApiParameter(
    "tab",
    OpenApiTypes.STR,
    OpenApiParameter.QUERY,
    description="current (booked: upcoming and ongoing), past (completed, cancelled, no-show) "
    "or all. Default current.",
)
PROPERTY_PARAMETER = OpenApiParameter("property_id", OpenApiTypes.UUID, OpenApiParameter.QUERY)


def _raise(exc: Exception) -> None:
    if isinstance(exc, PermissionError):
        raise StayStateApiError(reason=str(exc), code="permission_denied") from exc
    raise StayStateApiError(
        reason=str(exc), code=str(getattr(exc, "code", "stay_state_invalid"))
    ) from exc


def _holds() -> QuerySet[StayInventoryHold]:
    return StayInventoryHold.objects.select_related(
        "property__host", "unit", "room__unit", "enquiry__customer", "visit__customer", "manual"
    )


def _by_tab(rows: QuerySet[StayInventoryHold], request: Any) -> QuerySet[StayInventoryHold]:
    tab = request.query_params.get("tab", "current")
    if tab == "current":
        rows = rows.filter(status=StayInventoryHold.Status.ACTIVE)
    elif tab == "past":
        rows = rows.filter(status=StayInventoryHold.Status.RELEASED)
    property_id = request.query_params.get("property_id")
    if property_id:
        rows = rows.filter(property_id=property_id)
    return rows


class _BookingPagination(NewestFirstPagination):
    ordering = ("-check_in", "-created_at", "-id")


class _OpsBookingPagination(OperationsNewestFirstPagination):
    ordering = ("-check_in", "-created_at", "-id")


class PartnerStayBookingCollectionView(APIView):
    """GET: the host's bookings (enquiry, visit and manual). POST: add a manual booking."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_stays_bookings_list",
        parameters=[TAB_PARAMETER, PROPERTY_PARAMETER, CURSOR_PARAMETER],
        responses=page_serializer(StayBookingSerializer, "PartnerStayBookingPage"),
    )
    def get(self, request: Any) -> Response:
        partner = get_object_or_404(PartnerProfile, user=request.user)
        rows = _by_tab(_holds().filter(property__host=partner), request)
        return paginated(request, self, rows, StayBookingSerializer, pagination=_BookingPagination)

    @extend_schema(
        operation_id="partner_stays_bookings_create",
        request=ManualBookingCreateSerializer,
        responses={201: StayBookingSerializer},
    )
    def post(self, request: Any) -> Response:
        ser = ManualBookingCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        partner = get_object_or_404(PartnerProfile, user=request.user)
        prop = get_object_or_404(Property, id=data["property_id"], host=partner)
        try:
            hold = bookings.create_manual_booking(
                prop=prop,
                host=partner,
                guest_name=data["guest_name"],
                guest_phone=data["guest_phone"],
                room_id=data["room_id"],
                bed=data.get("bed"),
                check_in=data["check_in"],
                check_out=data.get("check_out"),
                note=data.get("note", ""),
            )
        except (StayStateError, PermissionError) as exc:
            _raise(exc)
        _sync(hold)
        return Response(StayBookingSerializer(_holds().get(id=hold.id)).data, status=201)


def _sync(hold: StayInventoryHold) -> None:
    from apps.stay.services import sync_unit_rooms  # noqa: PLC0415

    sync_unit_rooms(hold.unit)


def _act(hold: StayInventoryHold, action: str, data: dict[str, Any]) -> StayInventoryHold:
    if action in ("extend", "set_move_out"):
        return bookings.extend(hold=hold, check_out=data.get("check_out"))
    if action == "complete":
        return bookings.complete(hold=hold)
    if action == "cancel":
        return bookings.cancel(hold=hold)
    if action == "no_show":
        return bookings.no_show(hold=hold)
    raise StayStateError("Unknown action.")


class PartnerStayBookingActionView(APIView):
    """``extend`` / ``set_move_out`` (with ``check_out``), ``complete``, ``cancel``, ``no-show``."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_stays_booking_action",
        request=BookingActionSerializer,
        responses=StayBookingSerializer,
    )
    def post(self, request: Any, booking_id: UUID, action: str) -> Response:
        ser = BookingActionSerializer(data=request.data or {})
        ser.is_valid(raise_exception=True)
        partner = get_object_or_404(PartnerProfile, user=request.user)
        hold = get_object_or_404(_holds(), id=booking_id, property__host=partner)
        try:
            _act(hold, action.replace("-", "_"), ser.validated_data)
        except (StayStateError, PermissionError) as exc:
            _raise(exc)
        _sync(hold)
        return Response(StayBookingSerializer(_holds().get(id=hold.id)).data)


class OpsStayBookingCollectionView(APIView):
    """Every offline booking, for resolving issues."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stays_bookings_list",
        parameters=[
            TAB_PARAMETER,
            PROPERTY_PARAMETER,
            OpenApiParameter(
                "q",
                OpenApiTypes.STR,
                OpenApiParameter.QUERY,
                description="Guest name or phone, property title, or room number.",
            ),
            CURSOR_PARAMETER,
        ],
        responses=page_serializer(StayBookingSerializer, "OpsStayBookingPage"),
    )
    def get(self, request: Any) -> Response:
        rows = _by_tab(_holds(), request)
        q = (request.query_params.get("q") or "").strip()
        if q:
            rows = rows.filter(
                Q(guest_name__icontains=q)
                | Q(property__title__icontains=q)
                | Q(room__number__iexact=q)
                | Q(manual__guest_phone__icontains=q)
                | Q(enquiry__customer__phone_number__icontains=q)
                | Q(visit__customer__phone_number__icontains=q)
            )
        return paginated(
            request, self, rows, StayBookingSerializer, pagination=_OpsBookingPagination
        )


class OpsStayBookingActionView(APIView):
    """Same actions as the host, with a required ``reason``. Audited; host and guest are told."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stays_booking_action",
        request=OpsBookingActionSerializer,
        responses=StayBookingSerializer,
    )
    def post(self, request: Any, booking_id: UUID, action: str) -> Response:
        ser = OpsBookingActionSerializer(data=request.data or {})
        ser.is_valid(raise_exception=True)
        hold = get_object_or_404(_holds(), id=booking_id)
        try:
            bookings.ops_action(
                hold=hold,
                action=action.replace("-", "_"),
                actor=request.user,
                reason=ser.validated_data["reason"],
                check_out=ser.validated_data.get("check_out"),
            )
        except (StayStateError, PermissionError) as exc:
            _raise(exc)
        _sync(hold)
        return Response(StayBookingSerializer(_holds().get(id=hold.id)).data)


class StayReviewListView(APIView):
    """A property's published reviews, newest first, 10 a page."""

    permission_classes = (permissions.AllowAny,)

    class _Pagination(NewestFirstPagination):
        page_size = 10

    @extend_schema(
        operation_id="stays_reviews_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(StayReviewSerializer, "StayReviewPage"),
    )
    def get(self, request: Any, property_id: UUID) -> Response:
        prop = get_object_or_404(Property, id=property_id)
        rows = reviews.published(StayReview.objects.filter(property=prop)).select_related(
            "customer"
        )
        return paginated(request, self, rows, StayReviewSerializer, pagination=self._Pagination)


class OpsStayReviewCollectionView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stays_reviews_list",
        parameters=[
            OpenApiParameter(
                "status",
                OpenApiTypes.STR,
                OpenApiParameter.QUERY,
                description="PUBLISHED or HIDDEN",
            ),
            PROPERTY_PARAMETER,
            CURSOR_PARAMETER,
        ],
        responses=page_serializer(OpsStayReviewSerializer, "OpsStayReviewPage"),
    )
    def get(self, request: Any) -> Response:
        rows = StayReview.objects.select_related("customer", "property")
        status = request.query_params.get("status")
        if status in StayReview.Status.values:
            rows = rows.filter(status=status)
        property_id = request.query_params.get("property_id")
        if property_id:
            rows = rows.filter(property_id=property_id)
        return paginated(
            request, self, rows, OpsStayReviewSerializer, pagination=OperationsNewestFirstPagination
        )


class OpsStayReviewActionView(APIView):
    """``hide`` (reason required) or ``restore`` a review."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stays_review_action",
        request=OpsReviewActionSerializer,
        responses=OpsStayReviewSerializer,
    )
    def post(self, request: Any, review_id: UUID, action: str) -> Response:
        ser = OpsReviewActionSerializer(data=request.data or {})
        ser.is_valid(raise_exception=True)
        review = get_object_or_404(
            StayReview.objects.select_related("customer", "property"), id=review_id
        )
        if action not in ("hide", "restore"):
            _raise(StayStateError("Unknown action."))
        try:
            review = reviews.set_hidden(
                review=review,
                hidden=action == "hide",
                actor=request.user,
                reason=ser.validated_data["reason"],
            )
        except StayStateError as exc:
            _raise(exc)
        return Response(OpsStayReviewSerializer(review).data)

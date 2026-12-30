"""HTTP contracts for the unified stays platform."""

from typing import Any
from uuid import UUID

from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.permissions import IsPartnerUser
from apps.stay import platform
from apps.stay.models import Property, StayReservation, StaySpace
from apps.stay.serializers import (
    CustomerStayReservationSerializer,
    PartnerPropertySerializer,
    PropertySummarySerializer,
    StayReservationSerializer,
)
from apps.stay.services import StayStateError, partner_owns_stay_photo, public_properties
from apps.stay.views import _error, _partner


class StayPlatformPolicySerializer(serializers.Serializer[dict[str, Any]]):
    enabled = serializers.BooleanField(default=True)
    approval = serializers.ChoiceField(choices=["INSTANT", "OWNER"])
    deposit_paise = serializers.IntegerField(min_value=0, max_value=100000000, default=0)
    advance_percent = serializers.IntegerField(min_value=1, max_value=100, default=100)
    minimum_length = serializers.IntegerField(min_value=1, max_value=90, default=1)


class StayInventoryCreateSerializer(serializers.Serializer[dict[str, Any]]):
    floor = serializers.CharField(max_length=60)
    number = serializers.CharField(max_length=40)
    room_type = serializers.CharField(max_length=120)
    kind = serializers.ChoiceField(choices=["ROOM", "UNIT", "BED"])
    beds = serializers.IntegerField(min_value=1, max_value=50, default=1)
    capacity = serializers.IntegerField(min_value=1, max_value=50, default=1)
    furnishing = serializers.ChoiceField(choices=["Furnished", "Semi-furnished", "Unfurnished"])
    rates = serializers.DictField(
        child=serializers.IntegerField(min_value=1, max_value=100000000), allow_empty=False
    )
    # Optional only for another room of an existing type; `add_inventory` enforces that.
    image_urls = serializers.ListField(child=serializers.URLField(), max_length=8, default=list)

    def validate_rates(self, value: dict[str, int]) -> dict[str, int]:
        if any(key not in platform.PERIODS for key in value):
            raise serializers.ValidationError(
                "Use hourly, daily, nightly, weekly or monthly rates."
            )
        return value


class StaySpaceSerializer(serializers.ModelSerializer[StaySpace]):
    room_number = serializers.CharField(source="room.number", read_only=True)
    floor = serializers.CharField(source="room.floor", read_only=True)
    room_type = serializers.CharField(source="room.unit.name", read_only=True)

    class Meta:
        model = StaySpace
        fields = (
            "id",
            "room",
            "room_number",
            "room_type",
            "floor",
            "label",
            "kind",
            "rates",
            "capacity",
            "is_active",
        )


class StayBookingQuoteRequestSerializer(serializers.Serializer[dict[str, Any]]):
    property_id = serializers.UUIDField()
    space_id = serializers.UUIDField()
    starts_at = serializers.DateTimeField()
    period = serializers.ChoiceField(choices=platform.PERIODS)
    length = serializers.IntegerField(min_value=1, max_value=90)
    guest_count = serializers.IntegerField(min_value=1, max_value=50, default=1)


class StaySpaceRatesSerializer(serializers.Serializer[dict[str, Any]]):
    rates = serializers.DictField(
        child=serializers.IntegerField(min_value=1, max_value=100000000), allow_empty=False
    )

    def validate_rates(self, value: dict[str, int]) -> dict[str, int]:
        if any(key not in platform.PERIODS for key in value):
            raise serializers.ValidationError("Choose a supported pricing period.")
        return value


class PartnerStaySpaceView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(request=StaySpaceRatesSerializer, responses=StaySpaceSerializer)
    def put(self, request: Any, space_id: UUID) -> Response:
        host = _partner(request.user)
        space = get_object_or_404(
            StaySpace.objects.select_related("room"), id=space_id, room__property__host=host
        )
        serializer = StaySpaceRatesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            space = platform.update_space(
                space=space, host=host, rates=serializer.validated_data["rates"]
            )
        except (StayStateError, PermissionError) as exc:
            return _error(exc)
        return Response(StaySpaceSerializer(space).data)


class StayBookingQuoteSerializer(serializers.Serializer[dict[str, Any]]):
    payment_mode = serializers.ChoiceField(choices=["SANDBOX", "CLOSED"])
    starts_at = serializers.DateTimeField()
    ends_at = serializers.DateTimeField()
    period = serializers.CharField()
    length = serializers.IntegerField()
    rent_paise = serializers.IntegerField()
    deposit_paise = serializers.IntegerField()
    due_now_paise = serializers.IntegerField()
    balance_paise = serializers.IntegerField()
    approval = serializers.CharField()
    payment_enabled = serializers.BooleanField()


class StayBookingCreateSerializer(StayBookingQuoteRequestSerializer):
    guest_name = serializers.CharField(max_length=120)
    guest_phone = serializers.RegexField(r"^\+?[0-9][0-9 ()-]{6,30}$", max_length=32)
    request_key = serializers.UUIDField()


class StaySearchSerializer(serializers.Serializer[dict[str, Any]]):
    starts_at = serializers.DateTimeField()
    period = serializers.ChoiceField(choices=platform.PERIODS)
    length = serializers.IntegerField(min_value=1, max_value=90)
    guest_count = serializers.IntegerField(min_value=1, max_value=50, default=1)
    location = serializers.CharField(required=False, allow_blank=True, default="")
    service = serializers.CharField(required=False, allow_blank=True, default="")
    offset = serializers.IntegerField(min_value=0, default=0)
    limit = serializers.IntegerField(min_value=1, max_value=50, default=20)


class StaySearchView(APIView):
    permission_classes = (permissions.AllowAny,)

    @extend_schema(request=StaySearchSerializer, responses=PropertySummarySerializer(many=True))
    def post(self, request: Any) -> Response:
        serializer = StaySearchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data["starts_at"] < timezone.now():
            return Response({"detail": "Choose a future arrival time."}, status=400)
        rows = public_properties(location=data["location"], variant_code=data["service"])
        rows = platform.available_properties(rows, data)[
            data["offset"] : data["offset"] + data["limit"]
        ]
        result = list(PropertySummarySerializer(rows, many=True).data)
        for item in result:
            item["price_period"] = data["period"]
            rates = {
                str(space.room.unit_id): space.rates[data["period"]]
                for space in StaySpace.objects.filter(
                    room__property_id=item["id"], rates__has_key=data["period"]
                ).select_related("room")
            }
            item["units"] = [
                {**unit, "nightly_rate_paise": rates[str(unit["id"])]}
                for unit in item["units"]
                if str(unit["id"]) in rates
            ]
        return Response(result)


class PartnerStayPlatformPolicyView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(request=StayPlatformPolicySerializer, responses=PartnerPropertySerializer)
    def put(self, request: Any, property_id: UUID) -> Response:
        host = _partner(request.user)
        prop = get_object_or_404(Property, id=property_id, host=host)
        serializer = StayPlatformPolicySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            prop = platform.configure(prop=prop, host=host, data=serializer.validated_data)
        except (StayStateError, PermissionError) as exc:
            return _error(exc)
        return Response(PartnerPropertySerializer(prop).data)


class PartnerStayInventoryView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(request=StayInventoryCreateSerializer, responses=PartnerPropertySerializer)
    def post(self, request: Any, property_id: UUID) -> Response:
        host = _partner(request.user)
        prop = get_object_or_404(Property, id=property_id, host=host)
        serializer = StayInventoryCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not all(
            partner_owns_stay_photo(partner=host, url=url)
            for url in serializer.validated_data["image_urls"]
        ):
            return Response({"detail": "Upload room photos using your account."}, status=400)
        try:
            prop = platform.add_inventory(prop=prop, host=host, data=serializer.validated_data)
        except (StayStateError, PermissionError) as exc:
            return _error(exc)
        return Response(PartnerPropertySerializer(prop).data, status=201)


class StaySpacesView(APIView):
    permission_classes = (permissions.AllowAny,)

    @extend_schema(responses=StaySpaceSerializer(many=True))
    def get(self, request: Any, property_id: UUID) -> Response:
        prop = get_object_or_404(Property, id=property_id)
        if prop.public_state != "PUBLISHED" and (
            not request.user.is_authenticated or prop.host.user_id != request.user.id
        ):
            return Response(status=404)
        rows = StaySpace.objects.filter(room__property=prop).select_related("room__unit")
        return Response(StaySpaceSerializer(rows, many=True).data)


class StayBookingQuoteView(APIView):
    permission_classes = (permissions.AllowAny,)

    @extend_schema(request=StayBookingQuoteRequestSerializer, responses=StayBookingQuoteSerializer)
    def post(self, request: Any) -> Response:
        serializer = StayBookingQuoteRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        prop = get_object_or_404(Property, id=data["property_id"])
        space = get_object_or_404(
            StaySpace.objects.select_related("room__unit"), id=data["space_id"], room__property=prop
        )
        try:
            result = platform.quote(prop=prop, space=space, data=data)
        except (StayStateError, PermissionError) as exc:
            return _error(exc)
        return Response(StayBookingQuoteSerializer(result).data)


class StayBookingCreateView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(request=StayBookingCreateSerializer, responses=CustomerStayReservationSerializer)
    def post(self, request: Any) -> Response:
        serializer = StayBookingCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        prop = get_object_or_404(Property, id=data["property_id"])
        space = get_object_or_404(StaySpace, id=data["space_id"], room__property=prop)
        try:
            reservation = platform.reserve(customer=request.user, prop=prop, space=space, data=data)
        except (StayStateError, PermissionError) as exc:
            return _error(exc)
        return Response(CustomerStayReservationSerializer(reservation).data, status=201)


class PartnerStayApprovalView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(request=None, responses=StayReservationSerializer)
    def post(self, request: Any, reservation_id: UUID, decision: str) -> Response:
        host = _partner(request.user)
        reservation = get_object_or_404(StayReservation, id=reservation_id, property__host=host)
        if decision not in ("accept", "decline"):
            return Response(status=404)
        try:
            reservation = platform.approve(
                reservation=reservation, host=host, accept=decision == "accept"
            )
        except (StayStateError, PermissionError) as exc:
            return _error(exc)
        return Response(StayReservationSerializer(reservation).data)


class StayBookingDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_stay_booking_detail", responses=CustomerStayReservationSerializer
    )
    def get(self, request: Any, reservation_id: UUID) -> Response:
        reservation = get_object_or_404(
            StayReservation.objects.select_related("property", "unit", "customer", "space__room"),
            id=reservation_id,
            customer=request.user,
        )
        return Response(CustomerStayReservationSerializer(reservation).data)

"""Finding a vehicle (customers) and the calendar behind it (its partner)."""

from typing import Any
from uuid import UUID

from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.locations.nearby import NEARBY_PARAMETERS, point_from
from apps.partners.permissions import IsPartnerUser
from apps.rental.services import RentalStateError
from apps.rental.vehicles import after, availability, browse
from apps.rental.vehicles.access import require_self_drive_open
from apps.rental.vehicles.browse_serializers import (
    PublicVehicleSerializer,
    RentalTimesQuerySerializer,
    VehicleCalendarChangeSerializer,
    VehicleCalendarSerializer,
    VehicleSearchQuerySerializer,
    VehicleSearchResultSerializer,
)
from apps.rental.vehicles.models import VehicleBooking
from apps.rental.vehicles.rules import rules_in_force
from apps.rental.vehicles.views import own_vehicle, partner_of, refuse
from common.errors.serializers import ApiErrorSerializer
from common.pagination import BROWSE_PARAMETERS, browse_window


def _period(query: dict[str, Any]) -> availability.RentalPeriod:
    try:
        return availability.rental_period(query["starts_at"], query["days"])
    except RentalStateError as exc:
        refuse(exc)


class VehicleSearchView(APIView):
    """Vehicles on sale and free for the asked times. 403 while self-drive is closed."""

    permission_classes = (permissions.AllowAny,)

    @extend_schema(
        operation_id="rentals_vehicles_search",
        parameters=[VehicleSearchQuerySerializer, *NEARBY_PARAMETERS, *BROWSE_PARAMETERS],
        responses={
            200: VehicleSearchResultSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
        },
    )
    def get(self, request: Any) -> Response:
        require_self_drive_open(request.user)
        query = VehicleSearchQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        search = query.validated_data
        period = _period(search)
        vehicles = browse.search_vehicles(search=search, period=period, near=point_from(request))
        limit, offset = browse_window(request)
        shown = list(vehicles[offset : offset + limit])
        page = {"count": vehicles.count(), "results": shown}
        context = {
            "days": period.days,
            "fee_percent": browse.fee_percent(),
            "ratings": after.ratings_for([vehicle.pk for vehicle in shown]),
        }
        return Response(VehicleSearchResultSerializer(page, context=context).data)


class VehicleDetailView(APIView):
    """One vehicle on sale. 404 once it is taken off, even for somebody holding its link."""

    permission_classes = (permissions.AllowAny,)

    @extend_schema(
        operation_id="rentals_vehicles_retrieve",
        parameters=[RentalTimesQuerySerializer, *NEARBY_PARAMETERS],
        responses={
            200: PublicVehicleSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
            404: ApiErrorSerializer,
        },
    )
    def get(self, request: Any, vehicle_id: UUID) -> Response:
        require_self_drive_open(request.user)
        query = RentalTimesQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        period = _period(query.validated_data)
        near = point_from(request)
        on_sale = browse.visible_vehicles()
        vehicle = get_object_or_404(on_sale, pk=vehicle_id)
        if near is not None:
            placed = browse.near_point(on_sale.filter(pk=vehicle_id), near).first()
            # Too far away for a distance is still a vehicle that can be opened from a link.
            vehicle = placed or vehicle
        host = vehicle.asset.partner
        owner = host.user.full_name.split()
        context = {
            "days": period.days,
            "fee_percent": browse.fee_percent(),
            "available": availability.free_for(on_sale.filter(pk=vehicle_id), period).exists(),
            "host": {
                "name": host.display_name,
                "member_since": host.created_at,
                "vehicle_count": on_sale.filter(asset__partner=host).count(),
                "rentals_count": VehicleBooking.objects.filter(
                    booking__asset__partner=host, settled_at__isnull=False
                ).count(),
                "owner_name": owner[0] if owner else "",
            },
            "busy": availability.busy_times(vehicle_id, gap=availability.booking_gap()),
            "blocked_days": vehicle.blocks.filter(day__gte=timezone.localdate()).values_list(
                "day", flat=True
            ),
            "rules": rules_in_force(),
        }
        return Response(PublicVehicleSerializer(vehicle, context=context).data)


class PartnerVehicleCalendarView(APIView):
    """The days one vehicle is booked or blocked, and changing the blocked ones."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rentals_vehicles_calendar", responses=VehicleCalendarSerializer
    )
    def get(self, request: Any, vehicle_id: UUID) -> Response:
        vehicle = own_vehicle(partner_of(request), vehicle_id)
        return Response(VehicleCalendarSerializer(availability.vehicle_calendar(vehicle)).data)

    @extend_schema(
        operation_id="partner_rentals_vehicles_calendar_change",
        request=VehicleCalendarChangeSerializer,
        responses={200: VehicleCalendarSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Any, vehicle_id: UUID) -> Response:
        partner = partner_of(request)
        own_vehicle(partner, vehicle_id)
        body = VehicleCalendarChangeSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        try:
            if data["action"] == "block":
                vehicle = availability.block_days(
                    partner=partner, vehicle_id=vehicle_id, days=data["days"], reason=data["reason"]
                )
            else:
                vehicle = availability.free_days(
                    partner=partner, vehicle_id=vehicle_id, days=data["days"]
                )
        except (RentalStateError, PermissionError) as exc:
            refuse(exc)
        return Response(VehicleCalendarSerializer(availability.vehicle_calendar(vehicle)).data)

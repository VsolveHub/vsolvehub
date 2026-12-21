"""The Partner adding a PIN code themselves (contract 1.162.0). Rules: `services.area_pins`."""

from dataclasses import asdict
from typing import cast

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.identity.models import User
from apps.partners.exceptions import PartnerDomainError
from apps.partners.permissions import IsPartnerUser
from apps.partners.serializers import (
    PartnerAreaPinAddSerializer,
    PartnerAreaPinResultSerializer,
    PartnerAreaPinsSerializer,
)
from apps.partners.services.area_pins import (
    WeeklyHours,
    add_partner_area_pin,
    partner_area_pins,
    remove_partner_area_pin_request,
)
from common.errors.serializers import ApiErrorSerializer

from .base import _raise_api_error


class PartnerAreaPinsView(APIView):
    permission_classes = (IsAuthenticated, IsPartnerUser)
    #: Adding a PIN may ask the geocoder, so it is rate limited like the coverage preview.
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "partner_area_pins"

    @extend_schema(
        tags=["Partner"],
        responses={200: PartnerAreaPinsSerializer, 409: ApiErrorSerializer},
    )
    def get(self, request: Request) -> Response:
        try:
            pins = partner_area_pins(user=cast(User, request.user))
        except PartnerDomainError as exc:
            _raise_api_error(exc)
        return Response(PartnerAreaPinsSerializer(pins).data)

    @extend_schema(
        tags=["Partner"],
        operation_id="partner_area_pins_add",
        request=PartnerAreaPinAddSerializer,
        responses={
            200: PartnerAreaPinResultSerializer,
            400: ApiErrorSerializer,
            409: ApiErrorSerializer,
            422: ApiErrorSerializer,
            503: ApiErrorSerializer,
        },
    )
    def post(self, request: Request) -> Response:
        """Add one PIN code: the area at once when it is open, else a request Operations see.

        Answers that save nothing (`MOVE_NEEDED`, `HOURS_NEEDED`) are asked again with the same
        PIN plus `move_base` or `weekly_hours`. 409 `partner_area_requests_limit` when five PIN
        codes already wait; 422/503 `postal_code_not_located` when the map cannot place the PIN.
        """
        serializer = PartnerAreaPinAddSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            result = add_partner_area_pin(
                user=cast(User, request.user),
                postal_code=data["postal_code"],
                move_base=data["move_base"],
                weekly_hours=[WeeklyHours(**row) for row in data.get("weekly_hours", [])],
                latitude=data.get("latitude"),
                longitude=data.get("longitude"),
            )
        except PartnerDomainError as exc:
            _raise_api_error(exc)
        payload = asdict(result)
        payload["leaving_area_names"] = list(result.leaving_area_names)
        return Response(PartnerAreaPinResultSerializer(payload).data)


class PartnerAreaPinRequestView(APIView):
    permission_classes = (IsAuthenticated, IsPartnerUser)

    @extend_schema(
        tags=["Partner"],
        operation_id="partner_area_pin_request_remove",
        request=None,
        responses={
            204: OpenApiResponse(description="The PIN code no longer waits."),
            404: ApiErrorSerializer,
            409: ApiErrorSerializer,
        },
    )
    def delete(self, request: Request, postal_code: str) -> Response:
        try:
            remove_partner_area_pin_request(user=cast(User, request.user), postal_code=postal_code)
        except PartnerDomainError as exc:
            _raise_api_error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)

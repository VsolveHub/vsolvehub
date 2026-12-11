"""Customer address, reverse-geocoding and serviceability APIs."""

from dataclasses import asdict
from datetime import datetime
from typing import cast

from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.identity.models import User
from apps.locations.exceptions import GeocodingUnavailableApiError
from apps.locations.geocoding import (
    GeocodingError,
    autocomplete_places,
    place_details,
    reverse_geocode,
    search_places,
)
from apps.locations.models import Address
from apps.locations.serializers import (
    AddressSerializer,
    PlaceAutocompleteQuerySerializer,
    PlaceAutocompleteResponseSerializer,
    PlaceSearchQuerySerializer,
    PlaceSearchResponseSerializer,
    PlaceSessionQuerySerializer,
    PlaceSuggestionSerializer,
    ReverseGeocodeRequestSerializer,
    ReverseGeocodeResponseSerializer,
    ServiceabilityRequestSerializer,
    ServiceabilityResponseSerializer,
    serviceability_input,
)
from apps.locations.services import (
    archive_address,
    check_serviceability,
    create_address,
    record_unserved_demand,
    update_address,
)
from common.errors.serializers import ApiErrorSerializer


class AddressListCreateView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(tags=["Addresses"], responses={200: AddressSerializer(many=True)})
    def get(self, request: Request) -> Response:
        user = cast(User, request.user)
        addresses = Address.objects.filter(customer=user, archived_at__isnull=True)
        return Response(AddressSerializer(addresses, many=True).data)

    @extend_schema(
        tags=["Addresses"],
        request=AddressSerializer,
        responses={
            201: AddressSerializer,
            400: ApiErrorSerializer,
        },
    )
    def post(self, request: Request) -> Response:
        serializer = AddressSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        address = create_address(
            customer=cast(User, request.user),
            values=dict(serializer.validated_data),
        )
        return Response(AddressSerializer(address).data, status=status.HTTP_201_CREATED)


class AddressDetailView(APIView):
    permission_classes = (IsAuthenticated,)

    @staticmethod
    def _address(request: Request, address_id: object) -> Address:
        return get_object_or_404(
            Address,
            id=address_id,
            customer=cast(User, request.user),
            archived_at__isnull=True,
        )

    @extend_schema(
        tags=["Addresses"],
        responses={
            200: AddressSerializer,
            404: ApiErrorSerializer,
        },
    )
    def get(self, request: Request, address_id: object) -> Response:
        return Response(AddressSerializer(self._address(request, address_id)).data)

    @extend_schema(
        tags=["Addresses"],
        request=AddressSerializer,
        responses={
            200: AddressSerializer,
            400: ApiErrorSerializer,
            404: ApiErrorSerializer,
            409: ApiErrorSerializer,
        },
    )
    def patch(self, request: Request, address_id: object) -> Response:
        address = self._address(request, address_id)
        serializer = AddressSerializer(address, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = update_address(address=address, values=dict(serializer.validated_data))
        return Response(AddressSerializer(updated).data)

    @extend_schema(
        tags=["Addresses"],
        request=None,
        responses={
            204: OpenApiResponse(description="Address archived."),
            404: ApiErrorSerializer,
        },
    )
    def delete(self, request: Request, address_id: object) -> Response:
        archive_address(address=self._address(request, address_id))
        return Response(status=status.HTTP_204_NO_CONTENT)


class ReverseGeocodeView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "geocoding"

    @extend_schema(
        tags=["Locations"],
        request=ReverseGeocodeRequestSerializer,
        responses={
            200: ReverseGeocodeResponseSerializer,
            400: ApiErrorSerializer,
            429: ApiErrorSerializer,
            503: ApiErrorSerializer,
        },
    )
    def post(self, request: Request) -> Response:
        serializer = ReverseGeocodeRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = reverse_geocode(**serializer.validated_data)
        except GeocodingError as exc:
            raise GeocodingUnavailableApiError from exc
        return Response(ReverseGeocodeResponseSerializer(asdict(result)).data)


class PlaceSearchView(APIView):
    """Places matching a typed address: the mobile apps' address search.

    The web searches with Google's browser library; a native app cannot load it, so the same
    lookup runs here with the server key. A result only places the pin: the address text then
    comes from `POST /geocoding/reverse/` for that pin, exactly as on the web.
    """

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "geocoding"

    @extend_schema(
        tags=["Locations"],
        parameters=[PlaceSearchQuerySerializer],
        responses={
            200: PlaceSearchResponseSerializer,
            400: ApiErrorSerializer,
            429: ApiErrorSerializer,
            503: ApiErrorSerializer,
        },
    )
    def get(self, request: Request) -> Response:
        query = PlaceSearchQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        try:
            results = search_places(query=str(query.validated_data["q"]))
        except GeocodingError as exc:
            raise GeocodingUnavailableApiError from exc
        return Response(
            PlaceSearchResponseSerializer({"results": [asdict(result) for result in results]}).data
        )


class PlaceAutocompleteView(APIView):
    """Suggestions while typing a pickup or drop, nearest first as Google ranks them."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "geocoding"

    @extend_schema(
        tags=["Locations"],
        parameters=[PlaceAutocompleteQuerySerializer],
        responses={
            200: PlaceAutocompleteResponseSerializer,
            400: ApiErrorSerializer,
            429: ApiErrorSerializer,
            503: ApiErrorSerializer,
        },
    )
    def get(self, request: Request) -> Response:
        query = PlaceAutocompleteQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        data = dict(query.validated_data)
        try:
            results = autocomplete_places(query=str(data.pop("q")), **data)
        except GeocodingError as exc:
            raise GeocodingUnavailableApiError from exc
        return Response(
            PlaceAutocompleteResponseSerializer(
                {"results": [asdict(result) for result in results]}
            ).data
        )


class PlaceDetailsView(APIView):
    """The label and pin of the suggestion the person chose."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "geocoding"

    @extend_schema(
        tags=["Locations"],
        parameters=[PlaceSessionQuerySerializer],
        responses={
            200: PlaceSuggestionSerializer,
            400: ApiErrorSerializer,
            429: ApiErrorSerializer,
            503: ApiErrorSerializer,
        },
    )
    def get(self, request: Request, place_id: str) -> Response:
        query = PlaceSessionQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        try:
            place = place_details(place_id=place_id, session=str(query.validated_data["session"]))
        except GeocodingError as exc:
            raise GeocodingUnavailableApiError from exc
        return Response(PlaceSuggestionSerializer(asdict(place)).data)


class ServiceabilityCheckView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "serviceability"

    @extend_schema(
        tags=["Locations"],
        request=ServiceabilityRequestSerializer,
        responses={
            200: ServiceabilityResponseSerializer,
            400: ApiErrorSerializer,
            429: ApiErrorSerializer,
        },
    )
    def post(self, request: Request) -> Response:
        serializer = ServiceabilityRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        postal_code, variant_id, requested_start, duration = serviceability_input(
            serializer.validated_data,
        )
        decision = check_serviceability(
            postal_code=postal_code,
            variant_id=variant_id,
            requested_start=cast(datetime | None, requested_start),
            duration_minutes=duration,
        )
        if not decision.is_serviceable:
            record_unserved_demand(
                postal_code=postal_code,
                reason_code=decision.reason_code,
                variant_id=variant_id,
            )
        payload: dict[str, object] = {
            "is_serviceable": decision.is_serviceable,
            "reason_code": decision.reason_code,
            "service_area": decision.service_area,
            "server_now": timezone.now(),
        }
        return Response(ServiceabilityResponseSerializer(payload).data)

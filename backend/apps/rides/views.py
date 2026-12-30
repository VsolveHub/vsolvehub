import logging
import uuid
from typing import Any

from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status as http_status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.foundation.services import execute_idempotent
from apps.locations.models import ServiceArea
from apps.locations.serializers import PlaceSearchResponseSerializer
from apps.partners.models import PartnerProfile
from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.rides import engine, selectors, services
from apps.rides.access import require_rides_open, rides_open_to
from apps.rides.fares import rental_fare_paise, rental_included_km
from apps.rides.models import (
    RENTAL_HOURS,
    ActorKind,
    CaptainPass,
    CaptainPassPlan,
    Ride,
    RideKind,
    RideRateCard,
    RideSosEvent,
    RideState,
)
from apps.rides.serializers import (
    AvailabilityQuerySerializer,
    AvailabilitySerializer,
    BuyPassSerializer,
    CaptainCancelSerializer,
    CaptainCurrentRideSerializer,
    CaptainPassPlanOpsSerializer,
    CaptainPassPlanSerializer,
    CaptainPassSerializer,
    CaptainRideSerializer,
    CaptainStatusSerializer,
    CaptainTripSerializer,
    CaptainVehicleSerializer,
    CaptainVehicleWriteSerializer,
    CopyRateCardsResultSerializer,
    CopyRateCardsSerializer,
    CurrentOfferSerializer,
    DeliverParcelSerializer,
    DutyStatusSerializer,
    EarningsQuerySerializer,
    EarningsSerializer,
    FareQuoteListSerializer,
    FareQuoteRequestSerializer,
    LocationPingSerializer,
    OperationsCancelSerializer,
    OpsCaptainSerializer,
    OpsRideDetailSerializer,
    OpsRideRowSerializer,
    OpsSosSerializer,
    OpsVehicleTypeSerializer,
    ParcelPreferenceSerializer,
    RateCardCreateSerializer,
    RateCardUpdateSerializer,
    RatingSerializer,
    RideCreateSerializer,
    RideRateCardSerializer,
    RiderCancelSerializer,
    RiderRideHistorySerializer,
    RidesAccessSerializer,
    RideSerializer,
    RoundTripStageSerializer,
    SosRequestSerializer,
    SosResolveSerializer,
    SosSerializer,
    StartTripSerializer,
)
from common.observability.context import get_request_id
from common.pagination import (
    CURSOR_PARAMETER,
    STATUS_PARAMETER,
    NewestFirstPagination,
    OperationsNewestFirstPagination,
    filter_statuses,
    page_serializer,
    paginated,
)
from common.schema import IDEMPOTENCY_KEY_HEADER
from common.throttling import ThrottledWriteMixin

__all__ = [
    "ArrivedAtDropView",
    "ArrivedView",
    "AvailabilityView",
    "CaptainCancelView",
    "CaptainCurrentRideView",
    "CaptainEarningsView",
    "CaptainHistoryView",
    "CaptainLocationView",
    "CaptainMeView",
    "CaptainPassPlansView",
    "CaptainPassesView",
    "CaptainRatingView",
    "CaptainSosView",
    "CaptainVehicleView",
    "CompleteTripView",
    "CurrentOfferView",
    "DutyStartView",
    "DutyStopView",
    "FareQuotesView",
    "OfferAcceptView",
    "OfferDeclineView",
    "OpsCaptainsView",
    "OpsPassPlanDetailView",
    "OpsPassPlansView",
    "OpsRateCardDetailView",
    "OpsRateCardsCopyView",
    "OpsRateCardsView",
    "OpsRideCancelView",
    "OpsRideDetailView",
    "OpsRidesView",
    "OpsSosResolveView",
    "OpsSosView",
    "ParcelPreferenceView",
    "PaymentNotReceivedView",
    "PaymentReceivedView",
    "ReceiverUnavailableView",
    "ReturnedView",
    "RideDetailView",
    "RiderCancelView",
    "RiderRatingView",
    "RiderSosView",
    "RidesAccessView",
    "RidesView",
    "RoundTripStageView",
    "StartTripView",
]


logger = logging.getLogger(__name__)


def _partner(user: Any) -> PartnerProfile:
    return get_object_or_404(PartnerProfile, user=user)


class CaptainMeView(APIView):
    """Where the signed-in partner stands as a ride captain."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(operation_id="partner_rides_me_retrieve", responses=CaptainStatusSerializer)
    def get(self, request: Any) -> Response:
        status = selectors.captain_status(_partner(request.user))
        return Response(CaptainStatusSerializer(status).data)


class CaptainVehicleView(APIView):
    """Save the captain's vehicle. Allowed only while the application is still editable."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_vehicle_update",
        request=CaptainVehicleWriteSerializer,
        responses=CaptainVehicleSerializer,
    )
    def put(self, request: Any) -> Response:
        serializer = CaptainVehicleWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        vehicle = services.save_captain_vehicle(
            partner=_partner(request.user),
            vehicle_type=data["vehicle_type"],
            registration_number=data["registration_number"],
            make_model=data["make_model"],
            colour=data["colour"],
        )
        return Response(CaptainVehicleSerializer(vehicle).data)


class ParcelPreferenceView(APIView):
    """The "Take parcel orders" switch. Bike and Auto captains only."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_parcel_preference_update",
        request=ParcelPreferenceSerializer,
        responses=ParcelPreferenceSerializer,
    )
    def put(self, request: Any) -> Response:
        serializer = ParcelPreferenceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vehicle = services.set_parcel_preference(
            partner=_partner(request.user),
            takes_parcels=serializer.validated_data["takes_parcels"],
        )
        return Response(ParcelPreferenceSerializer({"takes_parcels": vehicle.takes_parcels}).data)


def _required_idempotency_key(request: Any) -> str:
    key = str(request.headers.get("Idempotency-Key", "")).strip()
    if not key:
        raise ValidationError(
            {"Idempotency-Key": "This header is required."}, code="idempotency_key_required"
        )
    return key


class CaptainPassPlansView(APIView):
    """The passes on sale."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_pass_plans_list",
        responses=CaptainPassPlanSerializer(many=True),
    )
    def get(self, request: Any) -> Response:
        plans = selectors.pass_plans_for(_partner(request.user))
        return Response(CaptainPassPlanSerializer(plans, many=True).data)


class CaptainPassesView(APIView):
    """Buy a pass, and the captain's pass history."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_passes_list", responses=CaptainPassSerializer(many=True)
    )
    def get(self, request: Any) -> Response:
        passes = CaptainPass.objects.filter(partner=_partner(request.user)).select_related("plan")
        return Response(CaptainPassSerializer(passes, many=True).data)

    @extend_schema(
        operation_id="partner_rides_passes_create",
        request=BuyPassSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: CaptainPassSerializer},
    )
    def post(self, request: Any) -> Response:
        require_rides_open(request.user)
        serializer = BuyPassSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        key = _required_idempotency_key(request)
        partner = _partner(request.user)
        plan = get_object_or_404(
            CaptainPassPlan, id=serializer.validated_data["plan_id"], is_active=True
        )

        def command() -> tuple[int, dict[str, Any]]:
            captain_pass = services.buy_pass(partner=partner, plan=plan, idempotency_key=key)
            return http_status.HTTP_201_CREATED, dict(CaptainPassSerializer(captain_pass).data)

        result = execute_idempotent(
            actor=request.user,
            operation="rides.pass.buy",
            key=key,
            request_payload=serializer.validated_data,
            command=command,
        )
        response = Response(result.body, status=result.status_code)
        if result.replayed:
            response["Idempotent-Replay"] = "true"
        return response


class DutyStartView(APIView):
    """Go on duty. Refused with the first reason the captain cannot drive."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_duty_start", request=None, responses=DutyStatusSerializer
    )
    def post(self, request: Any) -> Response:
        require_rides_open(request.user)
        session = services.start_duty(partner=_partner(request.user))
        return Response(DutyStatusSerializer(DutyStatusSerializer.of(session)).data)


class DutyStopView(APIView):
    """Go off duty. Already off: nothing changes."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_duty_stop", request=None, responses=DutyStatusSerializer
    )
    def post(self, request: Any) -> Response:
        services.stop_duty(partner=_partner(request.user))
        return Response(DutyStatusSerializer(DutyStatusSerializer.of(None)).data)


class CaptainLocationView(APIView):
    """A GPS ping, every 5 seconds while on duty (also during a ride)."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_location_create",
        request=LocationPingSerializer,
        responses={204: None},
    )
    def post(self, request: Any) -> Response:
        serializer = LocationPingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.record_location(
            partner=_partner(request.user), ping=services.LocationPing(**serializer.validated_data)
        )
        return Response(status=http_status.HTTP_204_NO_CONTENT)


class OpsRateCardsView(APIView):
    """Every rate card version, newest first; and a new card for an area and vehicle."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_rate_cards_list",
        parameters=[
            OpenApiParameter("service_area_id", OpenApiTypes.UUID, required=False),
            OpenApiParameter("vehicle_type", OpenApiTypes.STR, required=False),
            OpenApiParameter(
                "kind",
                OpenApiTypes.STR,
                required=False,
                description="RIDE, PARCEL, RENTAL or OUTSTATION.",
            ),
            OpenApiParameter("active", OpenApiTypes.BOOL, required=False),
        ],
        responses=RideRateCardSerializer(many=True),
    )
    def get(self, request: Any) -> Response:
        cards = RideRateCard.objects.select_related("service_area").order_by(
            "service_area_id", "kind", "vehicle_type", "-version"
        )
        cards = _choice_filter(cards, request, "kind", RideKind.values)
        params = request.query_params
        if params.get("service_area_id"):
            try:
                area_id = uuid.UUID(params["service_area_id"])
            except ValueError as exc:
                raise ValidationError({"service_area_id": "Not a valid id."}) from exc
            cards = cards.filter(service_area_id=area_id)
        if params.get("vehicle_type"):
            cards = cards.filter(vehicle_type=params["vehicle_type"])
        if params.get("active") in ("true", "false"):
            cards = cards.filter(is_active=params["active"] == "true")
        return Response(RideRateCardSerializer(cards, many=True).data)

    @extend_schema(
        operation_id="operations_rides_rate_cards_create",
        request=RateCardCreateSerializer,
        responses={201: RideRateCardSerializer},
    )
    def post(self, request: Any) -> Response:
        serializer = RateCardCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        area = get_object_or_404(ServiceArea, id=data.pop("service_area_id"))
        card = services.create_rate_card(
            created_by=request.user,
            service_area=area,
            vehicle_type=data.pop("vehicle_type"),
            kind=data.pop("kind"),
            rates=data,
        )
        return Response(RideRateCardSerializer(card).data, status=http_status.HTTP_201_CREATED)


class OpsRateCardDetailView(APIView):
    """Edit the active card (a new version) or switch it off."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_rate_cards_partial_update",
        request=RateCardUpdateSerializer,
        responses=RideRateCardSerializer,
    )
    def patch(self, request: Any, card_id: Any) -> Response:
        card = get_object_or_404(RideRateCard, id=card_id)
        serializer = RateCardUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        deactivate = data.pop("is_active", None) is False
        updated = services.update_rate_card(
            card=card, updated_by=request.user, rates=data, deactivate=deactivate
        )
        return Response(RideRateCardSerializer(updated).data)


class OpsRateCardsCopyView(APIView):
    """Copy one area's active rate cards to other areas: a preview, then the confirmed copy."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_rate_cards_copy",
        request=CopyRateCardsSerializer,
        responses=CopyRateCardsResultSerializer,
    )
    def post(self, request: Any) -> Response:
        serializer = CopyRateCardsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        source = get_object_or_404(ServiceArea, id=data["source_area_id"])
        target_ids = list(dict.fromkeys(data["target_area_ids"]))
        targets = list(ServiceArea.objects.filter(id__in=target_ids).order_by("name"))
        if len(targets) != len(target_ids):
            raise ValidationError({"target_area_ids": "One of these areas does not exist."})
        confirmed = data["confirm"]
        items = services.copy_rate_cards(
            actor=request.user, source_area=source, target_areas=targets, confirm=confirmed
        )
        cards = [
            {
                "service_area_id": item.service_area.pk,
                "service_area_name": item.service_area.name,
                "vehicle_type": item.vehicle_type,
                "kind": item.kind,
                "outcome": item.outcome,
            }
            for item in items
        ]
        made = sum(item.outcome in ("created", "will_create") for item in items)
        return Response(
            {"confirmed": confirmed, "created": made, "skipped": len(items) - made, "cards": cards}
        )


class OpsPassPlansView(APIView):
    """Every pass plan, and a new one."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_pass_plans_list",
        responses=CaptainPassPlanOpsSerializer(many=True),
    )
    def get(self, request: Any) -> Response:
        del request
        plans = CaptainPassPlan.objects.order_by("-is_active", "price_paise", "code")
        return Response(CaptainPassPlanOpsSerializer(plans, many=True).data)

    @extend_schema(
        operation_id="operations_rides_pass_plans_create",
        request=CaptainPassPlanOpsSerializer,
        responses={201: CaptainPassPlanOpsSerializer},
    )
    def post(self, request: Any) -> Response:
        serializer = CaptainPassPlanOpsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        logger.info(
            "ride_pass_plan_created", extra={"plan": plan.code, "actor_id": str(request.user.pk)}
        )
        return Response(
            CaptainPassPlanOpsSerializer(plan).data, status=http_status.HTTP_201_CREATED
        )


class OpsPassPlanDetailView(APIView):
    """Edit a plan. Passes already bought keep their own dates; only new purchases change."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_pass_plans_partial_update",
        request=CaptainPassPlanOpsSerializer,
        responses=CaptainPassPlanOpsSerializer,
    )
    def patch(self, request: Any, plan_id: Any) -> Response:
        plan = get_object_or_404(CaptainPassPlan, id=plan_id)
        serializer = CaptainPassPlanOpsSerializer(plan, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        logger.info(
            "ride_pass_plan_updated", extra={"plan": plan.code, "actor_id": str(request.user.pk)}
        )
        return Response(CaptainPassPlanOpsSerializer(plan).data)


class RidesView(APIView):
    """The rider's rides, newest first; and booking a ride from a quote."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="rides_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(RiderRideHistorySerializer, "PaginatedRiderRideHistory"),
    )
    def get(self, request: Any) -> Response:
        return paginated(
            request, self, selectors.rider_rides(request.user), RiderRideHistorySerializer
        )

    @extend_schema(
        operation_id="rides_create",
        request=RideCreateSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: RideSerializer},
    )
    def post(self, request: Any) -> Response:
        require_rides_open(request.user)
        serializer = RideCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        key = _required_idempotency_key(request)

        def command() -> tuple[int, dict[str, Any]]:
            ride = engine.create_ride(
                rider=request.user,
                quote_id=serializer.validated_data["quote_id"],
                parcel=serializer.validated_data.get("parcel"),
            )
            return http_status.HTTP_201_CREATED, dict(RideSerializer(ride).data)

        result = execute_idempotent(
            actor=request.user,
            operation="rides.ride.create",
            key=key,
            request_payload=serializer.validated_data,
            command=command,
        )
        response = Response(result.body, status=result.status_code)
        if result.replayed:
            response["Idempotent-Replay"] = "true"
        return response


class SoonestFirstPagination(NewestFirstPagination):
    """Booked trips: the soonest pickup first, with `id` as the tiebreak."""

    ordering = ("pickup_at", "id")


class BookedRidesView(APIView):
    """The rider's trips booked for later, soonest pickup first (D6, D7)."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="rides_booked_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(RiderRideHistorySerializer, "PaginatedRiderBookedRides"),
    )
    def get(self, request: Any) -> Response:
        rides = selectors.rider_rides(request.user).filter(state=RideState.BOOKED)
        return paginated(
            request, self, rides, RiderRideHistorySerializer, pagination=SoonestFirstPagination
        )


class RecentPlacesView(APIView):
    """The rider's last few drop places, newest first (Taxi brief §5.1, RECENT)."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="rides_recent_places_list", responses=PlaceSearchResponseSerializer)
    def get(self, request: Any) -> Response:
        places = selectors.recent_drop_places(request.user)
        return Response(PlaceSearchResponseSerializer({"results": places}).data)


class RideDetailView(APIView):
    """One of the rider's own rides. The app polls this while the ride is live."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="rides_retrieve", responses=RideSerializer)
    def get(self, request: Any, ride_id: Any) -> Response:
        ride = get_object_or_404(
            Ride.objects.select_related(
                "quote", "captain__user", "captain__ride_vehicle"
            ).prefetch_related("ratings"),
            id=ride_id,
            rider=request.user,
        )
        return Response(RideSerializer(ride).data)


class CurrentOfferView(APIView):
    """The ride request to show the captain now, or none. The app polls this every 2 s."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_offers_current_retrieve", responses=CurrentOfferSerializer
    )
    def get(self, request: Any) -> Response:
        offer = engine.current_offer(_partner(request.user))
        return Response(CurrentOfferSerializer({"offer": offer, "server_now": timezone.now()}).data)


class OfferAcceptView(APIView):
    """Take the ride. The first captain to accept gets it; the others get 409."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_offers_accept",
        request=None,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses=CaptainRideSerializer,
    )
    def post(self, request: Any, offer_id: Any) -> Response:
        key = _required_idempotency_key(request)
        partner = _partner(request.user)

        def command() -> tuple[int, dict[str, Any]]:
            ride = engine.accept_offer(partner=partner, offer_id=offer_id)
            return http_status.HTTP_200_OK, dict(CaptainRideSerializer(ride).data)

        result = execute_idempotent(
            actor=request.user,
            operation="rides.offer.accept",
            key=key,
            request_payload={"offer_id": str(offer_id)},
            command=command,
        )
        response = Response(result.body, status=result.status_code)
        if result.replayed:
            response["Idempotent-Replay"] = "true"
        return response


class OfferDeclineView(APIView):
    """Say no to a ride request. Saying no twice, or after it expired, changes nothing."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(operation_id="partner_rides_offers_decline", request=None, responses={204: None})
    def post(self, request: Any, offer_id: Any) -> Response:
        engine.decline_offer(partner=_partner(request.user), offer_id=offer_id)
        return Response(status=http_status.HTTP_204_NO_CONTENT)


class RidesAccessView(APIView):
    """Whether Rides is open to the caller (`RIDES_ACCESS`). Signed out: open only at launch."""

    permission_classes = (AllowAny,)

    @extend_schema(operation_id="rides_access_retrieve", responses=RidesAccessSerializer)
    def get(self, request: Any) -> Response:
        return Response(RidesAccessSerializer({"open": rides_open_to(request.user)}).data)


class AvailabilityView(APIView):
    """Which vehicle types can be booked at a place. Drives the Rides entry on Home."""

    # Home is open to signed-out visitors too. Each new place costs a geocoding call, so it shares
    # the serviceability check's per-caller limit.
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "serviceability"

    @extend_schema(
        operation_id="rides_availability_retrieve",
        parameters=[AvailabilityQuerySerializer],
        responses=AvailabilitySerializer,
    )
    def get(self, request: Any) -> Response:
        query = AvailabilityQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        # Closed to this caller (RIDES_ACCESS): nothing is bookable, so the apps hide every Rides
        # tile, and no geocoding call is spent finding that out.
        found = (
            services.availability(**query.validated_data)
            if rides_open_to(request.user)
            else services.NOTHING_AVAILABLE
        )
        parcel = [
            {
                "vehicle_type": card.vehicle_type,
                "max_weight_grams": card.max_parcel_weight_grams,
                "size_label": card.parcel_size_label,
            }
            for card in found.parcel_cards
        ]
        rules = {
            "value_cap_paise": settings.RIDES_PARCEL_VALUE_CAP_PAISE,
            "prohibited_items": settings.RIDES_PARCEL_PROHIBITED_ITEMS,
        }
        rental = [
            {
                "vehicle_type": card.vehicle_type,
                "packages": [
                    {"hours": hours, "km": rental_included_km(hours), "price_paise": price}
                    for hours in RENTAL_HOURS
                    if (price := rental_fare_paise(card, hours)) is not None
                ],
            }
            for card in found.rental_cards
        ]
        book_ahead = {
            "min_minutes": settings.RIDES_BOOKED_LEAD_MINUTES,
            "max_days": settings.RIDES_BOOK_AHEAD_MAX_DAYS,
            "step_minutes": settings.RIDES_BOOK_AHEAD_STEP_MINUTES,
        }
        return Response(
            AvailabilitySerializer(
                {
                    "vehicle_types": found.vehicle_types,
                    "parcel": parcel,
                    "parcel_rules": rules,
                    "rental": rental,
                    "outstation": found.outstation_types,
                    "book_ahead": book_ahead,
                }
            ).data
        )


class CaptainCurrentRideView(APIView):
    """The ride the captain's app shows. Polled every 5 s while on a ride."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_current_retrieve", responses=CaptainCurrentRideSerializer
    )
    def get(self, request: Any) -> Response:
        ride = engine.captain_current_ride(_partner(request.user))
        return Response(CaptainCurrentRideSerializer({"ride": ride}).data)


class _TripStepView(APIView):
    """One captain trip step with no body. Repeating a step that is done returns the ride."""

    permission_classes = (IsPartnerUser,)
    step: Any

    def post(self, request: Any, ride_id: Any) -> Response:
        ride = type(self).step(partner=_partner(request.user), ride_id=ride_id)
        return Response(CaptainRideSerializer(ride).data)


class ArrivedView(_TripStepView):
    """At the pickup: the last ping is under 30 s old and within 200 m."""

    step = staticmethod(engine.mark_arrived)

    @extend_schema(
        operation_id="partner_rides_arrived", request=None, responses=CaptainRideSerializer
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return super().post(request, ride_id)


class CompleteTripView(_TripStepView):
    """End the trip: the final fare is the upfront fare plus waiting."""

    step = staticmethod(engine.complete_trip)

    @extend_schema(
        operation_id="partner_rides_complete", request=None, responses=CaptainRideSerializer
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return super().post(request, ride_id)


class RoundTripStageView(APIView):
    """A round trip: reached the destination, waiting there, or heading back."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_round_trip_stage",
        request=RoundTripStageSerializer,
        responses=CaptainRideSerializer,
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        serializer = RoundTripStageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ride = engine.set_round_trip_stage(
            partner=_partner(request.user),
            ride_id=ride_id,
            stage=serializer.validated_data["stage"],
        )
        return Response(CaptainRideSerializer(ride).data)


class PaymentReceivedView(_TripStepView):
    """The rider paid the captain in cash or by UPI."""

    step = staticmethod(engine.mark_payment_received)

    @extend_schema(
        operation_id="partner_rides_payment_received", request=None, responses=CaptainRideSerializer
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return super().post(request, ride_id)


_CODE_REFUSALS = {
    engine.OTP_INVALID: (
        http_status.HTTP_400_BAD_REQUEST,
        "That code is wrong. Ask the rider for the 4-digit code.",
    ),
    engine.OTP_LOCKED: (
        http_status.HTTP_423_LOCKED,
        "Too many wrong codes. The rider can cancel, or contact support.",
    ),
    engine.PIN_INVALID: (
        http_status.HTTP_400_BAD_REQUEST,
        "That PIN is wrong. Ask the receiver for the 4-digit delivery PIN.",
    ),
    engine.PIN_LOCKED: (
        http_status.HTTP_423_LOCKED,
        "Too many wrong PINs. If the receiver can't give it, use Receiver not available.",
    ),
}


def _code_refusal(code: str, *, attempts: int) -> tuple[int, dict[str, Any]]:
    """A refusal in the shared error envelope, returned (not raised) so it is stored with the
    counted attempt and a retry with the same key replays it."""
    status, message = _CODE_REFUSALS[code]
    details = (
        {"attempts_left": engine.OTP_MAX_ATTEMPTS - attempts}
        if code in (engine.OTP_INVALID, engine.PIN_INVALID)
        else None
    )
    error = {
        "code": code,
        "message": message,
        "details": details,
        "retryable": False,
        "request_id": get_request_id(),
    }
    return status, {"error": error}


class StartTripView(APIView):
    """Start the trip with the rider's code. A network retry never costs an attempt."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_start",
        request=StartTripSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses=CaptainRideSerializer,
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        serializer = StartTripSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        otp = serializer.validated_data["otp"]
        key = _required_idempotency_key(request)
        partner = _partner(request.user)

        def command() -> tuple[int, dict[str, Any]]:
            ride, refusal = engine.start_trip(partner=partner, ride_id=ride_id, otp=otp)
            if refusal is not None:
                return _code_refusal(refusal, attempts=ride.otp_attempts)
            return http_status.HTTP_200_OK, dict(CaptainRideSerializer(ride).data)

        result = execute_idempotent(
            actor=request.user,
            operation="rides.trip.start",
            key=key,
            # Never the code itself: an HMAC, so the stored fingerprint cannot be searched.
            request_payload={
                "ride_id": str(ride_id),
                "otp_mac": engine.otp_fingerprint(ride_id, otp),
            },
            command=command,
        )
        response = Response(result.body, status=result.status_code)
        if result.replayed:
            response["Idempotent-Replay"] = "true"
        return response


class ArrivedAtDropView(_TripStepView):
    """At the drop: the last ping is under 30 s old and within 200 m. Pick up & Drop only."""

    step = staticmethod(engine.mark_arrived_at_drop)

    @extend_schema(
        operation_id="partner_rides_arrived_at_drop", request=None, responses=CaptainRideSerializer
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return super().post(request, ride_id)


class ReceiverUnavailableView(_TripStepView):
    """The receiver is not there after the free wait (or the PIN is locked): take it back."""

    step = staticmethod(engine.mark_receiver_unavailable)

    @extend_schema(
        operation_id="partner_rides_receiver_unavailable",
        request=None,
        responses=CaptainRideSerializer,
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return super().post(request, ride_id)


class PaymentNotReceivedView(_TripStepView):
    """The sender would not pay on the return: what is due becomes unpaid."""

    step = staticmethod(engine.mark_payment_not_received)

    @extend_schema(
        operation_id="partner_rides_payment_not_received",
        request=None,
        responses=CaptainRideSerializer,
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return super().post(request, ride_id)


class ReturnedView(APIView):
    """The parcel is back at the pickup: the sender gives the pickup code again."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_returned",
        request=StartTripSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses=CaptainRideSerializer,
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        serializer = StartTripSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        otp = serializer.validated_data["otp"]
        key = _required_idempotency_key(request)
        partner = _partner(request.user)

        def command() -> tuple[int, dict[str, Any]]:
            ride, refusal = engine.mark_returned(partner=partner, ride_id=ride_id, otp=otp)
            if refusal is not None:
                return _code_refusal(refusal, attempts=ride.otp_attempts)
            return http_status.HTTP_200_OK, dict(CaptainRideSerializer(ride).data)

        result = execute_idempotent(
            actor=request.user,
            operation="rides.parcel.returned",
            key=key,
            # Never the code itself: an HMAC, so the stored fingerprint cannot be searched.
            request_payload={
                "ride_id": str(ride_id),
                "otp_mac": engine.otp_fingerprint(ride_id, otp),
            },
            command=command,
        )
        response = Response(result.body, status=result.status_code)
        if result.replayed:
            response["Idempotent-Replay"] = "true"
        return response


class DeliverParcelView(APIView):
    """Hand the parcel over, with the receiver's PIN when PIN confirmation is on. A network
    retry never costs an attempt."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_deliver",
        request=DeliverParcelSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses=CaptainRideSerializer,
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        serializer = DeliverParcelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pin = serializer.validated_data.get("pin")
        key = _required_idempotency_key(request)
        partner = _partner(request.user)

        def command() -> tuple[int, dict[str, Any]]:
            ride, refusal = engine.deliver_parcel(partner=partner, ride_id=ride_id, pin=pin)
            if refusal is not None:
                return _code_refusal(refusal, attempts=ride.parcel.pin_attempts)
            return http_status.HTTP_200_OK, dict(CaptainRideSerializer(ride).data)

        result = execute_idempotent(
            actor=request.user,
            operation="rides.parcel.deliver",
            key=key,
            # Never the PIN itself: an HMAC, so the stored fingerprint cannot be searched.
            request_payload={
                "ride_id": str(ride_id),
                "pin_mac": engine.pin_fingerprint(ride_id, pin) if pin else None,
            },
            command=command,
        )
        response = Response(result.body, status=result.status_code)
        if result.replayed:
            response["Idempotent-Replay"] = "true"
        return response


class RiderCancelView(APIView):
    """The rider cancels, free, until the trip starts. Cancelling twice changes nothing."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="rides_cancel", request=RiderCancelSerializer, responses=RideSerializer
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        serializer = RiderCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ride = engine.rider_cancel(
            rider=request.user, ride_id=ride_id, reason=serializer.validated_data["reason"]
        )
        return Response(RideSerializer(ride).data)


class CaptainCancelView(APIView):
    """The captain gives the ride up before the trip; the ride looks for another captain."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_cancel", request=CaptainCancelSerializer, responses={204: None}
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        serializer = CaptainCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        engine.captain_cancel(
            partner=_partner(request.user),
            ride_id=ride_id,
            reason=serializer.validated_data["reason"],
        )
        return Response(status=http_status.HTTP_204_NO_CONTENT)


class OpsRideCancelView(APIView):
    """Operations closes any open ride, including one in trip."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_cancel",
        request=OperationsCancelSerializer,
        responses={204: None},
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        serializer = OperationsCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        engine.operations_cancel(
            operator=request.user, ride_id=ride_id, reason=serializer.validated_data["reason"]
        )
        return Response(status=http_status.HTTP_204_NO_CONTENT)


def _rate(request: Any, ride_id: Any, rides: Any, rater_kind: str) -> Response:
    serializer = RatingSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    rating = engine.rate_ride(
        ride_id=ride_id,
        rides=rides,
        rater_kind=rater_kind,
        stars=serializer.validated_data["stars"],
    )
    return Response(RatingSerializer(rating).data, status=http_status.HTTP_201_CREATED)


def _sos(request: Any, ride_id: Any, rides: Any) -> Response:
    serializer = SosRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    sos = engine.raise_sos(
        ride_id=ride_id,
        rides=rides,
        raised_by=request.user,
        **serializer.validated_data,
    )
    return Response(SosSerializer(sos).data, status=http_status.HTTP_201_CREATED)


class RiderRatingView(APIView):
    """The rider rates the captain, 1-5 stars, once, after a completed ride."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="rides_rating_create",
        request=RatingSerializer,
        responses={201: RatingSerializer},
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return _rate(request, ride_id, Ride.objects.filter(rider=request.user), ActorKind.RIDER)


class CaptainRatingView(APIView):
    """The captain rates the rider, 1-5 stars, once, after a completed ride."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_rating_create",
        request=RatingSerializer,
        responses={201: RatingSerializer},
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        rides = Ride.objects.filter(captain=_partner(request.user))
        return _rate(request, ride_id, rides, ActorKind.CAPTAIN)


class RiderSosView(APIView):
    """SOS from the rider on a live ride. Operations is alerted at once."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="rides_sos_create",
        request=SosRequestSerializer,
        responses={201: SosSerializer},
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        return _sos(request, ride_id, Ride.objects.filter(rider=request.user))


class CaptainSosView(APIView):
    """SOS from the captain on a live ride. Uses their last ping if the phone sends no place."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_sos_create",
        request=SosRequestSerializer,
        responses={201: SosSerializer},
    )
    def post(self, request: Any, ride_id: Any) -> Response:
        partner = _partner(request.user)
        return _sos(request, ride_id, Ride.objects.filter(captain=partner))


class CaptainHistoryView(APIView):
    """The captain's rides, newest first."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_history_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(CaptainTripSerializer, "PaginatedCaptainTrips"),
    )
    def get(self, request: Any) -> Response:
        trips = selectors.captain_trips(_partner(request.user))
        return paginated(request, self, trips, CaptainTripSerializer)


class CaptainEarningsView(APIView):
    """Today's or this week's completed rides and money, computed from the rides themselves."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_rides_earnings_retrieve",
        parameters=[EarningsQuerySerializer],
        responses=EarningsSerializer,
    )
    def get(self, request: Any) -> Response:
        query = EarningsQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        earnings = selectors.captain_earnings(
            _partner(request.user), period=query.validated_data["period"]
        )
        return Response(EarningsSerializer(earnings).data)


class OldestFirstPagination(OperationsNewestFirstPagination):
    """The SOS queue: the oldest unanswered alert first."""

    ordering = ("created_at", "id")


def _choice_filter(queryset: Any, request: Any, param: str, allowed: list[str]) -> Any:
    """`?state=SEARCHING,IN_TRIP` (or kind, payment_status). The query parameter is also the model
    field. An unknown value is refused, never silently ignored."""
    raw = (request.query_params.get(param) or "").strip()
    if not raw:
        return queryset
    wanted = [part.strip().upper() for part in raw.split(",") if part.strip()]
    unknown = sorted(set(wanted) - set(allowed))
    if unknown:
        raise ValidationError({param: [f"Unknown {param}: {', '.join(unknown)}."]})
    return queryset.filter(**{f"{param}__in": wanted})


class OpsRidesView(APIView):
    """Live and past rides, newest first."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_list",
        parameters=[
            CURSOR_PARAMETER,
            OpenApiParameter(
                "state",
                OpenApiTypes.STR,
                required=False,
                description="One or more, comma-separated.",
            ),
            OpenApiParameter(
                "kind",
                OpenApiTypes.STR,
                required=False,
                description="RIDE, PARCEL, RENTAL or OUTSTATION.",
            ),
            OpenApiParameter(
                "payment_status",
                OpenApiTypes.STR,
                required=False,
                description="DUE, COLLECTED or UNPAID (a parcel the sender did not pay for).",
            ),
            OpenApiParameter(
                "booked",
                OpenApiTypes.BOOL,
                required=False,
                description="true: trips booked for later, still booked or searching.",
            ),
        ],
        responses=page_serializer(OpsRideRowSerializer, "PaginatedOperationsRides"),
    )
    def get(self, request: Any) -> Response:
        rides = Ride.objects.select_related("rider", "captain")
        for param, allowed in (
            ("state", RideState.values),
            ("kind", RideKind.values),
            ("payment_status", Ride.PaymentStatus.values),
        ):
            rides = _choice_filter(rides, request, param, allowed)
        if request.query_params.get("booked") == "true":
            # Booked for later: not searching yet, or searching with a pickup time (Taxi brief §7).
            rides = rides.filter(state=RideState.BOOKED) | rides.filter(
                state=RideState.SEARCHING, pickup_at__isnull=False
            )
        return paginated(
            request, self, rides, OpsRideRowSerializer, pagination=OperationsNewestFirstPagination
        )


class OpsRideDetailView(APIView):
    """One ride with both people, every transition, every offer and the ratings."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(operation_id="operations_rides_retrieve", responses=OpsRideDetailSerializer)
    def get(self, request: Any, ride_id: Any) -> Response:
        del request
        ride = get_object_or_404(
            Ride.objects.select_related(
                "quote", "rider", "captain__user", "captain__ride_vehicle", "parcel"
            ).prefetch_related("transitions__actor", "offers__captain", "ratings"),
            id=ride_id,
        )
        return Response(OpsRideDetailSerializer(ride).data)


class OpsCaptainsView(APIView):
    """Captains with vehicle, approval, pass, duty, rating and cancel count, newest first."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_captains_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(OpsCaptainSerializer, "PaginatedOperationsCaptains"),
    )
    def get(self, request: Any) -> Response:
        return paginated(
            request,
            self,
            selectors.captains_for_operations(),
            OpsCaptainSerializer,
            pagination=OperationsNewestFirstPagination,
        )


class OpsCaptainVehicleView(APIView):
    """Operations corrects a captain's vehicle type before approval (Taxi brief D4)."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_captain_vehicle_partial_update",
        request=OpsVehicleTypeSerializer,
        responses=CaptainVehicleSerializer,
    )
    def patch(self, request: Any, partner_id: Any) -> Response:
        serializer = OpsVehicleTypeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vehicle = services.operations_set_vehicle_type(
            operator=request.user,
            partner_id=partner_id,
            vehicle_type=serializer.validated_data["vehicle_type"],
        )
        return Response(CaptainVehicleSerializer(vehicle).data)


class OpsSosView(APIView):
    """The SOS queue, oldest first. `?status=OPEN` shows only what still needs someone."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_sos_list",
        parameters=[CURSOR_PARAMETER, STATUS_PARAMETER],
        responses=page_serializer(OpsSosSerializer, "PaginatedOperationsRideSos"),
    )
    def get(self, request: Any) -> Response:
        events = filter_statuses(
            RideSosEvent.objects.select_related("ride", "raised_by", "resolved_by"),
            request,
            RideSosEvent.Status.values,
        )
        return paginated(request, self, events, OpsSosSerializer, pagination=OldestFirstPagination)


class OpsSosResolveView(APIView):
    """Close an SOS with what Operations did. Resolving it again changes nothing."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="operations_rides_sos_resolve",
        request=SosResolveSerializer,
        responses=OpsSosSerializer,
    )
    def post(self, request: Any, sos_id: Any) -> Response:
        serializer = SosResolveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        sos = engine.resolve_sos(
            operator=request.user,
            sos_id=sos_id,
            note=serializer.validated_data["resolution_note"],
        )
        return Response(OpsSosSerializer(sos).data)


class FareQuotesView(ThrottledWriteMixin, APIView):
    """Upfront fares for a trip: one per vehicle type that can be booked at the pickup."""

    permission_classes = (IsAuthenticated,)
    # Each call costs Google money: 20 a minute per user (brief §5.5), then 429.
    throttle_scope = "rides_quotes"

    @extend_schema(
        operation_id="rides_quotes_create",
        request=FareQuoteRequestSerializer,
        responses={201: FareQuoteListSerializer},
    )
    def post(self, request: Any) -> Response:
        require_rides_open(request.user)
        serializer = FareQuoteRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        pickup, drop = data["pickup"], data.get("drop")
        quotes = services.create_quotes(
            rider=request.user,
            pickup=services.TripPoint(pickup["latitude"], pickup["longitude"], pickup["address"]),
            drop=(
                services.TripPoint(drop["latitude"], drop["longitude"], drop["address"])
                if drop is not None
                else None
            ),
            kind=data["kind"],
            rental_hours=data.get("rental_hours"),
            round_trip=data["round_trip"],
            return_at=data.get("return_at"),
            pickup_at=data.get("pickup_at"),
            stops=[
                services.TripPoint(stop["latitude"], stop["longitude"], stop["address"])
                for stop in data.get("stops", ())
            ],
        )
        return Response(
            FareQuoteListSerializer({"quotes": quotes}).data, status=http_status.HTTP_201_CREATED
        )

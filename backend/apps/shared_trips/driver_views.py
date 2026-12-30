"""The car owner's side of shared trips."""

from datetime import timedelta
from typing import Any
from uuid import UUID

from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status as http_status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.driving_papers import latest_papers
from apps.partners.models import PartnerDocument, PartnerProfile
from apps.partners.permissions import IsPartnerOrApplicant, IsPartnerUser
from apps.shared_trips import bookings, care, posting, selectors, trip
from apps.shared_trips.access import current_rules, is_suspended, shared_open_to
from apps.shared_trips.base import pin_fingerprint, wrong_moment
from apps.shared_trips.drivers import (
    driver_stats,
    has_payout_account,
    is_approved_driver,
    save_car,
)
from apps.shared_trips.http import partner_of, read, run_once
from apps.shared_trips.models import (
    ENDED_RIDE_STATUSES,
    MOVING_RIDE_STATUSES,
    BookingSide,
    BookingStatus,
    RideStatus,
    SharedBooking,
    SharedCar,
    SharedRide,
)
from apps.shared_trips.planning import DETOUR_WARNING_M
from apps.shared_trips.rules import live_stops
from apps.shared_trips.serializers import (
    BoardSerializer,
    CancelRideSerializer,
    DeclineSerializer,
    DriverCarSerializer,
    DriverCarWriteSerializer,
    DriverEarningsSerializer,
    DriverHomeSerializer,
    DriverRequestSerializer,
    DriverRideRowSerializer,
    DriverRideSerializer,
    EarningsPeriodSerializer,
    JourneyPlanSerializer,
    LeaveStopSerializer,
    MessageCreateSerializer,
    MessageSerializer,
    MessageThreadSerializer,
    PlanSerializer,
    PositionSerializer,
    ProblemReceiptSerializer,
    ProblemSerializer,
    RateTripSerializer,
    RideWriteSerializer,
    SosPlaceSerializer,
    SosRaisedSerializer,
    TabSerializer,
    cancel_text,
    journey,
    person,
    ride_command,
)
from apps.shared_trips.views import send, thread
from common.observability.context import get_request_id
from common.pagination import (
    CURSOR_PARAMETER,
    NewestFirstPagination,
    page_serializer,
    paginated,
)
from common.schema import IDEMPOTENCY_KEY_HEADER
from common.throttling import ThrottledWriteMixin

_PAPERS = (
    PartnerDocument.Kind.GOVERNMENT_ID,
    PartnerDocument.Kind.DRIVING_LICENCE,
    PartnerDocument.Kind.VEHICLE_RC,
    PartnerDocument.Kind.VEHICLE_INSURANCE,
)

MISSED_DAYS = 7
MISSED_LIMIT = 50


class SoonestRideFirst(NewestFirstPagination):
    ordering = ("departs_at", "id")


class LatestRideFirst(NewestFirstPagination):
    ordering = ("-departs_at", "-id")


def _ride(partner: PartnerProfile, ride_id: UUID, status: int = 200) -> Response:
    """The ride as it is now, so every step answers with the whole screen."""
    ride = get_object_or_404(selectors.driver_rows(partner), pk=ride_id)
    return Response(DriverRideSerializer(ride).data, status=status)


def _booking(partner: PartnerProfile, booking_id: UUID) -> SharedBooking:
    booking: SharedBooking = get_object_or_404(
        SharedBooking.objects.select_related(
            "ride__driver__user", "rider", "from_stop", "to_stop", "rules"
        ),
        pk=booking_id,
        ride__driver=partner,
    )
    return booking


def _people_waiting(ride: SharedRide | None) -> int:
    if ride is None:
        return 0
    stops = live_stops(ride)
    day = timezone.localdate(ride.departs_at)
    return selectors.alerts_near(stops[0], stops[-1], days=(day, day))


class DriverHomeView(APIView):
    """Everything on the car owner's home page, before and after approval."""

    permission_classes = (IsPartnerOrApplicant,)

    @extend_schema(
        operation_id="partner_shared_trips_home_retrieve", responses=DriverHomeSerializer
    )
    def get(self, request: Any) -> Response:
        partner = partner_of(request.user)
        rides = selectors.driver_rows(partner)
        coming = rides.filter(status=RideStatus.OPEN, departs_at__gt=timezone.now())
        next_ride = coming.order_by("departs_at").first()
        stats = driver_stats(partner)
        return Response(
            DriverHomeSerializer(
                {
                    "open": shared_open_to(request.user),
                    "is_approved": is_approved_driver(partner),
                    "is_suspended": is_suspended(request.user.pk),
                    "has_payout_account": has_payout_account(partner),
                    "person": person(
                        partner.display_name, selectors.driver_photo_url(partner), stats
                    ),
                    "car": SharedCar.objects.filter(partner=partner).first(),
                    "papers": latest_papers(partner, _PAPERS),
                    "week_earned_paise": selectors.driver_earnings(partner, "week").earned_paise,
                    "rides_done": stats.trips,
                    "live_ride": rides.filter(status__in=MOVING_RIDE_STATUSES).first(),
                    "next_ride": next_ride,
                    "upcoming_rides": coming.count(),
                    "requests_waiting": _requests(partner).count(),
                    "waiting_people": _people_waiting(next_ride),
                    "rules": current_rules(),
                }
            ).data
        )


class DriverCarView(APIView):
    """Save the car while the application can still be edited."""

    permission_classes = (IsPartnerOrApplicant,)

    @extend_schema(
        operation_id="partner_shared_trips_car_update",
        request=DriverCarWriteSerializer,
        responses=DriverCarSerializer,
    )
    def put(self, request: Any) -> Response:
        car = save_car(
            partner=partner_of(request.user), **read(DriverCarWriteSerializer, request.data)
        )
        return Response(DriverCarSerializer(car).data)


# Posting --------------------------------------------------------------------------------------


class PlanView(ThrottledWriteMixin, APIView):
    """Times, fares and suggested stops for a journey. Nothing is saved."""

    permission_classes = (IsPartnerUser,)
    # Each call costs map money.
    throttle_scope = "shared_trip_plan"

    @extend_schema(
        operation_id="partner_shared_trips_plan",
        request=JourneyPlanSerializer,
        responses=PlanSerializer,
    )
    def post(self, request: Any) -> Response:
        data = read(JourneyPlanSerializer, request.data)
        preview = posting.preview_ride(
            partner=partner_of(request.user), ride_id=data.get("ride_id"), **journey(data)
        )
        plan, clash, problem = preview.plan, preview.clash, preview.problem
        ends = plan.stops[0].request.place, plan.stops[-1].request.place
        day = timezone.localdate(plan.departs_at)
        named = live_stops(clash) if clash is not None else []
        return Response(
            PlanSerializer(
                {
                    "stops": plan.stops,
                    "departs_at": plan.departs_at,
                    "arrives_at": plan.arrives_at,
                    "distance_m": plan.distance_m,
                    "duration_s": plan.duration_s,
                    "polyline": plan.polyline,
                    "detour_warning_m": DETOUR_WARNING_M,
                    "suggestions": preview.suggestions,
                    "waiting_people": selectors.alerts_near(*ends, days=(day, day)),
                    "clash": f"{named[0].town} to {named[-1].town}" if named else "",
                    "problem": problem
                    and {"code": problem.error_code, "message": problem.safe_message},
                }
            ).data
        )


class DriverRidesView(APIView):
    """The driver's rides, and posting one."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_list",
        parameters=[TabSerializer, CURSOR_PARAMETER],
        responses=page_serializer(DriverRideRowSerializer, "PaginatedDriverSharedRides"),
    )
    def get(self, request: Any) -> Response:
        rides = selectors.driver_rows(partner_of(request.user))
        ended = Q(status__in=ENDED_RIDE_STATUSES)
        upcoming = read(TabSerializer, request.query_params)["tab"] == "upcoming"
        return paginated(
            request,
            self,
            rides.filter(~ended if upcoming else ended),
            DriverRideRowSerializer,
            pagination=SoonestRideFirst if upcoming else LatestRideFirst,
        )

    @extend_schema(
        operation_id="partner_shared_trips_rides_create",
        request=RideWriteSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: DriverRideSerializer},
    )
    def post(self, request: Any) -> Response:
        data = read(RideWriteSerializer, request.data)
        partner = partner_of(request.user)

        def command() -> tuple[int, dict[str, Any]]:
            ride = posting.publish_ride(partner=partner, **ride_command(data))
            return http_status.HTTP_201_CREATED, {"id": str(ride.pk)}

        status, body = run_once(request, "publish", data, command)
        return _ride(partner, UUID(str(body["id"])), status)


class DriverRideView(APIView):
    """One ride with everyone on it. The app polls it during the trip."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_retrieve", responses=DriverRideSerializer
    )
    def get(self, request: Any, ride_id: UUID) -> Response:
        return _ride(partner_of(request.user), ride_id)

    @extend_schema(
        operation_id="partner_shared_trips_rides_update",
        request=RideWriteSerializer,
        responses=DriverRideSerializer,
    )
    def put(self, request: Any, ride_id: UUID) -> Response:
        partner = partner_of(request.user)
        data = read(RideWriteSerializer, request.data)
        posting.update_ride(partner=partner, ride_id=ride_id, **ride_command(data))
        return _ride(partner, ride_id)


class CancelRideView(APIView):
    """Cancel a ride. Every passenger is refunded in full."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_cancel",
        request=CancelRideSerializer,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        partner = partner_of(request.user)
        reason = cancel_text(read(CancelRideSerializer, request.data)["reason"])
        posting.cancel_ride(partner=partner, ride_id=ride_id, reason=reason)
        return _ride(partner, ride_id)


# Requests -------------------------------------------------------------------------------------


def _requests(partner: PartnerProfile) -> Any:
    return (
        SharedBooking.objects.filter(ride__driver=partner, status=BookingStatus.REQUESTED)
        .select_related("rider", "from_stop", "to_stop", "rules", "payment_attempt")
        .prefetch_related("passengers")
        .order_by("reply_by", "id")
    )


def _missed(partner: PartnerProfile) -> Any:
    """Requests that ran out without an answer in the last week, the newest first."""
    return (
        SharedBooking.objects.filter(
            ride__driver=partner,
            status=BookingStatus.EXPIRED,
            reply_by__gte=timezone.now() - timedelta(days=MISSED_DAYS),
        )
        .select_related("rider", "from_stop", "to_stop", "rules", "payment_attempt")
        .prefetch_related("passengers")
        .order_by("-reply_by", "id")[:MISSED_LIMIT]
    )


class DriverRequestsView(APIView):
    """Requests waiting for an answer on any ride, the most urgent first; or those missed."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_requests_list",
        parameters=[OpenApiParameter("tab", str, enum=["current", "missed"])],
        responses=DriverRequestSerializer(many=True),
    )
    def get(self, request: Any) -> Response:
        partner = partner_of(request.user)
        missed = request.query_params.get("tab") == "missed"
        waiting = list(_missed(partner) if missed else _requests(partner))
        rides = {
            ride.pk: ride
            for ride in selectors.driver_rows(partner).filter(
                pk__in={booking.ride_id for booking in waiting}
            )
        }
        for booking in waiting:
            booking.ride = rides[booking.ride_id]
        stats = selectors.stats_for_riders([booking.rider_id for booking in waiting])
        return Response(
            DriverRequestSerializer(waiting, many=True, context={"rider_stats": stats}).data
        )


class ApproveRequestView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_requests_approve",
        request=None,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        partner = partner_of(request.user)
        booking = bookings.answer_request(partner=partner, booking_id=booking_id, approve=True)
        return _ride(partner, booking.ride_id)


class DeclineRequestView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_requests_decline",
        request=DeclineSerializer,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        partner = partner_of(request.user)
        booking = bookings.answer_request(
            partner=partner,
            booking_id=booking_id,
            approve=False,
            reason=read(DeclineSerializer, request.data)["reason"],
        )
        return _ride(partner, booking.ride_id)


# The day of the trip --------------------------------------------------------------------------


class SetOffView(APIView):
    """Go to the first pickup. Passengers can follow the car from now on."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_set_off",
        request=None,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        partner = partner_of(request.user)
        trip.set_off(partner=partner, ride_id=ride_id)
        return _ride(partner, ride_id)


class PositionView(APIView):
    """Where the car is, every few seconds during the trip. 409 once it is not under way, so the
    phone stops sending."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_position",
        request=PositionSerializer,
        responses={204: None},
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        moving = trip.record_position(
            partner=partner_of(request.user),
            ride_id=ride_id,
            **read(PositionSerializer, request.data),
        )
        if not moving:
            raise wrong_moment("This trip is not under way.")
        return Response(status=http_status.HTTP_204_NO_CONTENT)


class ArriveView(APIView):
    """The car reached the next stop. Refused when it is not near the meeting point."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_arrive",
        request=PositionSerializer,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        partner = partner_of(request.user)
        place = read(PositionSerializer, request.data)
        trip.arrive(
            partner=partner,
            ride_id=ride_id,
            latitude=place["latitude"],
            longitude=place["longitude"],
        )
        return _ride(partner, ride_id)


class LeaveStopView(APIView):
    """Drive on from this stop, or past the next one when nobody needs it."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_leave_stop",
        request=LeaveStopSerializer,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        partner = partner_of(request.user)
        trip.leave_stop(partner=partner, ride_id=ride_id, **read(LeaveStopSerializer, request.data))
        return _ride(partner, ride_id)


class CompleteView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_complete",
        request=None,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        partner = partner_of(request.user)
        trip.complete(partner=partner, ride_id=ride_id)
        return _ride(partner, ride_id)


_PIN_REFUSALS = {
    trip.PIN_INVALID: (
        http_status.HTTP_400_BAD_REQUEST,
        "That PIN is wrong. Ask the passenger for the 4 digits in their app.",
    ),
    trip.PIN_LOCKED: (
        http_status.HTTP_423_LOCKED,
        "Too many wrong PINs. Call support to unlock this booking.",
    ),
}


def _pin_refusal(code: str, booking: SharedBooking) -> tuple[int, dict[str, Any]]:
    """Returned, not raised, so the counted try is kept and a network retry replays it."""
    status, message = _PIN_REFUSALS[code]
    left = max(0, booking.rules.pin_tries - booking.pin_attempts)
    return status, {
        "error": {
            "code": code,
            "message": message,
            "details": {"attempts_left": left} if code == trip.PIN_INVALID else None,
            "retryable": False,
            "request_id": get_request_id(),
        }
    }


class BoardView(APIView):
    """Check the group's PIN and how many came. A network retry never costs a try."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_bookings_board",
        request=BoardSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        data = read(BoardSerializer, request.data)
        partner = partner_of(request.user)

        def command() -> tuple[int, dict[str, Any]]:
            booking, refusal = trip.board(partner=partner, booking_id=booking_id, **data)
            if refusal is not None:
                return _pin_refusal(refusal, booking)
            return http_status.HTTP_200_OK, {"ride_id": str(booking.ride_id)}

        payload = {
            "booking_id": str(booking_id),
            "seats": data["seats"],
            # Never the PIN itself, so the stored fingerprint cannot be searched for it.
            "pin_mac": pin_fingerprint(booking_id, data["pin"]),
        }
        status, body = run_once(request, "board", payload, command)
        if status != http_status.HTTP_200_OK:
            return Response(body, status=status)
        return _ride(partner, UUID(str(body["ride_id"])))


class NoShowView(APIView):
    """The group did not come within the wait. The driver is still paid."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_bookings_no_show",
        request=None,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        partner = partner_of(request.user)
        booking = trip.mark_no_show(partner=partner, booking_id=booking_id)
        return _ride(partner, booking.ride_id)


class DropOffView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_bookings_drop_off",
        request=None,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        partner = partner_of(request.user)
        booking = trip.drop_off(partner=partner, booking_id=booking_id)
        return _ride(partner, booking.ride_id)


# Around the trip ------------------------------------------------------------------------------


class DriverMessagesView(ThrottledWriteMixin, APIView):
    permission_classes = (IsPartnerUser,)
    throttle_scope = "shared_trip_message"

    @extend_schema(
        operation_id="partner_shared_trips_bookings_messages_list",
        responses=MessageThreadSerializer,
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        return thread(_booking(partner_of(request.user), booking_id), request.user)

    @extend_schema(
        operation_id="partner_shared_trips_bookings_messages_create",
        request=MessageCreateSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: MessageSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        return send(request, _booking(partner_of(request.user), booking_id))


class DriverRateView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_bookings_rate",
        request=RateTripSerializer,
        responses=DriverRideSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        partner = partner_of(request.user)
        booking = _booking(partner, booking_id)
        care.rate(
            booking=booking, side=BookingSide.DRIVER, **read(RateTripSerializer, request.data)
        )
        return _ride(partner, booking.ride_id)


class DriverReportView(APIView):
    """Tell us about a passenger."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_bookings_report",
        request=ProblemSerializer,
        responses={201: ProblemReceiptSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        found = care.report(
            booking=_booking(partner_of(request.user), booking_id),
            side=BookingSide.DRIVER,
            **read(ProblemSerializer, request.data),
        )
        return Response(ProblemReceiptSerializer(found).data, status=http_status.HTTP_201_CREATED)


class DriverSosView(APIView):
    """Alert Operations. Never refused for a missing location."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_rides_sos",
        request=SosPlaceSerializer,
        responses={201: SosRaisedSerializer},
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        get_object_or_404(SharedRide, pk=ride_id, driver=partner_of(request.user))
        sos = care.raise_sos(
            ride_id=ride_id,
            user=request.user,
            booking=None,
            **read(SosPlaceSerializer, request.data),
        )
        return Response(SosRaisedSerializer(sos).data, status=http_status.HTTP_201_CREATED)


class DriverEarningsView(APIView):
    """What shared trips earned today, this week or this month."""

    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_shared_trips_earnings_retrieve",
        parameters=[EarningsPeriodSerializer],
        responses=DriverEarningsSerializer,
    )
    def get(self, request: Any) -> Response:
        period = read(EarningsPeriodSerializer, request.query_params)["period"]
        return Response(
            DriverEarningsSerializer(
                selectors.driver_earnings(partner_of(request.user), period)
            ).data
        )

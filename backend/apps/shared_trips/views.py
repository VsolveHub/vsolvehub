"""The customer's side of shared trips."""

from typing import Any
from uuid import UUID

from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status as http_status
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.commerce.models import PaymentAttempt
from apps.commerce.serializers import (
    PaymentAttemptSerializer,
    PaymentFundingRequestSerializer,
    funding_from_validated,
)
from apps.shared_trips import bookings, care, selectors
from apps.shared_trips.access import current_rules, require_open, shared_open_to
from apps.shared_trips.drivers import driver_stats
from apps.shared_trips.http import read, run_once
from apps.shared_trips.models import (
    LIVE_BOOKING_STATUSES,
    MAX_CAR_SEATS,
    BookingSide,
    SharedAlert,
    SharedBooking,
    SharedMessage,
    SharedRating,
    SharedSavedRoute,
)
from apps.shared_trips.selectors import SearchFilters
from apps.shared_trips.serializers import (
    BookingRowSerializer,
    BookingSerializer,
    CancelPreviewQuerySerializer,
    CancelPreviewSerializer,
    CancelSeatsSerializer,
    DriverProfileSerializer,
    MessageCreateSerializer,
    MessageSerializer,
    MessageThreadSerializer,
    ProblemReceiptSerializer,
    ProblemSerializer,
    RateTripSerializer,
    ReserveSerializer,
    RideAlertSerializer,
    RideSearchQuerySerializer,
    RideSearchResultSerializer,
    RideViewQuerySerializer,
    RideViewSerializer,
    SavedRouteSerializer,
    SharedHomeSerializer,
    SosPlaceSerializer,
    SosRaisedSerializer,
    TabSerializer,
    car_view,
    person,
)
from common.pagination import CURSOR_PARAMETER, page_serializer, paginated
from common.schema import IDEMPOTENCY_KEY_HEADER
from common.throttling import ThrottledWriteMixin

_REVIEWS_SHOWN = 20
_MOST_SAVED = 20


class HomeView(APIView):
    """What the Outstation page needs before a search. Closed: only private trips are shown."""

    permission_classes = (AllowAny,)

    @extend_schema(operation_id="shared_trips_home_retrieve", responses=SharedHomeSerializer)
    def get(self, request: Any) -> Response:
        user = request.user
        rules = current_rules() if shared_open_to(user) else None
        return Response(
            SharedHomeSerializer(
                {
                    "open": rules is not None,
                    "platform_fee_paise": rules.platform_fee_paise if rules else None,
                    "book_ahead_days": rules.book_ahead_days if rules else None,
                    "max_seats": MAX_CAR_SEATS,
                    "popular_routes": selectors.popular_routes(user) if rules else [],
                }
            ).data
        )


class SearchView(APIView):
    """Rides that pass both places on the chosen day. People can look before they sign in."""

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "search"

    @extend_schema(
        operation_id="shared_trips_search",
        parameters=[RideSearchQuerySerializer],
        responses=RideSearchResultSerializer,
    )
    def get(self, request: Any) -> Response:
        require_open(request.user)
        query = read(RideSearchQuerySerializer, request.query_params)
        matches = selectors.search_rides(
            user=request.user,
            start=(query["from_latitude"], query["from_longitude"]),
            end=(query["to_latitude"], query["to_longitude"]),
            travel_on=query["date"],
            seats=query["seats"],
            filters=SearchFilters(
                **{
                    name: query[name]
                    for name in ("women_only", "instant", "large_bags", "pets", "sort")
                }
            ),
        )
        stats = selectors.stats_for_drivers([match.ride.driver_id for match in matches])
        return Response(
            RideSearchResultSerializer(
                {"rides": matches}, context={"request": request, "stats": stats}
            ).data
        )


def _match(request: Any, ride_id: UUID, query: dict[str, Any]) -> selectors.RideMatch:
    match = selectors.ride_for_viewer(
        user=request.user,
        ride_id=ride_id,
        from_stop_id=query.get("from_stop"),
        to_stop_id=query.get("to_stop"),
    )
    if match is None:
        raise NotFound("This ride isn't available any more.")
    return match


class RideView(APIView):
    """One ride, on the part the passenger chose. Booking it needs an account; looking does not."""

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "search"

    @extend_schema(
        operation_id="shared_trips_rides_retrieve",
        parameters=[RideViewQuerySerializer],
        responses=RideViewSerializer,
    )
    def get(self, request: Any, ride_id: UUID) -> Response:
        require_open(request.user)
        match = _match(request, ride_id, read(RideViewQuerySerializer, request.query_params))
        stats = selectors.stats_for_drivers([match.ride.driver_id])
        return Response(
            RideViewSerializer(match, context={"request": request, "stats": stats}).data
        )


class DriverProfileView(APIView):
    """The driver of a ride: their record, car and what passengers said."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_rides_driver_retrieve", responses=DriverProfileSerializer
    )
    def get(self, request: Any, ride_id: UUID) -> Response:
        require_open(request.user)
        ride = _match(request, ride_id, {}).ride
        driver = ride.driver
        reviews = (
            SharedRating.objects.filter(booking__ride__driver=driver, side=BookingSide.RIDER)
            .exclude(comment="")
            .select_related("booking__rider")
            .order_by("-created_at")[:_REVIEWS_SHOWN]
        )
        return Response(
            DriverProfileSerializer(
                {
                    "driver": person(
                        driver.display_name,
                        selectors.driver_photo_url(driver),
                        driver_stats(driver),
                    ),
                    "member_since": driver.created_at,
                    "car": car_view(ride, with_plate=False),
                    "smoking": ride.smoking,
                    "pets": ride.pets,
                    "reviews": reviews,
                }
            ).data
        )


# Saved routes and alerts ----------------------------------------------------------------------


class SavedRoutesView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_saved_routes_list", responses=SavedRouteSerializer(many=True)
    )
    def get(self, request: Any) -> Response:
        rows = SharedSavedRoute.objects.filter(user=request.user)[:_MOST_SAVED]
        return Response(SavedRouteSerializer(rows, many=True).data)

    @extend_schema(
        operation_id="shared_trips_saved_routes_create",
        request=SavedRouteSerializer,
        responses={201: SavedRouteSerializer},
    )
    def post(self, request: Any) -> Response:
        data = read(SavedRouteSerializer, request.data)
        route, _ = SharedSavedRoute.objects.update_or_create(
            user=request.user,
            from_town=data.pop("from_town"),
            to_town=data.pop("to_town"),
            defaults=data,
        )
        return Response(SavedRouteSerializer(route).data, status=http_status.HTTP_201_CREATED)


class SavedRouteView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="shared_trips_saved_routes_destroy", responses={204: None})
    def delete(self, request: Any, route_id: UUID) -> Response:
        SharedSavedRoute.objects.filter(pk=route_id, user=request.user).delete()
        return Response(status=http_status.HTTP_204_NO_CONTENT)


class AlertsView(APIView):
    """Tell me when someone posts a ride like this. Setting the same one again updates it."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_alerts_list", responses=RideAlertSerializer(many=True)
    )
    def get(self, request: Any) -> Response:
        rows = SharedAlert.objects.filter(user=request.user, travel_on__gte=timezone.localdate())
        return Response(RideAlertSerializer(rows[:_MOST_SAVED], many=True).data)

    @extend_schema(
        operation_id="shared_trips_alerts_create",
        request=RideAlertSerializer,
        responses={201: RideAlertSerializer},
    )
    def post(self, request: Any) -> Response:
        require_open(request.user)
        data = read(RideAlertSerializer, request.data)
        alert, _ = SharedAlert.objects.update_or_create(
            user=request.user,
            from_town=data.pop("from_town"),
            to_town=data.pop("to_town"),
            travel_on=data.pop("travel_on"),
            defaults=data,
        )
        return Response(RideAlertSerializer(alert).data, status=http_status.HTTP_201_CREATED)


class AlertView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="shared_trips_alerts_destroy", responses={204: None})
    def delete(self, request: Any, alert_id: UUID) -> Response:
        SharedAlert.objects.filter(pk=alert_id, user=request.user).delete()
        return Response(status=http_status.HTTP_204_NO_CONTENT)


# Bookings -------------------------------------------------------------------------------------


def _booking(request: Any, booking_id: UUID) -> SharedBooking:
    booking: SharedBooking = get_object_or_404(
        selectors.booking_detail_rows(request.user), pk=booking_id
    )
    return booking


def _shown(request: Any, booking_id: UUID, status: int = http_status.HTTP_200_OK) -> Response:
    """The booking as it is now. It can hold a boarding PIN, so nothing may keep a copy."""
    response = Response(BookingSerializer(_booking(request, booking_id)).data, status=status)
    response["Cache-Control"] = "no-store"
    return response


class BookingsView(APIView):
    """The customer's shared trips, and reserving seats."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_list",
        parameters=[TabSerializer, CURSOR_PARAMETER],
        responses=page_serializer(BookingRowSerializer, "PaginatedSharedBookings"),
    )
    def get(self, request: Any) -> Response:
        rows = selectors.booking_detail_rows(request.user)
        upcoming = read(TabSerializer, request.query_params)["tab"] == "upcoming"
        rows = (
            rows.filter(status__in=LIVE_BOOKING_STATUSES)
            if upcoming
            else rows.exclude(status__in=LIVE_BOOKING_STATUSES)
        )
        return paginated(request, self, rows, BookingRowSerializer)

    @extend_schema(
        operation_id="shared_trips_bookings_create",
        request=ReserveSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: BookingSerializer},
    )
    def post(self, request: Any) -> Response:
        data = read(ReserveSerializer, request.data)
        people = [bookings.PassengerDetails(**passenger) for passenger in data.pop("passengers")]

        def command() -> tuple[int, dict[str, Any]]:
            booking = bookings.reserve(rider=request.user, passengers=people, **data)
            return http_status.HTTP_201_CREATED, {"id": str(booking.pk)}

        payload = {**data, "passengers": [str(p) for p in people]}
        status, body = run_once(request, "reserve", payload, command)
        return _shown(request, UUID(str(body["id"])), status)


class BookingView(APIView):
    """One booking. The app polls it while a request, a payment or a trip is running."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="shared_trips_bookings_retrieve", responses=BookingSerializer)
    def get(self, request: Any, booking_id: UUID) -> Response:
        return _shown(request, booking_id)


class PayView(APIView):
    """Start paying for held seats, or carry on with the payment already open."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_pay",
        request=PaymentFundingRequestSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: PaymentAttemptSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        data = read(PaymentFundingRequestSerializer, request.data)
        funding = funding_from_validated(data)

        def command() -> tuple[int, dict[str, Any]]:
            attempt = bookings.start_payment(
                rider=request.user, booking_id=booking_id, funding=funding
            )
            return http_status.HTTP_201_CREATED, {"id": str(attempt.pk)}

        status, body = run_once(request, "pay", {**data, "booking_id": str(booking_id)}, command)
        attempt = PaymentAttempt.objects.get(pk=body["id"])
        return Response(PaymentAttemptSerializer(attempt).data, status=status)


class WithdrawView(APIView):
    """Take back a request, or let go of seats that were not paid for."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_withdraw", request=None, responses=BookingSerializer
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        bookings.withdraw(rider=request.user, booking_id=booking_id)
        return _shown(request, booking_id)


class CancelPreviewView(APIView):
    """What giving up some or all seats returns right now."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_cancel_preview",
        parameters=[CancelPreviewQuerySerializer],
        responses=CancelPreviewSerializer,
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        seats = read(CancelPreviewQuerySerializer, request.query_params)["seats"]
        preview = bookings.preview_cancel(_booking(request, booking_id), seats, now=timezone.now())
        return Response(CancelPreviewSerializer(preview).data)


class CancelSeatsView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_cancel",
        request=CancelSeatsSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses=BookingSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        data = read(CancelSeatsSerializer, request.data)

        def command() -> tuple[int, dict[str, Any]]:
            bookings.cancel_seats(rider=request.user, booking_id=booking_id, **data)
            return http_status.HTTP_200_OK, {}

        run_once(request, "cancel_seats", {**data, "booking_id": str(booking_id)}, command)
        return _shown(request, booking_id)


class AcceptChangeView(APIView):
    """The new pickup time or place works for the passenger."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_accept_change",
        request=None,
        responses=BookingSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        bookings.accept_change(rider=request.user, booking_id=booking_id)
        return _shown(request, booking_id)


# Around the trip, shared with the driver's side ------------------------------------------------


def thread(booking: SharedBooking, user: Any) -> Response:
    """The chat. Opening it marks the other person's messages as read."""
    booking.messages.filter(read_at__isnull=True).exclude(sender=user).update(
        read_at=timezone.now()
    )
    return Response(
        MessageThreadSerializer(
            {
                "can_send": care.can_chat(booking),
                "messages": SharedMessage.objects.filter(booking=booking),
            },
            context={"user_id": user.pk},
        ).data
    )


def send(request: Any, booking: SharedBooking) -> Response:
    text = read(MessageCreateSerializer, request.data)["body"]

    def command() -> tuple[int, dict[str, Any]]:
        message = care.send_message(booking=booking, sender=request.user, body=text)
        shown = MessageSerializer(message, context={"user_id": request.user.pk}).data
        return http_status.HTTP_201_CREATED, dict(shown)

    status, body = run_once(request, "message", {"booking": str(booking.pk), "body": text}, command)
    return Response(body, status=status)


class MessagesView(ThrottledWriteMixin, APIView):
    permission_classes = (IsAuthenticated,)
    throttle_scope = "shared_trip_message"

    @extend_schema(
        operation_id="shared_trips_bookings_messages_list", responses=MessageThreadSerializer
    )
    def get(self, request: Any, booking_id: UUID) -> Response:
        return thread(_booking(request, booking_id), request.user)

    @extend_schema(
        operation_id="shared_trips_bookings_messages_create",
        request=MessageCreateSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: MessageSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        return send(request, _booking(request, booking_id))


class RateView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_rate",
        request=RateTripSerializer,
        responses=BookingSerializer,
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        care.rate(
            booking=_booking(request, booking_id),
            side=BookingSide.RIDER,
            **read(RateTripSerializer, request.data),
        )
        return _shown(request, booking_id)


class SosView(APIView):
    """Alert Operations. Never throttled, never refused for a missing location."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_sos",
        request=SosPlaceSerializer,
        responses={201: SosRaisedSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        booking = _booking(request, booking_id)
        sos = care.raise_sos(
            ride_id=booking.ride_id,
            user=request.user,
            booking=booking,
            **read(SosPlaceSerializer, request.data),
        )
        return Response(SosRaisedSerializer(sos).data, status=http_status.HTTP_201_CREATED)


class ReportView(APIView):
    """Tell us about the driver."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_report",
        request=ProblemSerializer,
        responses={201: ProblemReceiptSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        found = care.report(
            booking=_booking(request, booking_id),
            side=BookingSide.RIDER,
            **read(ProblemSerializer, request.data),
        )
        return Response(ProblemReceiptSerializer(found).data, status=http_status.HTTP_201_CREATED)


class DisputeView(APIView):
    """Question a charge, for a day after the trip or a no-show."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="shared_trips_bookings_dispute",
        request=ProblemSerializer,
        responses={201: ProblemReceiptSerializer},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        dispute = care.open_dispute(
            rider=request.user, booking_id=booking_id, **read(ProblemSerializer, request.data)
        )
        return Response(ProblemReceiptSerializer(dispute).data, status=http_status.HTTP_201_CREATED)

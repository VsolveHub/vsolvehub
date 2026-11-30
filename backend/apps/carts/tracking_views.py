"""The public booking status endpoint behind the `/t/<code>` link (`carts.tracking`)."""

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.carts.tracking import VisitStage, tracked_booking
from common.errors.serializers import ApiErrorSerializer


class TrackedVisitSerializer(serializers.Serializer[dict[str, object]]):
    service = serializers.CharField()
    starts_at = serializers.DateTimeField()
    arrival_window_minutes = serializers.IntegerField()
    stage = serializers.ChoiceField(choices=[(stage, stage) for stage in VisitStage.ALL])
    professional_first_name = serializers.CharField(allow_null=True)


class TrackedBookingSerializer(serializers.Serializer[dict[str, object]]):
    """Where a booking stands, for anyone holding its status link.

    Only what the booking's messages already said: never the address, a phone number, the start
    code or what was paid. `booking_group_id` is for the signed-in "Manage booking" link; on its own
    it opens nothing.
    """

    booking_group_id = serializers.UUIDField()
    visits = TrackedVisitSerializer(many=True)


class BookingStatusView(APIView):
    """`GET /track/{code}/`, signed in or not. Unknown and expired codes answer the same 404."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "booking_status_link"

    @extend_schema(
        tags=["Bookings"],
        operation_id="booking_status_link_retrieve",
        responses={
            200: TrackedBookingSerializer,
            404: OpenApiResponse(
                response=ApiErrorSerializer,
                description="No booking has this link, or it ended more than 7 days ago.",
            ),
        },
    )
    def get(self, _request: Request, code: str) -> Response:
        booking = tracked_booking(code)
        if booking is None:
            raise NotFound("This link has expired or is not valid.")
        response = Response(
            TrackedBookingSerializer(
                {
                    "booking_group_id": booking.booking_group_id,
                    "visits": [
                        {
                            "service": visit.service,
                            "starts_at": visit.starts_at,
                            "arrival_window_minutes": visit.arrival_window_minutes,
                            "stage": visit.stage,
                            "professional_first_name": visit.professional_first_name,
                        }
                        for visit in booking.visits
                    ],
                }
            ).data
        )
        # A status changes by the minute and is nobody else's to keep or index.
        response["Cache-Control"] = "no-store"
        response["X-Robots-Tag"] = "noindex, nofollow"
        return response

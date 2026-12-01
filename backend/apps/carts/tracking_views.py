"""The public booking status endpoint behind the `/t/<code>` link (`carts.tracking`)."""

from uuid import UUID

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.carts.tracking import TrackedBooking, VisitStage, tracked_booking
from common.errors.serializers import ApiErrorSerializer


class TrackedQuestionSerializer(serializers.Serializer[dict[str, object]]):
    """A late professional's "can you wait until …?". `answer_by` is when it closes."""

    request_id = serializers.UUIDField()
    arrive_by = serializers.DateTimeField()
    answer_by = serializers.DateTimeField(allow_null=True)


class TrackedVisitSerializer(serializers.Serializer[dict[str, object]]):
    service = serializers.CharField()
    starts_at = serializers.DateTimeField()
    arrival_window_minutes = serializers.IntegerField()
    stage = serializers.ChoiceField(choices=[(stage, stage) for stage in VisitStage.ALL])
    professional_first_name = serializers.CharField(allow_null=True)
    #: The later time the professional said they would come, while they have not arrived.
    arriving_by = serializers.DateTimeField(allow_null=True)
    question = TrackedQuestionSerializer(allow_null=True)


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
        return _status_response(booking)


def _status_response(booking: TrackedBooking) -> Response:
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
                        "arriving_by": visit.arriving_by,
                        "question": (
                            None
                            if visit.question is None
                            else {
                                "request_id": visit.question.request_id,
                                "arrive_by": visit.question.arrive_by,
                                "answer_by": visit.question.answer_by,
                            }
                        ),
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


class BookingStatusAllowMoreTimeView(APIView):
    """`POST /track/{code}/more-time/{request_id}/allow/`: "Yes, I will wait", from the link.

    The one thing the status link can do without signing in (`carts.tracking`). A code and a
    question that do not belong together answer the same 404 as an unknown code; a closed question
    answers 400 with what the Customer can do instead.
    """

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "booking_status_answer"

    @extend_schema(
        tags=["Bookings"],
        operation_id="booking_status_link_allow_more_time",
        request=None,
        responses={
            200: TrackedBookingSerializer,
            400: ApiErrorSerializer,
            404: OpenApiResponse(
                response=ApiErrorSerializer,
                description="No open question with this id on this booking's link.",
            ),
        },
    )
    def post(self, _request: Request, code: str, request_id: UUID) -> Response:
        # Imported here: `apps.fulfilment` imports `apps.carts`, so a module-scope import loops.
        from apps.fulfilment.models import MoreTimeRequest  # noqa: PLC0415
        from apps.fulfilment.more_time import allow_more_time  # noqa: PLC0415

        try:
            allow_more_time(request_id=request_id, tracking_code=code)
        except MoreTimeRequest.DoesNotExist as exc:
            raise NotFound("This link has expired or is not valid.") from exc
        booking = tracked_booking(code)
        if booking is None:
            raise NotFound("This link has expired or is not valid.")
        return _status_response(booking)

"""What the customer and driver apps send and receive. Operations' shapes are in
`ops_serializers`."""

from datetime import timedelta
from typing import Any

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.identity.phone import InvalidPhoneNumberError, normalize_phone_number
from apps.shared_trips import care, selectors
from apps.shared_trips.base import boarding_pin
from apps.shared_trips.bookings import bookable_until
from apps.shared_trips.drivers import PersonStats
from apps.shared_trips.models import (
    ENDED_RIDE_STATUSES,
    LIVE_BOOKING_STATUSES,
    MAX_CAR_SEATS,
    MOVING_RIDE_STATUSES,
    PAID_BOOKING_STATUSES,
    BookingSide,
    BookingStatus,
    DisputeStatus,
    RideStatus,
    SharedBooking,
    SharedCar,
    SharedChange,
    SharedPassenger,
    SharedReport,
    SharedRide,
    SharedStop,
    StopUse,
)
from apps.shared_trips.naming import prefix_components
from apps.shared_trips.planning import Place, StopRequest
from apps.shared_trips.posting import RidePreferences, locked_stop_ids
from apps.shared_trips.rules import (
    RefundWindow,
    live_stops,
    refund_window,
    seats_left,
    seats_taken,
)
from apps.shared_trips.selectors import NEW_PERSON, RideMatch
from apps.shared_trips.trip import earned_paise, no_show_from, start_window

S = serializers.Serializer[Any]
SORTS = ("earliest", "price", "rating", "nearest")
PERIODS = ("today", "week", "month")
REFUND_STEPS = ("STARTED", "SENT", "RECEIVED")
DRIVER_CANCEL_REASONS = ("VEHICLE_PROBLEM", "EMERGENCY", "PLANS_CHANGED", "OTHER")
_CANCEL_TEXT = {
    "VEHICLE_PROBLEM": "Vehicle problem",
    "EMERGENCY": "Personal emergency",
    "PLANS_CHANGED": "Plans changed",
    "OTHER": "Other",
}


def cancel_text(reason: str) -> str:
    return _CANCEL_TEXT[reason]


# Shared parts ---------------------------------------------------------------------------------


class PlaceSerializer(S):
    town = serializers.CharField(max_length=80)
    meeting_point = serializers.CharField(max_length=160)
    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-90, max_value=90, coerce_to_string=False
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-180, max_value=180, coerce_to_string=False
    )

    def of(self, data: dict[str, Any]) -> Place:
        return Place(
            " ".join(data["town"].split()),
            " ".join(data["meeting_point"].split()),
            data["latitude"],
            data["longitude"],
        )


class SharedStopSerializer(serializers.ModelSerializer[SharedStop]):
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()

    class Meta:
        model = SharedStop
        fields = (
            "id",
            "position",
            "town",
            "meeting_point",
            "latitude",
            "longitude",
            "use",
            "planned_at",
            "price_paise",
            "distance_m",
            "arrived_at",
            "left_at",
        )
        read_only_fields = fields


class PersonSerializer(S):
    """Someone on a shared ride, as the other side may see them. Never a phone number."""

    name = serializers.CharField()
    photo_url = serializers.CharField(allow_null=True)
    trips = serializers.IntegerField()
    rating = serializers.FloatField(allow_null=True, help_text="Null until someone rated them.")
    ratings = serializers.IntegerField()


def person(name: str, photo_url: str | None, stats: PersonStats) -> dict[str, Any]:
    return {
        "name": name,
        "photo_url": photo_url,
        "trips": stats.trips,
        "rating": stats.rating,
        "ratings": stats.ratings,
    }


class SharedCarViewSerializer(S):
    name = serializers.CharField()
    colour = serializers.CharField()
    seats = serializers.IntegerField()
    has_ac = serializers.BooleanField()
    photo_url = serializers.CharField(allow_null=True)
    registration = serializers.CharField(
        allow_blank=True, help_text="Empty until the passenger has paid."
    )


def car_view(ride: SharedRide, *, with_plate: bool) -> dict[str, Any]:
    return {
        "name": ride.car_name,
        "colour": ride.car_colour,
        "seats": ride.car_seats,
        "has_ac": ride.has_ac,
        "photo_url": selectors.car_photo_url(ride.driver_id),
        "registration": ride.car_registration if with_plate else "",
    }


class RefundPolicySerializer(S):
    full_refund_hours = serializers.IntegerField()
    no_refund_hours = serializers.IntegerField()
    partial_refund_percent = serializers.IntegerField()


class RefundStateSerializer(S):
    step = serializers.ChoiceField(choices=REFUND_STEPS)
    amount_paise = serializers.IntegerField()
    started_at = serializers.DateTimeField()
    sent_at = serializers.DateTimeField(allow_null=True)
    received_at = serializers.DateTimeField(allow_null=True)
    reference = serializers.CharField()


# Home and search ------------------------------------------------------------------------------


class PopularRouteSerializer(S):
    start = PlaceSerializer()
    end = PlaceSerializer()
    from_paise = serializers.IntegerField(
        allow_null=True, help_text="The lowest fare on sale now. Null when nobody has posted."
    )


class SharedHomeSerializer(S):
    open = serializers.BooleanField(
        help_text="False: shared trips are not open to this person, so show private trips only."
    )
    platform_fee_paise = serializers.IntegerField(allow_null=True)
    book_ahead_days = serializers.IntegerField(allow_null=True)
    max_seats = serializers.IntegerField()
    popular_routes = PopularRouteSerializer(many=True)


class RideSearchQuerySerializer(S):
    from_latitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    from_longitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    to_latitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    to_longitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    date = serializers.DateField()
    seats = serializers.IntegerField(min_value=1, max_value=MAX_CAR_SEATS, default=1)
    women_only = serializers.BooleanField(default=False)
    instant = serializers.BooleanField(default=False)
    large_bags = serializers.BooleanField(default=False)
    pets = serializers.BooleanField(default=False)
    sort = serializers.ChoiceField(choices=SORTS, default="earliest")


class RideMatchSerializer(serializers.Serializer[RideMatch]):
    """One ride for one searcher. Needs `stats` in the context."""

    ride_id = serializers.UUIDField(source="ride.pk")
    start = SharedStopSerializer()
    end = SharedStopSerializer()
    towns_between = serializers.SerializerMethodField()
    trip_from = serializers.SerializerMethodField(help_text="Where the whole ride starts.")
    trip_to = serializers.SerializerMethodField()
    is_part = serializers.BooleanField(help_text="The passenger joins or leaves partway.")
    seat_price_paise = serializers.IntegerField()
    seats_left = serializers.IntegerField()
    pickup_away_m = serializers.IntegerField(allow_null=True)
    instant = serializers.BooleanField(source="ride.instant")
    women_only = serializers.BooleanField(source="ride.women_only")
    smoking = serializers.BooleanField(source="ride.smoking")
    large_bags = serializers.BooleanField(source="ride.large_bags")
    pets = serializers.BooleanField(source="ride.pets")
    platform_fee_paise = serializers.IntegerField(source="ride.rules.platform_fee_paise")
    driver = serializers.SerializerMethodField()
    car = serializers.SerializerMethodField()

    def get_towns_between(self, match: RideMatch) -> list[str]:
        return [stop.town for stop in match.between]

    def get_trip_from(self, match: RideMatch) -> str:
        return match.stops[0].town

    def get_trip_to(self, match: RideMatch) -> str:
        return match.stops[-1].town

    @extend_schema_field(PersonSerializer())
    def get_driver(self, match: RideMatch) -> dict[str, Any]:
        driver = match.ride.driver
        stats = self.context["stats"].get(driver.pk, NEW_PERSON)
        return person(driver.display_name, selectors.driver_photo_url(driver), stats)

    @extend_schema_field(SharedCarViewSerializer())
    def get_car(self, match: RideMatch) -> dict[str, Any]:
        return car_view(match.ride, with_plate=False)


class RideSearchResultSerializer(S):
    rides = RideMatchSerializer(many=True)


class RideViewSerializer(RideMatchSerializer):
    stops = SharedStopSerializer(many=True, help_text="From this passenger's pickup to their drop.")
    status = serializers.ChoiceField(choices=RideStatus.choices, source="ride.status")
    polyline = serializers.CharField(source="ride.route_polyline")
    can_book = serializers.SerializerMethodField()
    policy = RefundPolicySerializer(source="ride.rules")
    reply_minutes = serializers.IntegerField(source="ride.rules.reply_minutes")
    payment_minutes = serializers.IntegerField(source="ride.rules.payment_minutes")
    my_booking_id = serializers.SerializerMethodField(
        help_text="This person's own live booking on the ride, if any."
    )

    def to_representation(self, match: RideMatch) -> dict[str, Any]:
        data = super().to_representation(match)
        data["stops"] = SharedStopSerializer(
            [match.start, *match.between, match.end], many=True
        ).data
        return data

    def get_can_book(self, match: RideMatch) -> bool:
        return match.seats_left > 0 and timezone.now() < bookable_until(match.start)

    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_my_booking_id(self, match: RideMatch) -> str | None:
        user = self.context["request"].user
        for booking in match.ride.bookings.all():
            if booking.rider_id == user.pk and booking.status in LIVE_BOOKING_STATUSES:
                return str(booking.pk)
        return None


class RideViewQuerySerializer(S):
    from_stop = serializers.UUIDField(required=False)
    to_stop = serializers.UUIDField(required=False)


class ReviewSerializer(S):
    name = serializers.CharField(source="booking.rider.full_name")
    stars = serializers.IntegerField()
    comment = serializers.CharField()
    created_at = serializers.DateTimeField()


class DriverProfileSerializer(S):
    driver = PersonSerializer()
    member_since = serializers.DateTimeField()
    car = SharedCarViewSerializer()
    smoking = serializers.BooleanField()
    pets = serializers.BooleanField()
    reviews = ReviewSerializer(many=True)


# Saved routes and alerts ----------------------------------------------------------------------


class RoutePairSerializer(S):
    from_town = serializers.CharField(max_length=80)
    from_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, coerce_to_string=False)
    from_longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, coerce_to_string=False
    )
    to_town = serializers.CharField(max_length=80)
    to_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, coerce_to_string=False)
    to_longitude = serializers.DecimalField(max_digits=9, decimal_places=6, coerce_to_string=False)


class SavedRouteSerializer(RoutePairSerializer):
    id = serializers.UUIDField(read_only=True)


class RideAlertSerializer(RoutePairSerializer):
    id = serializers.UUIDField(read_only=True)
    travel_on = serializers.DateField()
    seats = serializers.IntegerField(min_value=1, max_value=MAX_CAR_SEATS, default=1)
    women_only = serializers.BooleanField(default=False)

    def validate_travel_on(self, value: Any) -> Any:
        today = timezone.localdate()
        if not today <= value <= today + timedelta(days=90):
            raise serializers.ValidationError("Choose a coming date.")
        return value


# Booking --------------------------------------------------------------------------------------


class PassengerSerializer(S):
    name = serializers.CharField(max_length=80)
    is_child = serializers.BooleanField(default=False)
    luggage = serializers.ChoiceField(
        choices=SharedPassenger.Luggage.choices, default=SharedPassenger.Luggage.CABIN
    )


class ReserveSerializer(S):
    ride_id = serializers.UUIDField()
    from_stop_id = serializers.UUIDField()
    to_stop_id = serializers.UUIDField()
    seat_price_paise = serializers.IntegerField(min_value=1, help_text="The fare shown.")
    passengers = PassengerSerializer(  # type: ignore[call-arg]
        many=True, allow_empty=False, max_length=MAX_CAR_SEATS
    )
    women_confirmed = serializers.BooleanField(default=False)
    traveller_phone = serializers.CharField(
        max_length=20, required=False, allow_blank=True, default=""
    )

    def validate_traveller_phone(self, value: str) -> str:
        if not value.strip():
            return ""
        try:
            return normalize_phone_number(value)
        except InvalidPhoneNumberError as exc:
            raise serializers.ValidationError("Enter a 10-digit mobile number.") from exc


class BookingPassengerSerializer(S):
    position = serializers.IntegerField()
    name = serializers.CharField()
    is_child = serializers.BooleanField()
    luggage = serializers.ChoiceField(choices=SharedPassenger.Luggage.choices)
    cancelled = serializers.SerializerMethodField()

    def get_cancelled(self, passenger: SharedPassenger) -> bool:
        return passenger.cancelled_at is not None


class ChangeSerializer(serializers.ModelSerializer[SharedChange]):
    class Meta:
        model = SharedChange
        fields = (
            "id",
            "old_pickup_at",
            "new_pickup_at",
            "old_meeting_point",
            "new_meeting_point",
        )
        read_only_fields = fields


class CarPositionSerializer(S):
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    heading = serializers.FloatField(allow_null=True)
    at = serializers.DateTimeField()


def car_position(ride: SharedRide) -> dict[str, Any] | None:
    if ride.last_latitude is None or ride.last_longitude is None or ride.last_position_at is None:
        return None
    return {
        "latitude": float(ride.last_latitude),
        "longitude": float(ride.last_longitude),
        "heading": ride.last_heading,
        "at": ride.last_position_at,
    }


class BookingDisputeSerializer(S):
    code = serializers.CharField()
    status = serializers.ChoiceField(choices=DisputeStatus.choices)


class BookingRowSerializer(serializers.Serializer[SharedBooking]):
    """A booking in a list."""

    id = serializers.UUIDField()
    code = serializers.CharField()
    status = serializers.ChoiceField(choices=BookingStatus.choices)
    ride_id = serializers.UUIDField()
    ride_status = serializers.ChoiceField(choices=RideStatus.choices, source="ride.status")
    from_town = serializers.CharField(source="from_stop.town")
    to_town = serializers.CharField(source="to_stop.town")
    pickup_at = serializers.DateTimeField(source="from_stop.planned_at")
    seats = serializers.IntegerField()
    paid_paise = serializers.SerializerMethodField(help_text="Money paid, after discounts.")
    driver_name = serializers.CharField(source="ride.driver.display_name")
    car_name = serializers.CharField(source="ride.car_name")
    car_photo_url = serializers.SerializerMethodField()
    has_change = serializers.SerializerMethodField(
        help_text="The driver changed the pickup and it needs an answer."
    )
    refund = serializers.SerializerMethodField()

    def get_car_photo_url(self, booking: SharedBooking) -> str | None:
        return selectors.car_photo_url(booking.ride.driver_id)

    def get_paid_paise(self, booking: SharedBooking) -> int:
        attempt = booking.payment_attempt
        if attempt is None or booking.paid_at is None:
            return 0
        return int(
            attempt.amount_paise - attempt.coupon_discount_paise - attempt.coin_discount_paise
        )

    def get_has_change(self, booking: SharedBooking) -> bool:
        return booking.status == BookingStatus.BOOKED and any(
            change.status == SharedChange.Status.WAITING for change in booking.changes.all()
        )

    @extend_schema_field(RefundStateSerializer(allow_null=True))
    def get_refund(self, booking: SharedBooking) -> dict[str, Any] | None:
        state = selectors.refund_state(booking.payment_attempt)
        return None if state is None else dict(RefundStateSerializer(state).data)


class BookingSerializer(BookingRowSerializer):
    """One booking, with everything its screens show. The app polls it during the trip."""

    server_now = serializers.SerializerMethodField()
    seats_at_start = serializers.IntegerField()
    start = SharedStopSerializer(source="from_stop")
    end = SharedStopSerializer(source="to_stop")
    stops = serializers.SerializerMethodField(help_text="From pickup to drop.")
    passengers = BookingPassengerSerializer(many=True)
    seat_price_paise = serializers.IntegerField()
    platform_fee_paise = serializers.IntegerField()
    tax_paise = serializers.IntegerField()
    coupon_discount_paise = serializers.SerializerMethodField()
    coin_discount_paise = serializers.SerializerMethodField()
    total_paise = serializers.IntegerField()
    kept_fare_paise = serializers.IntegerField()
    reply_by = serializers.DateTimeField(allow_null=True)
    pay_by = serializers.DateTimeField(allow_null=True)
    decline_reason = serializers.CharField()
    boarding_pin = serializers.SerializerMethodField(
        help_text="Shown only between paying and boarding."
    )
    meeting_note = serializers.CharField(source="ride.meeting_note")
    polyline = serializers.CharField(source="ride.route_polyline", help_text="The whole route.")
    driver = serializers.SerializerMethodField()
    car = serializers.SerializerMethodField()
    car_position = serializers.SerializerMethodField()
    current_town = serializers.SerializerMethodField(
        help_text="The town the car is at. Empty while it drives."
    )
    next_town = serializers.SerializerMethodField(help_text="The next stop. Empty when unknown.")
    eta_seconds = serializers.SerializerMethodField(
        help_text="To the pickup, then to the drop. Null when not known; never guessed."
    )
    change = serializers.SerializerMethodField()
    policy = RefundPolicySerializer(source="rules")
    refund_window = serializers.SerializerMethodField()
    cancelled_by = serializers.CharField()
    can_cancel = serializers.SerializerMethodField()
    can_chat = serializers.SerializerMethodField()
    can_dispute = serializers.SerializerMethodField()
    can_rate = serializers.SerializerMethodField()
    dispute = serializers.SerializerMethodField()
    unread_messages = serializers.SerializerMethodField()

    def _paid(self, booking: SharedBooking) -> bool:
        return booking.status in PAID_BOOKING_STATUSES

    def _following(self, booking: SharedBooking) -> bool:
        """The passenger may watch the car: they are waiting for it or in it."""
        return (
            booking.status in (BookingStatus.BOOKED, BookingStatus.ON_BOARD)
            and booking.ride.status in MOVING_RIDE_STATUSES
        )

    def get_server_now(self, _booking: SharedBooking) -> Any:
        return timezone.now()

    get_server_now = extend_schema_field(serializers.DateTimeField())(get_server_now)

    @extend_schema_field(SharedStopSerializer(many=True))
    def get_stops(self, booking: SharedBooking) -> Any:
        first, last = booking.from_stop.position or 0, booking.to_stop.position or 0
        stops = [s for s in live_stops(booking.ride) if first <= (s.position or 0) <= last]
        return SharedStopSerializer(stops, many=True).data

    def get_coupon_discount_paise(self, booking: SharedBooking) -> int:
        attempt = booking.payment_attempt
        return int(attempt.coupon_discount_paise) if attempt else 0

    def get_coin_discount_paise(self, booking: SharedBooking) -> int:
        attempt = booking.payment_attempt
        return int(attempt.coin_discount_paise) if attempt else 0

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_boarding_pin(self, booking: SharedBooking) -> str | None:
        return boarding_pin(booking.pk) if booking.status == BookingStatus.BOOKED else None

    @extend_schema_field(PersonSerializer())
    def get_driver(self, booking: SharedBooking) -> dict[str, Any]:
        driver = booking.ride.driver
        stats = selectors.stats_for_drivers([driver.pk]).get(driver.pk, NEW_PERSON)
        return person(driver.display_name, selectors.driver_photo_url(driver), stats)

    @extend_schema_field(SharedCarViewSerializer())
    def get_car(self, booking: SharedBooking) -> dict[str, Any]:
        return car_view(booking.ride, with_plate=self._paid(booking))

    @extend_schema_field(CarPositionSerializer(allow_null=True))
    def get_car_position(self, booking: SharedBooking) -> dict[str, Any] | None:
        if not self._following(booking):
            return None
        found = car_position(booking.ride)
        return None if found is None else dict(CarPositionSerializer(found).data)

    def get_current_town(self, booking: SharedBooking) -> str:
        ride = booking.ride
        if ride.status != RideStatus.AT_STOP or not self._following(booking):
            return ""
        return live_stops(ride)[ride.current_stop].town

    def get_next_town(self, booking: SharedBooking) -> str:
        ride = booking.ride
        if not self._following(booking):
            return ""
        stops = live_stops(ride)
        index = 0 if ride.status == RideStatus.HEADING else ride.current_stop + 1
        return stops[index].town if index < len(stops) else ""

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_eta_seconds(self, booking: SharedBooking) -> int | None:
        if not self._following(booking):
            return None
        waiting = booking.status == BookingStatus.BOOKED
        target = booking.from_stop if waiting else booking.to_stop
        if target.arrived_at is not None:
            return None
        return selectors.eta_seconds(booking.ride, target)

    @extend_schema_field(ChangeSerializer(allow_null=True))
    def get_change(self, booking: SharedBooking) -> Any:
        if booking.status != BookingStatus.BOOKED:
            return None
        waiting = [c for c in booking.changes.all() if c.status == SharedChange.Status.WAITING]
        return ChangeSerializer(waiting[0]).data if waiting else None

    @extend_schema_field(
        serializers.ChoiceField(choices=[w.value for w in RefundWindow], allow_null=True)
    )
    def get_refund_window(self, booking: SharedBooking) -> str | None:
        if booking.status != BookingStatus.BOOKED:
            return None
        return refund_window(
            booking.rules, pickup_at=booking.from_stop.planned_at, now=timezone.now()
        ).value

    def get_can_cancel(self, booking: SharedBooking) -> bool:
        return booking.status == BookingStatus.BOOKED

    def get_can_chat(self, booking: SharedBooking) -> bool:
        return care.can_chat(booking)

    def get_can_dispute(self, booking: SharedBooking) -> bool:
        return getattr(booking, "dispute", None) is None and care.can_dispute(booking)

    def get_can_rate(self, booking: SharedBooking) -> bool:
        return booking.status == BookingStatus.DROPPED and not any(
            rating.side == BookingSide.RIDER for rating in booking.ratings.all()
        )

    @extend_schema_field(BookingDisputeSerializer(allow_null=True))
    def get_dispute(self, booking: SharedBooking) -> Any:
        dispute = getattr(booking, "dispute", None)
        return None if dispute is None else BookingDisputeSerializer(dispute).data

    def get_unread_messages(self, booking: SharedBooking) -> int:
        return (
            booking.messages.filter(read_at__isnull=True)
            .exclude(sender_id=booking.rider_id)
            .count()
        )


class CancelPreviewQuerySerializer(S):
    seats = serializers.IntegerField(min_value=1, max_value=MAX_CAR_SEATS)


class CancelPreviewSerializer(S):
    window = serializers.ChoiceField(choices=[w.value for w in RefundWindow])
    fare_refund_paise = serializers.IntegerField()
    fee_refunded = serializers.BooleanField()
    refund_paise = serializers.IntegerField()


class CancelSeatsSerializer(S):
    passengers = serializers.ListField(
        child=serializers.IntegerField(min_value=0), allow_empty=False, max_length=MAX_CAR_SEATS
    )
    reason = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")


# Around the trip ------------------------------------------------------------------------------


class MessageSerializer(S):
    id = serializers.UUIDField(read_only=True)
    body = serializers.CharField(max_length=500)
    mine = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField(read_only=True)

    def get_mine(self, message: Any) -> bool:
        return bool(message.sender_id == self.context["user_id"])


class MessageThreadSerializer(S):
    can_send = serializers.BooleanField()
    messages = MessageSerializer(many=True)


class MessageCreateSerializer(S):
    body = serializers.CharField(max_length=500)


class RateTripSerializer(S):
    stars = serializers.IntegerField(min_value=1, max_value=5)
    comment = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class SosPlaceSerializer(S):
    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )


class SosRaisedSerializer(S):
    id = serializers.UUIDField()
    created_at = serializers.DateTimeField()


class ProblemSerializer(S):
    kind = serializers.ChoiceField(choices=SharedReport.Kind.choices)
    details = serializers.CharField(max_length=1000)
    block = serializers.BooleanField(default=False)


class ProblemReceiptSerializer(S):
    code = serializers.CharField()


# The driver's side ----------------------------------------------------------------------------


class DriverCarSerializer(serializers.ModelSerializer[SharedCar]):
    woman_verified = serializers.SerializerMethodField()
    terms_accepted = serializers.SerializerMethodField()

    class Meta:
        model = SharedCar
        fields = (
            "make_model",
            "colour",
            "registration_number",
            "passenger_seats",
            "has_ac",
            "wants_women_only",
            "woman_verified",
            "terms_accepted",
        )
        read_only_fields = fields

    def get_woman_verified(self, car: SharedCar) -> bool:
        return car.woman_verified_at is not None

    def get_terms_accepted(self, car: SharedCar) -> bool:
        return car.terms_accepted_at is not None


class DriverCarWriteSerializer(S):
    make_model = serializers.CharField(max_length=80)
    colour = serializers.CharField(max_length=40)
    registration_number = serializers.RegexField(
        r"^[A-Za-z]{2}[A-Za-z0-9 ]{4,14}$",
        max_length=16,
        error_messages={"invalid": "Enter the number on the plate, like TS09EF3401."},
    )
    passenger_seats = serializers.IntegerField(min_value=1, max_value=MAX_CAR_SEATS)
    has_ac = serializers.BooleanField()
    wants_women_only = serializers.BooleanField(default=False)
    accept_terms = serializers.BooleanField()


class DriverPaperSerializer(S):
    kind = serializers.CharField()
    status = serializers.CharField(
        help_text="MISSING, CHECKING, APPROVED, EXPIRES_SOON, EXPIRED or REJECTED."
    )
    expires_on = serializers.DateField(allow_null=True)
    review_reason = serializers.CharField()


class StopWriteSerializer(PlaceSerializer):
    id = serializers.UUIDField(required=False, allow_null=True)
    use = serializers.ChoiceField(choices=StopUse.choices, default=StopUse.BOTH)
    planned_at = serializers.DateTimeField(required=False, allow_null=True)
    price_paise = serializers.IntegerField(
        min_value=100, required=False, allow_null=True, help_text="Per seat, from the start."
    )


def stop_request(data: dict[str, Any]) -> StopRequest:
    place = PlaceSerializer().of(data)
    price = data.get("price_paise")
    if price is not None and price % 100:
        raise serializers.ValidationError({"price_paise": "Use whole rupees."})
    return StopRequest(
        place=place,
        use=data.get("use") or StopUse.BOTH,
        planned_at=data.get("planned_at"),
        price_paise=price,
        stop_id=str(data["id"]) if data.get("id") else None,
    )


class JourneySerializer(S):
    """The route as the driver has it so far. Empty times and prices come back suggested."""

    start = StopWriteSerializer()
    end = StopWriteSerializer()
    stops = StopWriteSerializer(  # type: ignore[call-arg]
        many=True, required=False, default=list, max_length=10
    )
    departs_at = serializers.DateTimeField()


class JourneyPlanSerializer(JourneySerializer):
    ride_id = serializers.UUIDField(
        required=False,
        allow_null=True,
        help_text="The posted ride being changed, so agreed times and prices are kept.",
    )


class RideWriteSerializer(JourneySerializer):
    seats_offered = serializers.IntegerField(min_value=1, max_value=MAX_CAR_SEATS)
    meeting_note = serializers.CharField(
        max_length=240, required=False, allow_blank=True, default=""
    )
    instant = serializers.BooleanField(default=True)
    women_only = serializers.BooleanField(default=False)
    smoking = serializers.BooleanField(default=False)
    large_bags = serializers.BooleanField(default=True)
    pets = serializers.BooleanField(default=False)


def journey(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "start": stop_request(data["start"]),
        "end": stop_request(data["end"]),
        "stops": [stop_request(stop) for stop in data["stops"]],
        "departs_at": data["departs_at"],
    }


def ride_command(data: dict[str, Any]) -> dict[str, Any]:
    return {
        **journey(data),
        "preferences": RidePreferences(
            **{name: data[name] for name in RidePreferences.__dataclass_fields__}
        ),
    }


class PlannedStopSerializer(S):
    id = serializers.CharField(source="request.stop_id", allow_null=True)
    town = serializers.CharField(source="request.place.town")
    meeting_point = serializers.CharField(source="request.place.meeting_point")
    latitude = serializers.FloatField(source="request.place.latitude")
    longitude = serializers.FloatField(source="request.place.longitude")
    use = serializers.ChoiceField(choices=StopUse.choices, source="request.use")
    planned_at = serializers.DateTimeField()
    price_paise = serializers.IntegerField()
    suggested_paise = serializers.IntegerField()
    maximum_paise = serializers.IntegerField()
    distance_m = serializers.IntegerField()
    detour_m = serializers.IntegerField(help_text="Extra metres this stop adds.")
    detour_s = serializers.IntegerField()


class PlanProblemSerializer(S):
    code = serializers.CharField()
    message = serializers.CharField()


class PlanSerializer(S):
    stops = PlannedStopSerializer(many=True, help_text="Start, stops in road order, end.")
    departs_at = serializers.DateTimeField()
    arrives_at = serializers.DateTimeField()
    distance_m = serializers.IntegerField()
    duration_s = serializers.IntegerField()
    polyline = serializers.CharField()
    detour_warning_m = serializers.IntegerField()
    suggestions = PlaceSerializer(many=True, help_text="Towns on the way that are not stops yet.")
    waiting_people = serializers.IntegerField(help_text="People with an alert for this route.")
    clash = serializers.CharField(
        allow_blank=True, help_text="The driver's other ride at that time, as 'A to B'. Or empty."
    )
    problem = PlanProblemSerializer(
        allow_null=True, help_text="Why this can't be posted yet, or null."
    )


class DriverPassengerSerializer(S):
    """One booking or request, as the driver sees it. Needs `rider_stats` in the context."""

    id = serializers.UUIDField()
    code = serializers.CharField()
    status = serializers.ChoiceField(choices=BookingStatus.choices)
    person = serializers.SerializerMethodField()
    from_stop_id = serializers.UUIDField()
    to_stop_id = serializers.UUIDField()
    from_town = serializers.CharField(source="from_stop.town")
    to_town = serializers.CharField(source="to_stop.town")
    pickup_point = serializers.CharField(source="from_stop.meeting_point")
    drop_point = serializers.CharField(source="to_stop.meeting_point")
    pickup_at = serializers.DateTimeField(source="from_stop.planned_at")
    seats = serializers.IntegerField()
    boarded_seats = serializers.IntegerField(allow_null=True)
    children = serializers.SerializerMethodField()
    large_bags = serializers.SerializerMethodField()
    share_paise = serializers.SerializerMethodField(help_text="What the driver earns from it.")
    seats_left = serializers.SerializerMethodField(
        help_text="Seats free on this part. A request needs `seats` of them."
    )
    reply_by = serializers.DateTimeField(allow_null=True)
    pay_by = serializers.DateTimeField(allow_null=True)
    pin_tries_left = serializers.SerializerMethodField()
    no_show_from = serializers.SerializerMethodField(
        help_text="When a no-show may be marked. Null until the car has arrived."
    )
    rated = serializers.SerializerMethodField()
    unread_messages = serializers.SerializerMethodField()
    payment_failed = serializers.SerializerMethodField(
        help_text="The last try to pay failed. They can try again until `pay_by`."
    )

    @extend_schema_field(PersonSerializer())
    def get_person(self, booking: SharedBooking) -> dict[str, Any]:
        stats = self.context["rider_stats"].get(booking.rider_id, NEW_PERSON)
        return person(booking.rider.full_name, None, stats)

    def _travelling(self, booking: SharedBooking) -> list[SharedPassenger]:
        return [p for p in booking.passengers.all() if p.cancelled_at is None]

    def get_children(self, booking: SharedBooking) -> int:
        return sum(p.is_child for p in self._travelling(booking))

    def get_large_bags(self, booking: SharedBooking) -> int:
        return sum(p.luggage == SharedPassenger.Luggage.LARGE for p in self._travelling(booking))

    def get_share_paise(self, booking: SharedBooking) -> int:
        if booking.status in (BookingStatus.DROPPED, BookingStatus.NO_SHOW, "CANCELLED"):
            return earned_paise(booking)
        return int(booking.seat_price_paise * booking.seats + booking.kept_fare_paise)

    def get_seats_left(self, booking: SharedBooking) -> int:
        left = self.context["seats_left"]
        return min(left[booking.from_stop.position or 0 : booking.to_stop.position or 0], default=0)

    def get_pin_tries_left(self, booking: SharedBooking) -> int:
        return max(0, booking.rules.pin_tries - booking.pin_attempts)

    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_no_show_from(self, booking: SharedBooking) -> Any:
        if booking.status != BookingStatus.BOOKED:
            return None
        return no_show_from(self.context["ride"], booking.from_stop)

    def get_rated(self, booking: SharedBooking) -> bool:
        return booking.pk in self.context["rated"]

    def get_unread_messages(self, booking: SharedBooking) -> int:
        return int(self.context["unread"].get(booking.pk, 0))

    def get_payment_failed(self, booking: SharedBooking) -> bool:
        attempt = booking.payment_attempt
        return (
            booking.status == BookingStatus.TO_PAY
            and attempt is not None
            and attempt.status == "FAILED"
        )


class RideSectionSerializer(S):
    from_town = serializers.CharField()
    to_town = serializers.CharField()
    price_paise = serializers.IntegerField()
    seats_left = serializers.IntegerField()


class DriverRideRowSerializer(serializers.Serializer[SharedRide]):
    id = serializers.UUIDField()
    code = serializers.CharField()
    status = serializers.ChoiceField(choices=RideStatus.choices)
    from_town = serializers.SerializerMethodField()
    to_town = serializers.SerializerMethodField()
    departs_at = serializers.DateTimeField()
    arrives_at = serializers.DateTimeField()
    seats_offered = serializers.IntegerField()
    seats_booked = serializers.SerializerMethodField(help_text="On the fullest part.")
    requests_waiting = serializers.SerializerMethodField()
    earned_paise = serializers.SerializerMethodField(help_text="0 until the trip has ended.")
    can_start = serializers.SerializerMethodField()
    start_opens_at = serializers.SerializerMethodField()
    car_name = serializers.CharField()
    car_photo_url = serializers.SerializerMethodField()
    cancelled_at = serializers.DateTimeField(allow_null=True)

    def get_from_town(self, ride: SharedRide) -> str:
        return live_stops(ride)[0].town

    def get_to_town(self, ride: SharedRide) -> str:
        return live_stops(ride)[-1].town

    def get_seats_booked(self, ride: SharedRide) -> int:
        paid = [b for b in ride.bookings.all() if b.status != BookingStatus.TO_PAY]
        return max(seats_taken(paid, len(live_stops(ride)) - 1), default=0)

    def get_requests_waiting(self, ride: SharedRide) -> int:
        return sum(b.status == BookingStatus.REQUESTED for b in ride.bookings.all())

    def get_earned_paise(self, ride: SharedRide) -> int:
        if ride.status not in ENDED_RIDE_STATUSES:
            return 0
        return sum(earned_paise(booking) for booking in ride.bookings.all())

    def get_can_start(self, ride: SharedRide) -> bool:
        return (
            ride.status == RideStatus.OPEN
            and timezone.now() >= start_window(ride)
            and any(b.status == BookingStatus.BOOKED for b in ride.bookings.all())
        )

    @extend_schema_field(serializers.DateTimeField())
    def get_start_opens_at(self, ride: SharedRide) -> Any:
        return start_window(ride)

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_car_photo_url(self, ride: SharedRide) -> str | None:
        return selectors.car_photo_url(ride.driver_id)


class DriverRideSerializer(DriverRideRowSerializer):
    """One of the driver's rides, with everyone on it. The app polls it during the trip."""

    server_now = serializers.SerializerMethodField()
    car_colour = serializers.CharField()
    car_registration = serializers.CharField()
    car_seats = serializers.IntegerField()
    has_ac = serializers.BooleanField()
    meeting_note = serializers.CharField()
    instant = serializers.BooleanField()
    women_only = serializers.BooleanField()
    smoking = serializers.BooleanField()
    large_bags = serializers.BooleanField()
    pets = serializers.BooleanField()
    distance_m = serializers.IntegerField()
    duration_s = serializers.IntegerField()
    polyline = serializers.CharField(source="route_polyline")
    stops = serializers.SerializerMethodField()
    sections = serializers.SerializerMethodField(help_text="Price and free seats on each part.")
    locked_stop_ids = serializers.SerializerMethodField(
        help_text="Booked stops: their place, price and use can't be taken away."
    )
    is_booked = serializers.SerializerMethodField(
        help_text="Someone has booked or asked, so the route and date are fixed."
    )
    current_stop = serializers.IntegerField(help_text="The stop the car is at, or left last.")
    next_eta_seconds = serializers.SerializerMethodField()
    position = serializers.SerializerMethodField()
    passengers = serializers.SerializerMethodField(help_text="Paid bookings, by pickup.")
    requests = serializers.SerializerMethodField(help_text="Requests and holds not paid yet.")
    cancel_reason = serializers.CharField()
    fare_if_full_paise = serializers.SerializerMethodField()

    def to_representation(self, ride: SharedRide) -> dict[str, Any]:
        bookings = list(ride.bookings.all())
        booking_ids = [booking.pk for booking in bookings]
        self.context.update(
            {
                "ride": ride,
                "seats_left": seats_left(ride, bookings),
                "rider_stats": selectors.stats_for_riders([b.rider_id for b in bookings]),
                "rated": selectors.rated_by_driver(booking_ids),
                "unread": selectors.unread_for_driver(ride, booking_ids),
            }
        )
        return super().to_representation(ride)

    def _rows(self, ride: SharedRide, statuses: Any) -> Any:
        rows = sorted(
            (b for b in ride.bookings.all() if b.status in statuses),
            key=lambda b: (b.from_stop.position or 0, b.created_at),
        )
        return DriverPassengerSerializer(rows, many=True, context=self.context).data

    def get_server_now(self, _ride: SharedRide) -> Any:
        return timezone.now()

    get_server_now = extend_schema_field(serializers.DateTimeField())(get_server_now)

    @extend_schema_field(SharedStopSerializer(many=True))
    def get_stops(self, ride: SharedRide) -> Any:
        return SharedStopSerializer(live_stops(ride), many=True).data

    @extend_schema_field(RideSectionSerializer(many=True))
    def get_sections(self, ride: SharedRide) -> Any:
        stops = live_stops(ride)
        return [
            {
                "from_town": a.town,
                "to_town": b.town,
                "price_paise": b.price_paise - a.price_paise,
                "seats_left": left,
            }
            for a, b, left in zip(stops, stops[1:], self.context["seats_left"], strict=False)
        ]

    def get_locked_stop_ids(self, ride: SharedRide) -> list[str]:
        return sorted(locked_stop_ids(list(ride.bookings.all())))

    def get_is_booked(self, ride: SharedRide) -> bool:
        return any(b.status in LIVE_BOOKING_STATUSES for b in ride.bookings.all())

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_next_eta_seconds(self, ride: SharedRide) -> int | None:
        if ride.status not in (RideStatus.HEADING, RideStatus.ON_ROAD):
            return None
        index = 0 if ride.status == RideStatus.HEADING else ride.current_stop + 1
        return selectors.eta_seconds(ride, live_stops(ride)[index])

    @extend_schema_field(CarPositionSerializer(allow_null=True))
    def get_position(self, ride: SharedRide) -> Any:
        found = car_position(ride)
        return None if found is None else CarPositionSerializer(found).data

    @extend_schema_field(DriverPassengerSerializer(many=True))
    def get_passengers(self, ride: SharedRide) -> Any:
        return self._rows(ride, PAID_BOOKING_STATUSES)

    @extend_schema_field(DriverPassengerSerializer(many=True))
    def get_requests(self, ride: SharedRide) -> Any:
        return self._rows(ride, (BookingStatus.REQUESTED, BookingStatus.TO_PAY))

    def get_fare_if_full_paise(self, ride: SharedRide) -> int:
        return int(live_stops(ride)[-1].price_paise * ride.seats_offered)


class DriverRequestSerializer(DriverPassengerSerializer):
    """A request in the Requests tab, which mixes rides."""

    ride_id = serializers.UUIDField()
    ride_from = serializers.SerializerMethodField()
    ride_to = serializers.SerializerMethodField()

    def to_representation(self, booking: SharedBooking) -> dict[str, Any]:
        ride = booking.ride
        self.context.update(
            {
                "ride": ride,
                "seats_left": seats_left(ride, ride.bookings.all()),
                "rated": set(),
                "unread": {},
            }
        )
        return super().to_representation(booking)

    def get_ride_from(self, booking: SharedBooking) -> str:
        return live_stops(booking.ride)[0].town

    def get_ride_to(self, booking: SharedBooking) -> str:
        return live_stops(booking.ride)[-1].town


class DriverHomeSerializer(S):
    open = serializers.BooleanField()
    is_approved = serializers.BooleanField()
    is_suspended = serializers.BooleanField()
    has_payout_account = serializers.BooleanField()
    person = PersonSerializer()
    car = DriverCarSerializer(allow_null=True)
    papers = DriverPaperSerializer(many=True)
    week_earned_paise = serializers.IntegerField()
    rides_done = serializers.IntegerField()
    live_ride = DriverRideRowSerializer(allow_null=True)
    next_ride = DriverRideRowSerializer(allow_null=True)
    upcoming_rides = serializers.IntegerField()
    requests_waiting = serializers.IntegerField()
    waiting_people = serializers.IntegerField(
        help_text="People with an alert for the next ride's route."
    )
    rules = serializers.SerializerMethodField()

    class RulesSerializer(S):
        book_ahead_days = serializers.IntegerField()
        reply_minutes = serializers.IntegerField()
        payment_minutes = serializers.IntegerField()
        wait_minutes = serializers.IntegerField()
        max_delay_minutes = serializers.IntegerField()
        max_stops = serializers.SerializerMethodField()

        def get_max_stops(self, _rules: Any) -> int:
            return int(settings.SHARED_TRIPS_MAX_STOPS)

    @extend_schema_field(RulesSerializer(allow_null=True))
    def get_rules(self, home: Any) -> Any:
        rules = home["rules"]
        return None if rules is None else self.RulesSerializer(rules).data


class CancelRideSerializer(S):
    reason = serializers.ChoiceField(choices=DRIVER_CANCEL_REASONS)


class DeclineSerializer(S):
    reason = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")


class PositionSerializer(S):
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90)
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-180, max_value=180
    )
    heading = serializers.FloatField(
        min_value=0, max_value=360, required=False, allow_null=True, default=None
    )


class LeaveStopSerializer(S):
    from_stop = serializers.IntegerField(
        min_value=0, help_text="The position of the stop on screen, so a double tap skips nothing."
    )


class BoardSerializer(S):
    pin = serializers.RegexField(r"^[0-9]{4}$", max_length=4)
    seats = serializers.IntegerField(min_value=1, max_value=MAX_CAR_SEATS)


class EarningsPeriodSerializer(S):
    period = serializers.ChoiceField(choices=PERIODS, default="week")


class EarningsBarSerializer(S):
    day = serializers.DateField()
    earned_paise = serializers.IntegerField()


class DriverEarningsSerializer(S):
    earned_paise = serializers.IntegerField()
    paid_paise = serializers.IntegerField()
    rides = serializers.IntegerField()
    passengers = serializers.IntegerField()
    bars = EarningsBarSerializer(many=True)


class TabSerializer(S):
    tab = serializers.ChoiceField(choices=("upcoming", "past"), default="upcoming")


prefix_components(globals())

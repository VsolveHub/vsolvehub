"""What the Operations console sends and receives about shared trips."""

from typing import Any

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.commerce.models import Refund
from apps.shared_trips import ops_selectors, selectors
from apps.shared_trips.access import is_suspended
from apps.shared_trips.models import (
    MAX_PIN_TRIES,
    BookingSide,
    BookingStatus,
    DisputeStatus,
    RideStatus,
    SharedBooking,
    SharedDispute,
    SharedReport,
    SharedRide,
    SharedRouteStop,
    SharedSos,
    SharedSuspension,
    SharedTripRules,
)
from apps.shared_trips.naming import prefix_components
from apps.shared_trips.rules import (
    live_stops,
    maximum_fare_paise,
    seats_taken,
    suggested_fare_paise,
)
from apps.shared_trips.serializers import SharedStopSerializer
from apps.shared_trips.trip import earned_paise

S = serializers.Serializer[Any]
REFUND_STATES = ("SENT", "RECEIVED", "FAILED", "CHECKING")


class OpsContactSerializer(S):
    id = serializers.UUIDField()
    name = serializers.CharField(source="full_name")
    phone_number = serializers.CharField()


# Rides ----------------------------------------------------------------------------------------


def _counted(ride: SharedRide) -> list[SharedBooking]:
    """Bookings that paid and travel, travelled, or missed it."""
    return [
        b
        for b in ride.bookings.all()
        if b.status
        in (
            BookingStatus.BOOKED,
            BookingStatus.ON_BOARD,
            BookingStatus.DROPPED,
            BookingStatus.NO_SHOW,
        )
    ]


class OpsSharedRideRowSerializer(serializers.Serializer[SharedRide]):
    id = serializers.UUIDField()
    code = serializers.CharField()
    status = serializers.ChoiceField(choices=RideStatus.choices)
    from_town = serializers.SerializerMethodField()
    to_town = serializers.SerializerMethodField()
    stops_between = serializers.SerializerMethodField()
    departs_at = serializers.DateTimeField()
    women_only = serializers.BooleanField()
    driver_name = serializers.CharField(source="driver.display_name")
    car_name = serializers.CharField()
    seats_offered = serializers.IntegerField()
    seats_booked = serializers.SerializerMethodField(help_text="On the fullest part.")
    bookings = serializers.SerializerMethodField()
    driver_earns_paise = serializers.SerializerMethodField()

    def get_from_town(self, ride: SharedRide) -> str:
        return live_stops(ride)[0].town

    def get_to_town(self, ride: SharedRide) -> str:
        return live_stops(ride)[-1].town

    def get_stops_between(self, ride: SharedRide) -> int:
        return len(live_stops(ride)) - 2

    def get_seats_booked(self, ride: SharedRide) -> int:
        return max(seats_taken(_counted(ride), len(live_stops(ride)) - 1), default=0)

    def get_bookings(self, ride: SharedRide) -> int:
        return len(_counted(ride))

    def get_driver_earns_paise(self, ride: SharedRide) -> int:
        return sum(
            b.seat_price_paise * b.seats + b.kept_fare_paise
            if b.status in (BookingStatus.BOOKED, BookingStatus.ON_BOARD)
            else earned_paise(b)
            for b in ride.bookings.all()
        )


class OpsSharedPassengerSerializer(S):
    id = serializers.UUIDField()
    code = serializers.CharField()
    status = serializers.ChoiceField(choices=BookingStatus.choices)
    person = OpsContactSerializer(source="rider")
    traveller_phone = serializers.CharField(
        help_text="The traveller's own number when someone booked for them."
    )
    from_town = serializers.CharField(source="from_stop.town")
    to_town = serializers.CharField(source="to_stop.town")
    seats = serializers.IntegerField()
    boarded_seats = serializers.IntegerField(allow_null=True)
    children = serializers.SerializerMethodField()
    fare_paise = serializers.SerializerMethodField()
    platform_fee_paise = serializers.IntegerField()
    refunded = serializers.SerializerMethodField()
    pin_locked = serializers.SerializerMethodField(
        help_text="Too many wrong PINs. Unlock it after checking who the passenger is."
    )

    def get_children(self, booking: SharedBooking) -> int:
        return sum(p.is_child and p.cancelled_at is None for p in booking.passengers.all())

    def get_fare_paise(self, booking: SharedBooking) -> int:
        return int(booking.seat_price_paise * (booking.seats or booking.seats_at_start))

    def get_refunded(self, booking: SharedBooking) -> bool:
        return selectors.refund_state(booking.payment_attempt) is not None

    def get_pin_locked(self, booking: SharedBooking) -> bool:
        return (
            booking.status == BookingStatus.BOOKED
            and booking.pin_attempts >= self.context["pin_tries"]
        )


class OpsSharedEventSerializer(S):
    at = serializers.DateTimeField()
    event = serializers.CharField()
    side = serializers.ChoiceField(choices=BookingSide.choices)
    by = serializers.CharField(source="actor.full_name", allow_null=True, default=None)
    about = serializers.CharField(
        source="booking.rider.full_name",
        allow_null=True,
        default=None,
        help_text="The passenger the change was about. Null for the ride itself.",
    )


class OpsSharedSectionSerializer(S):
    from_town = serializers.CharField()
    to_town = serializers.CharField()
    seats_booked = serializers.IntegerField()


class OpsSharedSosSerializer(S):
    id = serializers.UUIDField()
    ride_id = serializers.UUIDField()
    ride_code = serializers.CharField(source="ride.code")
    ride_status = serializers.ChoiceField(choices=RideStatus.choices, source="ride.status")
    raised_by = OpsContactSerializer()
    by_driver = serializers.SerializerMethodField()
    driver = OpsContactSerializer(source="ride.driver.user")
    latitude = serializers.FloatField(allow_null=True)
    longitude = serializers.FloatField(allow_null=True)
    status = serializers.ChoiceField(choices=SharedSos.Status.choices)
    created_at = serializers.DateTimeField()
    resolved_at = serializers.DateTimeField(allow_null=True)
    resolved_by_name = serializers.CharField(
        source="resolved_by.full_name", allow_null=True, default=None
    )
    resolution_note = serializers.CharField()

    def get_by_driver(self, sos: SharedSos) -> bool:
        return sos.booking_id is None


class OpsSharedRideSerializer(OpsSharedRideRowSerializer):
    arrives_at = serializers.DateTimeField()
    driver = OpsContactSerializer(source="driver.user")
    car_colour = serializers.CharField()
    car_registration = serializers.CharField()
    car_photo_url = serializers.SerializerMethodField()
    instant = serializers.BooleanField()
    pets = serializers.BooleanField()
    smoking = serializers.BooleanField()
    large_bags = serializers.BooleanField()
    meeting_note = serializers.CharField()
    stops = serializers.SerializerMethodField()
    sections = serializers.SerializerMethodField()
    passengers = serializers.SerializerMethodField()
    history = OpsSharedEventSerializer(source="transitions", many=True)
    cancel_reason = serializers.CharField()
    cancelled_by = serializers.SerializerMethodField(
        help_text="DRIVER, OPERATIONS or SYSTEM. Empty unless cancelled."
    )
    open_sos = serializers.SerializerMethodField()
    refund_if_cancelled_paise = serializers.SerializerMethodField(
        help_text="What a force cancel would refund now."
    )

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_car_photo_url(self, ride: SharedRide) -> str | None:
        return selectors.car_photo_url(ride.driver_id)

    @extend_schema_field(SharedStopSerializer(many=True))
    def get_stops(self, ride: SharedRide) -> Any:
        return SharedStopSerializer(live_stops(ride), many=True).data

    @extend_schema_field(OpsSharedSectionSerializer(many=True))
    def get_sections(self, ride: SharedRide) -> Any:
        stops = live_stops(ride)
        taken = seats_taken(_counted(ride), len(stops) - 1)
        return [
            {"from_town": stops[k].town, "to_town": stops[k + 1].town, "seats_booked": n}
            for k, n in enumerate(taken)
        ]

    @extend_schema_field(OpsSharedPassengerSerializer(many=True))
    def get_passengers(self, ride: SharedRide) -> Any:
        paid = [b for b in ride.bookings.all() if b.paid_at is not None]
        paid.sort(key=lambda b: (b.from_stop.position or 0, b.created_at))
        return OpsSharedPassengerSerializer(
            paid, many=True, context={"pin_tries": ride.rules.pin_tries}
        ).data

    def get_cancelled_by(self, ride: SharedRide) -> str:
        if ride.status != RideStatus.CANCELLED:
            return ""
        return next(
            (
                row.side
                for row in ride.transitions.all()
                if row.booking_id is None and row.to_status == RideStatus.CANCELLED
            ),
            "",
        )

    @extend_schema_field(OpsSharedSosSerializer(many=True))
    def get_open_sos(self, ride: SharedRide) -> Any:
        rows = [sos for sos in ride.sos_events.all() if sos.status == SharedSos.Status.OPEN]
        return OpsSharedSosSerializer(rows, many=True).data

    def get_refund_if_cancelled_paise(self, ride: SharedRide) -> int:
        if ride.status in (RideStatus.CANCELLED, RideStatus.COMPLETED):
            return 0
        return ops_selectors.refund_if_cancelled_paise(ride)


class OpsRideFilterSerializer(S):
    leaving_on = serializers.DateField(required=False)
    route = serializers.UUIDField(required=False)


class ReasonSerializer(S):
    reason = serializers.CharField(min_length=4, max_length=240)


class DecisionNoteSerializer(S):
    note = serializers.CharField(min_length=4, max_length=500)


class SosNoteSerializer(S):
    note = serializers.CharField(min_length=4, max_length=2000, help_text="What you did.")


# Disputes, no-shows and refunds ---------------------------------------------------------------


class OpsDisputeRowSerializer(serializers.Serializer[SharedDispute]):
    id = serializers.UUIDField()
    code = serializers.CharField()
    kind = serializers.ChoiceField(choices=SharedReport.Kind.choices)
    status = serializers.ChoiceField(choices=DisputeStatus.choices)
    ride_id = serializers.UUIDField(source="booking.ride_id")
    ride_code = serializers.CharField(source="booking.ride.code")
    passenger_name = serializers.CharField(source="booking.rider.full_name")
    driver_name = serializers.CharField(source="booking.ride.driver.display_name")
    created_at = serializers.DateTimeField()
    refund_paise = serializers.SerializerMethodField(help_text="What refunding would return.")

    def get_refund_paise(self, dispute: SharedDispute) -> int:
        attempt = dispute.booking.payment_attempt
        if attempt is None:
            return 0
        if dispute.status == DisputeStatus.REFUNDED:
            return int(attempt.amount_paise)
        gone = sum(
            r.amount_paise for r in attempt.refunds.all() if r.status != Refund.Status.FAILED
        )
        return int(attempt.amount_paise - gone)


class OpsDisputeFactsSerializer(S):
    """What the records show, so a decision never rests on one side's word."""

    pickup_town = serializers.CharField()
    meeting_point = serializers.CharField()
    planned_at = serializers.DateTimeField()
    arrived_at = serializers.DateTimeField(allow_null=True)
    arrived_distance_m = serializers.IntegerField(allow_null=True)
    waited_minutes = serializers.IntegerField(allow_null=True)
    wait_needed_minutes = serializers.IntegerField()
    boarded_seats = serializers.IntegerField(allow_null=True)
    seats = serializers.IntegerField()
    wrong_pins = serializers.IntegerField()
    messages_from_passenger = serializers.IntegerField()
    messages_from_driver = serializers.IntegerField()
    paid_paise = serializers.IntegerField()


_MINUTE = 60


class OpsDisputeSerializer(OpsDisputeRowSerializer):
    details = serializers.CharField()
    booking_code = serializers.CharField(source="booking.code")
    booking_status = serializers.ChoiceField(choices=BookingStatus.choices, source="booking.status")
    passenger = OpsContactSerializer(source="booking.rider")
    driver = OpsContactSerializer(source="booking.ride.driver.user")
    fare_paise = serializers.SerializerMethodField()
    platform_fee_paise = serializers.IntegerField(source="booking.platform_fee_paise")
    held_paise = serializers.SerializerMethodField(help_text="The driver's money that waits.")
    facts = serializers.SerializerMethodField()
    decided_at = serializers.DateTimeField(allow_null=True)
    decided_by_name = serializers.CharField(
        source="decided_by.full_name", allow_null=True, default=None
    )
    decision_note = serializers.CharField()

    def get_fare_paise(self, dispute: SharedDispute) -> int:
        return dispute.booking.fare_paise

    def get_held_paise(self, dispute: SharedDispute) -> int:
        return ops_selectors.money_held_paise(dispute)

    @extend_schema_field(OpsDisputeFactsSerializer())
    def get_facts(self, dispute: SharedDispute) -> Any:
        booking = dispute.booking
        stop = booking.from_stop
        until = booking.boarded_at or booking.no_show_at or stop.left_at
        waited = (
            max(0, int((until - stop.arrived_at).total_seconds() // _MINUTE))
            if until and stop.arrived_at
            else None
        )
        messages = list(booking.messages.all())
        mine = sum(message.sender_id == booking.rider_id for message in messages)
        attempt = booking.payment_attempt
        return OpsDisputeFactsSerializer(
            {
                "pickup_town": stop.town,
                "meeting_point": stop.meeting_point,
                "planned_at": stop.planned_at,
                "arrived_at": stop.arrived_at,
                "arrived_distance_m": stop.arrived_distance_m,
                "waited_minutes": waited,
                "wait_needed_minutes": booking.ride.rules.wait_minutes,
                "boarded_seats": booking.boarded_seats,
                "seats": booking.seats,
                "wrong_pins": booking.pin_attempts,
                "messages_from_passenger": mine,
                "messages_from_driver": len(messages) - mine,
                "paid_paise": attempt.amount_paise if attempt else 0,
            }
        ).data


class OpsDecideDisputeSerializer(DecisionNoteSerializer):
    refund = serializers.BooleanField(help_text="True refunds everything; false keeps the charge.")


class OpsNoShowSerializer(serializers.Serializer[SharedBooking]):
    id = serializers.UUIDField()
    code = serializers.CharField()
    ride_id = serializers.UUIDField()
    passenger_name = serializers.CharField(source="rider.full_name")
    from_town = serializers.SerializerMethodField(help_text="Where the ride starts.")
    to_town = serializers.SerializerMethodField()
    departs_at = serializers.DateTimeField(source="ride.departs_at")
    driver_name = serializers.CharField(source="ride.driver.display_name")
    dispute_id = serializers.UUIDField(source="dispute.id", allow_null=True, default=None)
    dispute_status = serializers.ChoiceField(
        choices=DisputeStatus.choices, source="dispute.status", allow_null=True, default=None
    )
    driver_paid_paise = serializers.SerializerMethodField()

    def get_from_town(self, booking: SharedBooking) -> str:
        return live_stops(booking.ride)[0].town

    def get_to_town(self, booking: SharedBooking) -> str:
        return live_stops(booking.ride)[-1].town

    def get_driver_paid_paise(self, booking: SharedBooking) -> int:
        dispute = getattr(booking, "dispute", None)
        if dispute is not None and dispute.status == DisputeStatus.REFUNDED:
            return 0
        return earned_paise(booking)


_REFUND_STATE = {
    Refund.Status.SUCCEEDED: "RECEIVED",
    Refund.Status.FAILED: "FAILED",
    Refund.Status.UNDER_REVIEW: "CHECKING",
}


class OpsSharedRefundSerializer(serializers.Serializer[Refund]):
    id = serializers.UUIDField()
    reference = serializers.SerializerMethodField()
    passenger_name = serializers.CharField(source="passenger", allow_null=True)
    booking_code = serializers.CharField(allow_null=True)
    ride_id = serializers.UUIDField(allow_null=True)
    ride_code = serializers.CharField(allow_null=True)
    reason_code = serializers.CharField()
    state = serializers.SerializerMethodField()
    amount_paise = serializers.IntegerField()
    created_at = serializers.DateTimeField()
    can_retry = serializers.SerializerMethodField()

    def get_reference(self, refund: Refund) -> str:
        return selectors.refund_reference(refund.pk)

    @extend_schema_field(serializers.ChoiceField(choices=REFUND_STATES))
    def get_state(self, refund: Refund) -> str:
        return _REFUND_STATE.get(Refund.Status(refund.status), "SENT")

    def get_can_retry(self, refund: Refund) -> bool:
        return (
            refund.status == Refund.Status.FAILED
            and str(refund.pk) not in self.context["sent_again"]
        )


# Reports and blocked people -------------------------------------------------------------------


class OpsReportRowSerializer(serializers.Serializer[SharedReport]):
    id = serializers.UUIDField()
    code = serializers.CharField()
    kind = serializers.ChoiceField(choices=SharedReport.Kind.choices)
    status = serializers.ChoiceField(choices=SharedReport.Status.choices)
    about_name = serializers.CharField(source="about.full_name")
    about_side = serializers.SerializerMethodField(help_text="RIDER or DRIVER.")
    reported_by_name = serializers.CharField(source="reported_by.full_name")
    by_side = serializers.CharField()
    earlier_reports = serializers.IntegerField(source="earlier")
    created_at = serializers.DateTimeField()

    def get_about_side(self, report: SharedReport) -> str:
        return ops_selectors.side_of(report)


class OpsBlockEffectSerializer(S):
    rides = serializers.IntegerField(help_text="Upcoming rides that would be cancelled.")
    bookings = serializers.IntegerField(help_text="Their own bookings that would be cancelled.")
    refund_paise = serializers.IntegerField()
    driving_now = serializers.BooleanField()


class OpsReportSerializer(OpsReportRowSerializer):
    details = serializers.CharField()
    ride_id = serializers.UUIDField(source="booking.ride_id")
    ride_code = serializers.CharField(source="booking.ride.code")
    about = OpsContactSerializer()
    reported_by = OpsContactSerializer()
    is_blocked = serializers.SerializerMethodField()
    block_effect = serializers.SerializerMethodField()
    decided_at = serializers.DateTimeField(allow_null=True)
    decided_by_name = serializers.CharField(
        source="decided_by.full_name", allow_null=True, default=None
    )
    decision_note = serializers.CharField()

    def get_is_blocked(self, report: SharedReport) -> bool:
        return is_suspended(report.about_id)

    @extend_schema_field(OpsBlockEffectSerializer())
    def get_block_effect(self, report: SharedReport) -> Any:
        return OpsBlockEffectSerializer(ops_selectors.block_effect(report.about_id)).data


class OpsDecideReportSerializer(DecisionNoteSerializer):
    outcome = serializers.ChoiceField(choices=("CLOSED", "WARNED"))


class OpsBlockedSerializer(serializers.Serializer[SharedSuspension]):
    id = serializers.UUIDField()
    person = OpsContactSerializer(source="user")
    is_driver = serializers.BooleanField()
    reason = serializers.CharField()
    created_at = serializers.DateTimeField()
    created_by_name = serializers.CharField(source="created_by.full_name")


# Rules and routes -----------------------------------------------------------------------------


class OpsRulesSerializer(serializers.ModelSerializer[SharedTripRules]):
    created_by_name = serializers.CharField(source="created_by.full_name")

    class Meta:
        model = SharedTripRules
        fields = (
            "version",
            "is_active",
            "platform_fee_paise",
            "fare_per_km_paise",
            "max_over_percent",
            "full_refund_hours",
            "no_refund_hours",
            "partial_refund_percent",
            "reply_minutes",
            "payment_minutes",
            "wait_minutes",
            "pin_tries",
            "max_delay_minutes",
            "book_ahead_days",
            "note",
            "created_by_name",
            "created_at",
        )
        read_only_fields = fields


class OpsRulesPageSerializer(S):
    current = OpsRulesSerializer(allow_null=True)
    history = OpsRulesSerializer(many=True)


class OpsRulesWriteSerializer(S):
    """Only what changes; the first version needs every value."""

    base_version = serializers.IntegerField(
        min_value=0, help_text="The version on screen. 0 when there is none yet."
    )
    platform_fee_paise = serializers.IntegerField(min_value=0, max_value=50_000, required=False)
    fare_per_km_paise = serializers.IntegerField(min_value=50, max_value=1_000, required=False)
    max_over_percent = serializers.IntegerField(min_value=0, max_value=100, required=False)
    full_refund_hours = serializers.IntegerField(min_value=1, max_value=168, required=False)
    no_refund_hours = serializers.IntegerField(min_value=0, max_value=167, required=False)
    partial_refund_percent = serializers.IntegerField(min_value=0, max_value=100, required=False)
    reply_minutes = serializers.IntegerField(min_value=5, max_value=120, required=False)
    payment_minutes = serializers.IntegerField(min_value=5, max_value=60, required=False)
    wait_minutes = serializers.IntegerField(min_value=1, max_value=60, required=False)
    pin_tries = serializers.IntegerField(min_value=3, max_value=MAX_PIN_TRIES, required=False)
    max_delay_minutes = serializers.IntegerField(min_value=0, max_value=60, required=False)
    book_ahead_days = serializers.IntegerField(min_value=1, max_value=90, required=False)


class OpsRouteStopSerializer(serializers.ModelSerializer[SharedRouteStop]):
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    suggested_paise = serializers.SerializerMethodField(
        help_text="Per seat from the first town. Null until the rules are saved."
    )
    maximum_paise = serializers.SerializerMethodField()

    class Meta:
        model = SharedRouteStop
        fields = (
            "town",
            "meeting_point",
            "latitude",
            "longitude",
            "km_from_start",
            "suggested_paise",
            "maximum_paise",
        )
        read_only_fields = fields

    def _fare(self, stop: SharedRouteStop, work_out: Any) -> int | None:
        rules = self.context.get("rules")
        if rules is None or stop.km_from_start == 0:
            return None
        return int(work_out(rules, stop.km_from_start * 1000))

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_suggested_paise(self, stop: SharedRouteStop) -> int | None:
        return self._fare(stop, suggested_fare_paise)

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_maximum_paise(self, stop: SharedRouteStop) -> int | None:
        return self._fare(stop, maximum_fare_paise)


class OpsRouteSerializer(S):
    id = serializers.UUIDField()
    road_name = serializers.CharField()
    is_active = serializers.BooleanField()
    stops = OpsRouteStopSerializer(many=True, help_text="Both ends included, in order.")


class OpsRouteStopWriteSerializer(S):
    town = serializers.CharField(max_length=80)
    meeting_point = serializers.CharField(max_length=160)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90)
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-180, max_value=180
    )
    km_from_start = serializers.IntegerField(min_value=0, max_value=2_000)


class OpsRouteWriteSerializer(S):
    road_name = serializers.CharField(max_length=40, allow_blank=True, default="")
    is_active = serializers.BooleanField(default=True)
    stops = OpsRouteStopWriteSerializer(many=True, max_length=20)  # type: ignore[call-arg]


# People ---------------------------------------------------------------------------------------


class OpsCarOwnerSerializer(S):
    """The car and agreement of a car owner, beside their papers in the review."""

    make_model = serializers.CharField()
    colour = serializers.CharField()
    registration_number = serializers.CharField()
    passenger_seats = serializers.IntegerField()
    has_ac = serializers.BooleanField()
    terms_accepted_at = serializers.DateTimeField(allow_null=True)
    wants_women_only = serializers.BooleanField()
    woman_verified_at = serializers.DateTimeField(allow_null=True)


class OpsWomanCheckSerializer(S):
    verified = serializers.BooleanField()


class OpsCountsSerializer(S):
    sos = serializers.IntegerField()
    disputes = serializers.IntegerField()
    reports = serializers.IntegerField()


prefix_components(globals(), word="Ops")

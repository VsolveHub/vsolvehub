import re
from datetime import datetime, timedelta
from decimal import Decimal
from itertools import pairwise
from typing import Any

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.partners.driving_papers import PAPER_STATES, paper_state
from apps.partners.models import PartnerDocument, PartnerProfile
from apps.partners.photos import partner_photo_url
from apps.rides.engine import (
    CAPTAIN_CANCEL_REASONS,
    DELIVERY_PIN_VISIBLE_STATES,
    OTP_VISIBLE_STATES,
    RIDER_CANCEL_REASONS,
    ROUND_TRIP_STEPS,
    parcel_delivery_pin,
    receiver_unavailable_allowed_at,
    ride_otp,
    searching_again,
)
from apps.rides.fares import (
    outstation_billed_km,
    outstation_days,
    rental_included_km,
    track_metres,
)
from apps.rides.models import (
    CARD_FIELDS_BY_KIND,
    KIND_VEHICLE_TYPES,
    OPEN_RIDE_STATES,
    PARCEL_LIMIT_FIELDS,
    RATE_FIELDS,
    RENTAL_HOURS,
    RENTAL_PACKAGE_FIELDS,
    TAXI_RATE_FIELDS,
    ActorKind,
    CaptainDailyFee,
    CaptainDutySession,
    CaptainFeeSlab,
    CaptainPass,
    CaptainPassPlan,
    CaptainVehicle,
    FareQuote,
    ParcelDetails,
    Ride,
    RideKind,
    RideOffer,
    RideRateCard,
    RideSosEvent,
    RideState,
    RideTrackPoint,
    RoundTripStage,
    VehicleType,
)
from apps.rides.selectors import (
    EARNINGS_PERIODS,
    CaptainLive,
    CaptainStatus,
    captain_live,
    captain_rating,
    trip_earned_paise,
)

__all__ = [
    "AvailabilityQuerySerializer",
    "AvailabilitySerializer",
    "CaptainCancelSerializer",
    "CaptainCurrentRideSerializer",
    "CaptainPassPlanSerializer",
    "CaptainPassSerializer",
    "CaptainPositionSerializer",
    "CaptainRideSerializer",
    "CaptainStatusSerializer",
    "CaptainTripSerializer",
    "CaptainVehicleSerializer",
    "CaptainVehicleWriteSerializer",
    "CopiedRateCardSerializer",
    "CopyRateCardsResultSerializer",
    "CopyRateCardsSerializer",
    "CurrentOfferSerializer",
    "DailyFeeSerializer",
    "DutyStatusSerializer",
    "EarningsQuerySerializer",
    "EarningsSerializer",
    "FareQuoteListSerializer",
    "FareQuoteRequestSerializer",
    "FareQuoteSerializer",
    "FeePaymentSerializer",
    "FeeSlabSerializer",
    "FeeSlabsReplaceSerializer",
    "LastDutyEndSerializer",
    "LocationPingSerializer",
    "OperationsCancelSerializer",
    "OpsCaptainSerializer",
    "OpsOfferSerializer",
    "OpsPersonSerializer",
    "OpsRideDetailSerializer",
    "OpsRideRowSerializer",
    "OpsSosSerializer",
    "OpsTransitionSerializer",
    "OpsVehicleTypeSerializer",
    "ParcelContactSerializer",
    "ParcelEndSerializer",
    "ParcelLimitsSerializer",
    "ParcelRequestSerializer",
    "ParcelRulesSerializer",
    "ParcelSerializer",
    "RateCardCreateSerializer",
    "RateCardUpdateSerializer",
    "RatingSerializer",
    "RideCaptainSerializer",
    "RideCreateSerializer",
    "RideDropSerializer",
    "RideHistorySerializer",
    "RideOfferSerializer",
    "RidePlaceSerializer",
    "RideRateCardSerializer",
    "RideRiderSerializer",
    "RideSerializer",
    "RiderCancelSerializer",
    "RiderRideHistorySerializer",
    "RidesAccessSerializer",
    "SosRequestSerializer",
    "SosResolveSerializer",
    "SosSerializer",
    "StartTripSerializer",
]


class CaptainVehicleSerializer(serializers.ModelSerializer[CaptainVehicle]):
    class Meta:
        model = CaptainVehicle
        fields = ("vehicle_type", "registration_number", "make_model", "colour")
        read_only_fields = fields


class CaptainVehicleWriteSerializer(serializers.Serializer[Any]):
    vehicle_type = serializers.ChoiceField(choices=VehicleType.choices)
    registration_number = serializers.CharField(max_length=16)
    make_model = serializers.CharField(max_length=120)
    colour = serializers.CharField(max_length=40)

    def validate_registration_number(self, value: str) -> str:
        if not "".join(value.split()):
            raise serializers.ValidationError("Enter the vehicle registration number.")
        return value


class ParcelPreferenceSerializer(serializers.Serializer[Any]):
    takes_parcels = serializers.BooleanField()


class CaptainPassPlanSerializer(serializers.ModelSerializer[CaptainPassPlan]):
    class Meta:
        model = CaptainPassPlan
        fields = ("id", "code", "name", "price_paise", "duration_hours", "max_trips")
        read_only_fields = fields


class CaptainPassSerializer(serializers.ModelSerializer[CaptainPass]):
    plan = CaptainPassPlanSerializer(read_only=True)
    # A plain string on purpose: these four values are exactly the vendor subscription's, and an
    # enum here makes the schema generator merge and rename that existing enum.
    status = serializers.CharField(
        read_only=True,
        help_text=(
            "PENDING_ACTIVATION, QUEUED (paid; starts when the active pass ends), ACTIVE, "
            "EXPIRED or CANCELLED."
        ),
    )
    payment_attempt_id = serializers.UUIDField(
        read_only=True,
        allow_null=True,
        help_text=(
            "For a paid plan: read GET /payment-attempts/{id}/ for the Razorpay order "
            "and pay it. Null for a free plan, which is active at once."
        ),
    )

    class Meta:
        model = CaptainPass
        fields = (
            "id",
            "plan",
            "status",
            "starts_at",
            "ends_at",
            "payment_attempt_id",
            "created_at",
        )
        read_only_fields = fields


class DailyFeeSerializer(serializers.ModelSerializer[CaptainDailyFee]):
    """One finished day: what it earned and its fee. A `fee_paise` of 0 is a free day."""

    class Meta:
        model = CaptainDailyFee
        fields = ("id", "day", "earned_paise", "fee_paise", "paid_at")
        read_only_fields = fields


class FeeDueSerializer(serializers.Serializer[Any]):
    total_paise = serializers.IntegerField()
    days = DailyFeeSerializer(many=True, help_text="The unpaid days, oldest first.")


class FeePaymentSerializer(serializers.Serializer[Any]):
    payment_attempt_id = serializers.UUIDField(
        source="id",
        help_text="Read GET /payment-attempts/{id}/ for the Razorpay order and pay it.",
    )
    amount_paise = serializers.IntegerField()


#: Razorpay cannot collect less than ₹1.
MIN_FEE_PAISE = 100

SERVER_NOW_HELP = (
    "The server's clock. The app keeps its offset from the phone's clock and sends location "
    "captured_at in server time (brief §5.6)."
)


class DutyStatusSerializer(serializers.Serializer[Any]):
    on_duty = serializers.BooleanField()
    started_at = serializers.DateTimeField(allow_null=True)
    server_now = serializers.DateTimeField(help_text=SERVER_NOW_HELP)

    @staticmethod
    def of(session: CaptainDutySession | None) -> dict[str, Any]:
        return {
            "on_duty": session is not None,
            "started_at": session.started_at if session else None,
            "server_now": timezone.now(),
        }


class LastDutyEndSerializer(serializers.Serializer[Any]):
    reason = serializers.CharField(
        source="end_reason",
        help_text="CAPTAIN_OFF, LOCATION_STALE, PASS_EXPIRED, FEE_DUE, SUSPENDED or OPERATIONS.",
    )
    ended_at = serializers.DateTimeField()


class PaperStateSerializer(serializers.Serializer[Any]):
    """Where one driving paper stands today (`apps.partners.driving_papers`)."""

    kind = serializers.CharField()
    status = serializers.ChoiceField(choices=PAPER_STATES)
    expires_on = serializers.DateField(allow_null=True)
    renewal_checking = serializers.BooleanField(
        help_text="A newer version is being checked while this one still works."
    )
    review_reason = serializers.CharField(help_text="Why the newest version was refused, if so.")


class RoundTripStageSerializer(serializers.Serializer[Any]):
    stage = serializers.ChoiceField(choices=ROUND_TRIP_STEPS)


class CaptainStatusSerializer(serializers.Serializer[CaptainStatus]):
    approval = serializers.CharField(
        help_text="The application status, or NOT_STARTED before a captain application exists."
    )
    is_approved = serializers.BooleanField()
    vehicle = serializers.SerializerMethodField()
    active_pass = serializers.SerializerMethodField()
    on_duty = serializers.BooleanField()
    duty_started_at = serializers.DateTimeField(allow_null=True)
    blocked_reasons = serializers.ListField(
        child=serializers.CharField(),
        help_text=(
            "Why duty cannot start, in display order: suspended or not_approved, "
            "vehicle_missing, fee_due. Empty when the captain can go on duty."
        ),
    )
    fee_due = serializers.SerializerMethodField(
        help_text="The daily fees to pay before going on duty; null when nothing is due."
    )

    @extend_schema_field(FeeDueSerializer(allow_null=True))
    def get_fee_due(self, obj: CaptainStatus) -> dict[str, Any] | None:
        if not obj.fees_due:
            return None
        total = sum(fee.fee_paise for fee in obj.fees_due)
        return dict(FeeDueSerializer({"total_paise": total, "days": obj.fees_due}).data)

    @extend_schema_field(CaptainVehicleSerializer(allow_null=True))
    def get_vehicle(self, obj: CaptainStatus) -> dict[str, Any] | None:
        if obj.vehicle is None:
            return None
        return dict(CaptainVehicleSerializer(obj.vehicle).data)

    takes_parcels = serializers.SerializerMethodField(
        help_text="The Take parcel orders switch. Always false for a cab or with no vehicle."
    )
    queued_pass = serializers.SerializerMethodField()
    server_now = serializers.DateTimeField(help_text=SERVER_NOW_HELP)
    last_duty_end = LastDutyEndSerializer(
        allow_null=True,
        help_text="While off duty: why and when the last duty ended, so the app can explain it.",
    )

    permit = PaperStateSerializer(
        allow_null=True,
        help_text="The commercial permit private outstation trips need: without a valid one the "
        "captain gets no outstation requests. Null for a vehicle that can't take them.",
    )

    def get_takes_parcels(self, obj: CaptainStatus) -> bool:
        vehicle = obj.vehicle
        return (
            vehicle is not None
            and vehicle.vehicle_type != VehicleType.CAB
            and vehicle.takes_parcels
        )

    @extend_schema_field(CaptainPassSerializer(allow_null=True))
    def get_active_pass(self, obj: CaptainStatus) -> dict[str, Any] | None:
        if obj.active_pass is None:
            return None
        return dict(CaptainPassSerializer(obj.active_pass).data)

    @extend_schema_field(CaptainPassSerializer(allow_null=True))
    def get_queued_pass(self, obj: CaptainStatus) -> dict[str, Any] | None:
        if obj.queued_pass is None:
            return None
        return dict(CaptainPassSerializer(obj.queued_pass).data)


class TripPointSerializer(serializers.Serializer[Any]):
    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=Decimal(-90), max_value=Decimal(90)
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=Decimal(-180), max_value=Decimal(180)
    )
    # Not `label`: that name is the serializer field's own display label in DRF.
    address = serializers.CharField(max_length=255, help_text="The address the rider sees.")


class RidesAccessSerializer(serializers.Serializer[Any]):
    open = serializers.BooleanField(
        help_text=(
            "Whether Rides (rides, Pick up & Drop, Rental, Outstation) is open to the caller: "
            "false hides every Rides entry. Before launch only listed testers get true."
        )
    )


class AvailabilityQuerySerializer(serializers.Serializer[Any]):
    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=Decimal(-90), max_value=Decimal(90)
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=Decimal(-180), max_value=Decimal(180)
    )


class ParcelLimitsSerializer(serializers.Serializer[Any]):
    vehicle_type = serializers.ChoiceField(choices=VehicleType.choices)
    max_weight_grams = serializers.IntegerField()
    size_label = serializers.CharField()


class ParcelRulesSerializer(serializers.Serializer[Any]):
    value_cap_paise = serializers.IntegerField()
    prohibited_items = serializers.ListField(child=serializers.CharField())


class RentalPackageSerializer(serializers.Serializer[Any]):
    hours = serializers.IntegerField()
    km = serializers.IntegerField(help_text="The km the package includes.")
    price_paise = serializers.IntegerField()


class RentalAvailabilitySerializer(serializers.Serializer[Any]):
    vehicle_type = serializers.ChoiceField(choices=VehicleType.choices)
    packages = RentalPackageSerializer(
        many=True, help_text="Only the packages offered, shortest first."
    )


class BookAheadSerializer(serializers.Serializer[Any]):
    min_minutes = serializers.IntegerField(help_text="The earliest later pickup, from now.")
    max_days = serializers.IntegerField(help_text="The latest later pickup, in days from now.")
    step_minutes = serializers.IntegerField(help_text="Later pickup times are on these steps.")


class AvailabilitySerializer(serializers.Serializer[Any]):
    vehicle_types = serializers.ListField(
        child=serializers.ChoiceField(choices=VehicleType.choices),
        help_text="Bookable here, cheapest first. Empty: hide the Rides entry.",
    )
    parcel = ParcelLimitsSerializer(
        many=True,
        help_text="Pick up & Drop vehicles bookable here, with limits. Empty: hide the entry.",
    )
    parcel_rules = ParcelRulesSerializer()
    rental = RentalAvailabilitySerializer(
        many=True,
        help_text="Rental vehicles bookable here, cheapest first. Empty: hide the Rental tab.",
    )
    outstation = serializers.ListField(
        child=serializers.ChoiceField(choices=VehicleType.choices),
        help_text="Outstation vehicles bookable here, cheapest first. Empty: hide the tab.",
    )
    book_ahead = BookAheadSerializer()


def check_stops(
    kind: str, stops: list[dict[str, Any]], *, ends: tuple[dict[str, Any], dict[str, Any] | None]
) -> None:
    """Stops are for outstation trips, and no two places in a row may be the same."""
    if not stops:
        return
    if kind != RideKind.OUTSTATION:
        raise serializers.ValidationError({"stops": "Only an outstation trip can have stops."})
    if len(stops) > int(settings.RIDES_OUTSTATION_MAX_STOPS):
        raise serializers.ValidationError(
            {"stops": f"Add up to {settings.RIDES_OUTSTATION_MAX_STOPS} stops."}
        )
    path = [ends[0], *stops, *([ends[1]] if ends[1] else [])]
    for a, b in pairwise((place["latitude"], place["longitude"]) for place in path):
        if a == b:
            raise serializers.ValidationError(
                {"stops": "Two places in a row are the same. Remove one."}
            )


class FareQuoteRequestSerializer(serializers.Serializer[Any]):
    pickup = TripPointSerializer()
    drop = TripPointSerializer(required=False, help_text="Required, except for a rental.")
    stops = TripPointSerializer(
        many=True,
        required=False,
        help_text="Outstation only: places to stop at on the way out, in order. At most 5.",
    )
    kind = serializers.ChoiceField(
        choices=RideKind.choices,
        default=RideKind.RIDE,
        help_text="PARCEL for Pick up & Drop; RENTAL and OUTSTATION for Taxi.",
    )
    rental_hours = serializers.ChoiceField(
        choices=[(hours, f"{hours} h") for hours in RENTAL_HOURS],
        required=False,
        help_text="Rentals only, and required for them.",
    )
    # Optional, not defaulted, so the generated client does not make every caller send it.
    round_trip = serializers.BooleanField(
        required=False, help_text="Outstation only. Default false."
    )
    return_at = serializers.DateTimeField(
        required=False, help_text="Outstation round trips only, and required for them."
    )
    pickup_at = serializers.DateTimeField(
        required=False,
        help_text="Book for later. Empty means now. Not for Pick up & Drop.",
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs.setdefault("round_trip", False)
        kind = attrs["kind"]
        drop = attrs.get("drop")
        stops = attrs.get("stops") or []
        check_stops(kind, stops, ends=(attrs["pickup"], drop))
        if kind == RideKind.RENTAL:
            if drop is not None:
                raise serializers.ValidationError({"drop": "A rental has no drop."})
            if attrs.get("rental_hours") is None:
                raise serializers.ValidationError({"rental_hours": "Choose 2, 4 or 8 hours."})
        else:
            if drop is None:
                raise serializers.ValidationError({"drop": "Choose a drop."})
            pickup = attrs["pickup"]
            if (pickup["latitude"], pickup["longitude"]) == (drop["latitude"], drop["longitude"]):
                raise serializers.ValidationError({"drop": "Choose a drop that isn't your pickup."})
            if attrs.get("rental_hours") is not None:
                raise serializers.ValidationError({"rental_hours": "Only a rental has hours."})
        if kind != RideKind.OUTSTATION:
            if attrs["round_trip"] or attrs.get("return_at") is not None:
                raise serializers.ValidationError(
                    {"round_trip": "Only an outstation trip can be a round trip."}
                )
        elif attrs["round_trip"] and attrs.get("return_at") is None:
            raise serializers.ValidationError({"return_at": "Choose when you come back."})
        elif not attrs["round_trip"] and attrs.get("return_at") is not None:
            raise serializers.ValidationError({"return_at": "A one-way trip has no return time."})
        return attrs


def _toll_estimate(quote: FareQuote) -> int | None:
    """Both ways for a round trip. None when nobody knows; the app then shows no amount."""
    if quote.toll_paise is None:
        return None
    return quote.toll_paise * (2 if quote.round_trip else 1)


class FareQuoteSerializer(serializers.ModelSerializer[FareQuote]):
    stops = TripPointSerializer(many=True, read_only=True, help_text="Outstation stops, in order.")
    toll_estimate_paise = serializers.SerializerMethodField(
        help_text="Outstation only: what tolls usually come to, paid by the rider on the way and "
        "not part of the fare. Null when not known."
    )
    waiting_per_minute_paise = serializers.IntegerField(
        source="rate_card.waiting_per_minute_paise", read_only=True
    )
    free_waiting_minutes = serializers.IntegerField(
        source="rate_card.free_waiting_minutes", read_only=True
    )
    max_weight_grams = serializers.IntegerField(
        source="rate_card.max_parcel_weight_grams",
        read_only=True,
        allow_null=True,
        help_text="Parcel quotes only; null for a ride.",
    )
    size_label = serializers.CharField(
        source="rate_card.parcel_size_label",
        read_only=True,
        help_text="Parcel quotes only; empty for a ride.",
    )
    # Rentals (D10, D11) and outstation trips (D13), worked out from the quote's own rate card
    # version, so they never change after the quote is made. Null for every other kind.
    included_km = serializers.SerializerMethodField(help_text="Rentals only: km in the package.")
    extra_km_paise = serializers.SerializerMethodField(help_text="Rentals only: per extra km.")
    extra_minute_paise = serializers.SerializerMethodField(
        help_text="Rentals only: per extra minute, charged per started minute."
    )
    billed_km = serializers.SerializerMethodField(
        help_text="Outstation only: the km the fixed price is for."
    )
    days = serializers.SerializerMethodField(
        help_text="Outstation round trips only: calendar days, both ends counted."
    )
    min_km_per_day = serializers.SerializerMethodField(
        help_text="Outstation round trips only: the fewest km a day the price counts."
    )

    class Meta:
        model = FareQuote
        fields = (
            "id",
            "kind",
            "max_weight_grams",
            "size_label",
            "vehicle_type",
            "fare_paise",
            "distance_m",
            "duration_s",
            "route_polyline",
            "rental_hours",
            "included_km",
            "extra_km_paise",
            "extra_minute_paise",
            "round_trip",
            "return_at",
            "billed_km",
            "days",
            "min_km_per_day",
            "stops",
            "toll_estimate_paise",
            "free_waiting_minutes",
            "waiting_per_minute_paise",
            "expires_at",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_toll_estimate_paise(self, obj: FareQuote) -> int | None:
        return _toll_estimate(obj)

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_included_km(self, obj: FareQuote) -> int | None:
        return rental_included_km(obj.rental_hours) if obj.rental_hours is not None else None

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_extra_km_paise(self, obj: FareQuote) -> int | None:
        return obj.rate_card.per_km_paise if obj.kind == RideKind.RENTAL else None

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_extra_minute_paise(self, obj: FareQuote) -> int | None:
        return obj.rate_card.per_minute_paise if obj.kind == RideKind.RENTAL else None

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_min_km_per_day(self, obj: FareQuote) -> int | None:
        if obj.kind != RideKind.OUTSTATION or not obj.round_trip:
            return None
        return obj.rate_card.round_trip_min_km_per_day

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_billed_km(self, obj: FareQuote) -> int | None:
        if obj.kind != RideKind.OUTSTATION:
            return None
        return outstation_billed_km(
            obj.rate_card,
            road_metres=obj.distance_m,
            round_trip=obj.round_trip,
            days=self.get_days(obj) or 1,
        )

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_days(self, obj: FareQuote) -> int | None:
        # Counted from the booked pickup time, or from the quote when the trip leaves now.
        if obj.return_at is None:
            return None
        return outstation_days(obj.pickup_at or obj.created_at, obj.return_at)


_MOBILE = re.compile(r"[6-9]\d{9}")


class ParcelEndSerializer(serializers.Serializer[Any]):
    """One end of a parcel: who is there and how to meet them.

    A missing name or phone is a 422 from the booking (`parcel_details_required`), not a 400, so
    the app can send the customer back to the details screen. A malformed phone is a 400.
    """

    name = serializers.CharField(max_length=80, required=False, allow_blank=True)
    phone = serializers.CharField(
        required=False, allow_blank=True, help_text="A 10-digit Indian mobile number, without +91."
    )
    building = serializers.CharField(max_length=120, required=False, allow_blank=True)
    unit = serializers.CharField(max_length=60, required=False, allow_blank=True)
    meet_at = serializers.ChoiceField(choices=ParcelDetails.MeetAt.choices)
    instructions = serializers.CharField(max_length=120, required=False, allow_blank=True)

    def validate_phone(self, value: str) -> str:
        if value and not _MOBILE.fullmatch(value):
            raise serializers.ValidationError("Enter a 10-digit mobile number.")
        return value


class ParcelContactSerializer(serializers.Serializer[Any]):
    """One end of a parcel as the server sends it back: every field is always there."""

    name = serializers.CharField()
    phone = serializers.CharField(help_text="A 10-digit Indian mobile number, without +91.")
    building = serializers.CharField(allow_blank=True)
    unit = serializers.CharField(allow_blank=True)
    meet_at = serializers.ChoiceField(choices=ParcelDetails.MeetAt.choices)
    instructions = serializers.CharField(allow_blank=True)


class ParcelRequestSerializer(serializers.Serializer[Any]):
    mode = serializers.ChoiceField(choices=ParcelDetails.Mode.choices)
    payer = serializers.ChoiceField(choices=ParcelDetails.Payer.choices)
    pin_required = serializers.BooleanField()
    pickup = ParcelEndSerializer()
    drop = ParcelEndSerializer()


class RideCreateSerializer(serializers.Serializer[Any]):
    quote_id = serializers.UUIDField(help_text="One of the rider's quotes from POST rides/quotes/.")
    parcel = ParcelRequestSerializer(
        required=False, help_text="Required when the quote is a Pick up & Drop quote."
    )


class RidePlaceSerializer(serializers.Serializer[Any]):
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    address = serializers.CharField()


class RideDropSerializer(serializers.Serializer[Any]):
    """Where the ride ends. A rental has no destination (D10): its place stays empty."""

    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, allow_null=True)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, allow_null=True)
    address = serializers.CharField(allow_blank=True)


#: While the ride is in these states each side sees the other's phone number (brief §5.4).
PHONE_VISIBLE_STATES = (
    RideState.CAPTAIN_ASSIGNED,
    RideState.CAPTAIN_ARRIVED,
    RideState.IN_TRIP,
)


def _pickup(ride: Ride) -> dict[str, Any]:
    return {
        "latitude": ride.pickup_latitude,
        "longitude": ride.pickup_longitude,
        "address": ride.pickup_label,
    }


def _drop(ride: Ride) -> dict[str, Any]:
    return {
        "latitude": ride.drop_latitude,
        "longitude": ride.drop_longitude,
        "address": ride.drop_label,
    }


class FareLineSerializer(serializers.Serializer[Any]):
    code = serializers.CharField(help_text="FARE, PACKAGE, WAITING, EXTRA_KM or EXTRA_TIME.")
    # Not `label`: DRF reserves that name on every serializer.
    text = serializers.CharField()
    amount_paise = serializers.IntegerField()


class RentalUsageSerializer(serializers.Serializer[Any]):
    hours = serializers.IntegerField()
    included_km = serializers.IntegerField()
    used_minutes = serializers.IntegerField(help_text="Minutes since the start code, so far.")
    used_km = serializers.IntegerField(help_text="Whole km so far, from the GPS track.")
    extra_km_paise = serializers.IntegerField(help_text="Per km after the package.")
    extra_minute_paise = serializers.IntegerField(help_text="Per minute after the package.")


def fare_lines(ride: Ride) -> list[dict[str, Any]]:
    """The bill line by line, from the ride's own fields. Lines add up to the fare plus extras.

    A rental's extras use the rate card the rider was quoted (D11). A parcel's return leg is not a
    line here: it has its own amount on the parcel.
    """
    if ride.kind == RideKind.RENTAL:
        card = ride.quote.rate_card
        package = f"{ride.rental_hours} h package"
        lines = [{"code": "PACKAGE", "text": package, "amount_paise": ride.fare_paise}]
        if ride.extra_km:
            lines.append(
                {
                    "code": "EXTRA_KM",
                    "text": f"{ride.extra_km} extra km",
                    "amount_paise": ride.extra_km * card.per_km_paise,
                }
            )
        if ride.extra_minutes:
            lines.append(
                {
                    "code": "EXTRA_TIME",
                    "text": f"{ride.extra_minutes} extra min",
                    "amount_paise": ride.extra_minutes * card.per_minute_paise,
                }
            )
    else:
        lines = [{"code": "FARE", "text": "Fare", "amount_paise": ride.fare_paise}]
    if ride.waiting_paise:
        lines.append({"code": "WAITING", "text": "Waiting", "amount_paise": ride.waiting_paise})
    return lines


def rental_usage(ride: Ride) -> dict[str, Any] | None:
    """A rental in trip: the time and km used so far, against its package. Else None."""
    if (
        ride.kind != RideKind.RENTAL
        or ride.state != RideState.IN_TRIP
        or ride.started_at is None
        or ride.rental_hours is None
    ):
        return None
    now = timezone.now()
    points = RideTrackPoint.objects.filter(
        ride=ride, captured_at__gte=ride.started_at, captured_at__lte=now
    ).order_by("captured_at", "id")
    return {
        "hours": ride.rental_hours,
        "included_km": rental_included_km(ride.rental_hours),
        "used_minutes": int((now - ride.started_at).total_seconds() // 60),
        "used_km": track_metres(points) // 1000,
        "extra_km_paise": ride.quote.rate_card.per_km_paise,
        "extra_minute_paise": ride.quote.rate_card.per_minute_paise,
    }


def _search_starts_at(ride: Ride) -> datetime | None:
    """A booked trip starts searching this long before pickup (D7). Else None."""
    if ride.state != RideState.BOOKED or ride.pickup_at is None:
        return None
    return ride.pickup_at - timedelta(minutes=int(settings.RIDES_BOOKED_LEAD_MINUTES))


class CaptainPositionSerializer(serializers.Serializer[Any]):
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    heading = serializers.FloatField(allow_null=True)
    captured_at = serializers.DateTimeField()


def _plate_last4(plate: str) -> str:
    """What a rider keeps of a plate once the ride is over (D7)."""
    return plate[-4:]


class RideCaptainSerializer(serializers.Serializer[Any]):
    """Who is coming: what the rider sees once a captain accepts."""

    name = serializers.CharField(source="display_name")
    photo_url = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField(
        help_text="Average stars from riders, to one decimal; null for a new captain."
    )
    phone_number = serializers.SerializerMethodField(
        help_text="Only while the captain is on the way, at the pickup or in the trip."
    )
    vehicle = serializers.SerializerMethodField(
        help_text="The full plate while the ride is live; only its last 4 characters after."
    )
    position = serializers.SerializerMethodField(
        help_text="The captain's last ping while it is fresh; null when the server doesn't know."
    )
    eta_s = serializers.SerializerMethodField(
        help_text="Seconds to the pickup, while the captain is on the way; null if unknown."
    )

    def get_photo_url(self, obj: PartnerProfile) -> str | None:
        return partner_photo_url(obj)

    @extend_schema_field(CaptainVehicleSerializer)
    def get_vehicle(self, obj: PartnerProfile) -> dict[str, Any]:
        ride: Ride = self.context["ride"]
        vehicle = dict(CaptainVehicleSerializer(obj.ride_vehicle).data)
        if ride.state not in OPEN_RIDE_STATES:
            vehicle["registration_number"] = _plate_last4(vehicle["registration_number"])
        return vehicle

    def get_rating(self, obj: PartnerProfile) -> float | None:
        return captain_rating(obj.pk)

    @extend_schema_field(CaptainPositionSerializer(allow_null=True))
    def get_position(self, obj: PartnerProfile) -> dict[str, Any] | None:
        del obj  # the live position comes from the ride, in the context
        live: CaptainLive = self.context["live"]
        return live.position

    def get_eta_s(self, obj: PartnerProfile) -> int | None:
        del obj
        live: CaptainLive = self.context["live"]
        return live.eta_s

    def get_phone_number(self, obj: PartnerProfile) -> str | None:
        ride: Ride = self.context["ride"]
        return str(obj.user.phone_number) if ride.state in PHONE_VISIBLE_STATES else None


class RideRiderSerializer(serializers.Serializer[Any]):
    """Who to pick up: what the captain sees once they accept."""

    name = serializers.CharField(source="full_name")
    phone_number = serializers.SerializerMethodField(
        help_text="Only while the captain is on the way, at the pickup or in the trip."
    )

    def get_phone_number(self, obj: Any) -> str | None:
        ride: Ride = self.context["ride"]
        return str(obj.phone_number) if ride.state in PHONE_VISIBLE_STATES else None


def _trip_billed_km(ride: Ride) -> int | None:
    """The km an outstation trip's fixed price is for; None for any other ride."""
    if ride.kind != RideKind.OUTSTATION:
        return None
    return outstation_billed_km(
        ride.quote.rate_card,
        road_metres=ride.quote.distance_m,
        round_trip=ride.round_trip,
        days=outstation_days(ride.pickup_at or ride.quote.created_at, ride.return_at)
        if ride.return_at is not None
        else 1,
    )


class _RideBaseSerializer(serializers.ModelSerializer[Ride]):
    pickup = serializers.SerializerMethodField()
    drop = serializers.SerializerMethodField()
    route_polyline = serializers.CharField(source="quote.route_polyline", read_only=True)
    emergency_number = serializers.SerializerMethodField(
        help_text="The number the SOS Call button dials. From the server; never hard-coded."
    )
    fare_lines = serializers.SerializerMethodField(
        help_text="The bill, line by line. The lines add up to the final fare, or the quote."
    )
    rental = serializers.SerializerMethodField(
        help_text="A rental in trip: time and km used against its package. Else null."
    )
    stops = TripPointSerializer(
        source="quote.stops",
        many=True,
        read_only=True,
        help_text="Outstation only: stops on the way.",
    )
    toll_estimate_paise = serializers.SerializerMethodField(
        help_text="Outstation only: usual tolls, paid on the way. Null when not known."
    )
    round_trip_stage = serializers.ChoiceField(
        choices=RoundTripStage.choices,
        read_only=True,
        allow_null=True,
        help_text="A round trip in progress: where it has got to. Else null.",
    )
    trip_distance_m = serializers.IntegerField(source="quote.distance_m", read_only=True)
    trip_duration_s = serializers.IntegerField(source="quote.duration_s", read_only=True)
    billed_km = serializers.SerializerMethodField(
        help_text="Outstation only: the km the fixed price is for."
    )

    class Meta:
        model = Ride
        fields: tuple[str, ...] = (
            "id",
            "kind",
            "state",
            "vehicle_type",
            "pickup",
            "drop",
            "route_polyline",
            "fare_paise",
            "waiting_paise",
            "final_fare_paise",
            "payment_method",
            "payment_status",
            "created_at",
            "captain_assigned_at",
            "captain_arrived_at",
            "started_at",
            "completed_at",
            "cancelled_by",
            "cancel_reason",
            "emergency_number",
            "pickup_at",
            "rental_hours",
            "round_trip",
            "return_at",
            "fare_lines",
            "rental",
            "stops",
            "toll_estimate_paise",
            "round_trip_stage",
            "destination_reached_at",
            "return_wait_at",
            "return_started_at",
            "trip_distance_m",
            "trip_duration_s",
            "billed_km",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_toll_estimate_paise(self, obj: Ride) -> int | None:
        return _toll_estimate(obj.quote)

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_billed_km(self, obj: Ride) -> int | None:
        return _trip_billed_km(obj)

    @extend_schema_field(FareLineSerializer(many=True))
    def get_fare_lines(self, obj: Ride) -> list[dict[str, Any]]:
        return fare_lines(obj)

    @extend_schema_field(RentalUsageSerializer(allow_null=True))
    def get_rental(self, obj: Ride) -> dict[str, Any] | None:
        return rental_usage(obj)

    def get_emergency_number(self, obj: Ride) -> str:
        del obj
        return str(settings.RIDES_EMERGENCY_NUMBER)

    @extend_schema_field(RidePlaceSerializer)
    def get_pickup(self, obj: Ride) -> dict[str, Any]:
        return _pickup(obj)

    @extend_schema_field(RideDropSerializer)
    def get_drop(self, obj: Ride) -> dict[str, Any]:
        return _drop(obj)


def _payment_point(parcel: ParcelDetails) -> str:
    """Where the captain collects: at the pickup when the sender pays, else at the drop."""
    return "PICKUP" if parcel.payer == ParcelDetails.Payer.SENDER else "DROP"


def _end(parcel: ParcelDetails, side: str) -> dict[str, Any]:
    return {
        name: getattr(parcel, f"{side}_{name}")
        for name in ("name", "phone", "building", "unit", "meet_at", "instructions")
    }


class _ParcelBaseSerializer(serializers.Serializer[Any]):
    """The parcel fields both sides see. Who sees which contact details differs below."""

    mode = serializers.CharField()
    payer = serializers.CharField()
    pin_required = serializers.BooleanField()
    pickup = serializers.SerializerMethodField()
    drop = serializers.SerializerMethodField()
    payment_point = serializers.SerializerMethodField(
        help_text="PICKUP when the sender pays, DROP when the receiver pays."
    )
    # Each is null until that step happens.
    arrived_at_drop_at = serializers.DateTimeField(allow_null=True)
    delivered_at = serializers.DateTimeField(allow_null=True)
    receiver_unavailable_at = serializers.DateTimeField(allow_null=True)
    returned_at = serializers.DateTimeField(allow_null=True)
    return_fare_paise = serializers.IntegerField(allow_null=True)
    return_payment_status = serializers.CharField(allow_null=True)

    @extend_schema_field(ParcelContactSerializer)
    def get_pickup(self, obj: ParcelDetails) -> dict[str, Any] | None:
        return _end(obj, "pickup")

    @extend_schema_field(ParcelContactSerializer)
    def get_drop(self, obj: ParcelDetails) -> dict[str, Any] | None:
        return _end(obj, "drop")

    def get_payment_point(self, obj: ParcelDetails) -> str:
        return _payment_point(obj)


class ParcelSerializer(_ParcelBaseSerializer):
    """The parcel block on a ride, as the booker sees it."""

    delivery_pin = serializers.SerializerMethodField(
        help_text="The 4-digit PIN for the receiver. Only to the booker, only when PIN "
        "confirmation is on, and only until the parcel is delivered or goes back."
    )

    def get_delivery_pin(self, obj: ParcelDetails) -> str | None:
        if obj.pin_required and obj.ride.state in DELIVERY_PIN_VISIBLE_STATES:
            return parcel_delivery_pin(obj.ride_id)
        return None


class CaptainParcelSerializer(_ParcelBaseSerializer):
    """The parcel block as the captain sees it: both ends' details only while it is open (D20),
    and never the delivery PIN."""

    receiver_unavailable_allowed_at = serializers.SerializerMethodField(
        help_text="When Receiver not available opens (server time); null before arriving at the "
        "drop and once the parcel is no longer at the drop."
    )

    def get_receiver_unavailable_allowed_at(self, obj: ParcelDetails) -> datetime | None:
        if obj.ride.state != RideState.IN_TRIP:
            return None
        return receiver_unavailable_allowed_at(obj.ride, obj)

    @extend_schema_field(ParcelContactSerializer(allow_null=True))
    def get_pickup(self, obj: ParcelDetails) -> dict[str, Any] | None:
        return _end(obj, "pickup") if obj.ride.state in OPEN_RIDE_STATES else None

    @extend_schema_field(ParcelContactSerializer(allow_null=True))
    def get_drop(self, obj: ParcelDetails) -> dict[str, Any] | None:
        return _end(obj, "drop") if obj.ride.state in OPEN_RIDE_STATES else None


class RideSerializer(_RideBaseSerializer):
    """The rider's view of one ride."""

    parcel = serializers.SerializerMethodField(help_text="Pick up & Drop only; null for a ride.")

    captain = serializers.SerializerMethodField()
    otp = serializers.SerializerMethodField(
        help_text="The 4-digit start code the rider tells the captain. Only before the trip starts."
    )
    searching_again = serializers.SerializerMethodField(
        help_text='A captain cancelled and another is being found: say "Finding another captain".'
    )
    my_rating = serializers.SerializerMethodField(
        help_text="The stars the rider gave, or null: ask for a rating while it is null."
    )
    search_starts_at = serializers.SerializerMethodField(
        help_text="A booked trip only: when the search for a captain starts."
    )

    class Meta(_RideBaseSerializer.Meta):
        fields = (
            *_RideBaseSerializer.Meta.fields,
            "parcel",
            "captain",
            "otp",
            "searching_again",
            "my_rating",
            "search_starts_at",
        )
        read_only_fields = fields

    @extend_schema_field(ParcelSerializer(allow_null=True))
    def get_parcel(self, obj: Ride) -> dict[str, Any] | None:
        if obj.kind != RideKind.PARCEL:
            return None
        return dict(ParcelSerializer(obj.parcel).data)

    @extend_schema_field(RideCaptainSerializer(allow_null=True))
    def get_captain(self, obj: Ride) -> dict[str, Any] | None:
        if obj.captain is None or getattr(obj.captain, "ride_vehicle", None) is None:
            # Erasure removes the vehicle's identifying plate; historical rides remain readable.
            return None
        context = {"ride": obj, "live": captain_live(obj)}
        return dict(RideCaptainSerializer(obj.captain, context=context).data)

    def get_my_rating(self, obj: Ride) -> int | None:
        return _my_rating(obj, ActorKind.RIDER)

    def get_search_starts_at(self, obj: Ride) -> datetime | None:
        return _search_starts_at(obj)

    def get_searching_again(self, obj: Ride) -> bool:
        return searching_again(obj)

    def get_otp(self, obj: Ride) -> str | None:
        return ride_otp(obj.id) if obj.state in OTP_VISIBLE_STATES else None


class CaptainRideSerializer(_RideBaseSerializer):
    """The captain's view of the ride they are doing."""

    rider = serializers.SerializerMethodField()
    parcel = serializers.SerializerMethodField(help_text="Pick up & Drop only; null for a ride.")
    my_rating = serializers.SerializerMethodField(
        help_text="The stars the captain gave the rider, or null."
    )
    free_waiting_ends_at = serializers.SerializerMethodField(
        help_text="At the pickup only: when the free waiting minutes are over. Else null."
    )
    waiting_per_minute_paise = serializers.SerializerMethodField(
        help_text="At the pickup only: what each minute after the free ones adds. Else null."
    )

    class Meta(_RideBaseSerializer.Meta):
        fields = (
            *_RideBaseSerializer.Meta.fields,
            "rider",
            "parcel",
            "my_rating",
            "free_waiting_ends_at",
            "waiting_per_minute_paise",
        )
        read_only_fields = fields

    def get_free_waiting_ends_at(self, obj: Ride) -> datetime | None:
        if obj.state != RideState.CAPTAIN_ARRIVED or obj.captain_arrived_at is None:
            return None
        # As `start_trip` charges it: a booked trip's free wait starts at the booked time.
        wait_from = max(obj.captain_arrived_at, obj.pickup_at or obj.captain_arrived_at)
        return wait_from + timedelta(minutes=obj.quote.rate_card.free_waiting_minutes)

    def get_waiting_per_minute_paise(self, obj: Ride) -> int | None:
        if obj.state != RideState.CAPTAIN_ARRIVED:
            return None
        return obj.quote.rate_card.waiting_per_minute_paise

    @extend_schema_field(CaptainParcelSerializer(allow_null=True))
    def get_parcel(self, obj: Ride) -> dict[str, Any] | None:
        if obj.kind != RideKind.PARCEL:
            return None
        return dict(CaptainParcelSerializer(obj.parcel).data)

    def get_my_rating(self, obj: Ride) -> int | None:
        return _my_rating(obj, ActorKind.CAPTAIN)

    @extend_schema_field(RideRiderSerializer)
    def get_rider(self, obj: Ride) -> dict[str, Any]:
        return dict(RideRiderSerializer(obj.rider, context={"ride": obj}).data)


class CaptainCurrentRideSerializer(serializers.Serializer[Any]):
    ride = CaptainRideSerializer(
        allow_null=True,
        help_text="The open ride, else a finished one not yet marked paid; null when neither.",
    )


def _reason_field(choices: tuple[str, ...]) -> serializers.CharField:
    # A plain string checked against the list: a choice field named "reason" would merge with the
    # other "reason" enums in the contract and rename them.
    return serializers.CharField(help_text="One of: " + ", ".join(choices) + ".")


def _check_reason(value: str, choices: tuple[str, ...]) -> str:
    if value not in choices:
        raise serializers.ValidationError("Choose one of: " + ", ".join(choices) + ".")
    return value


class RiderCancelSerializer(serializers.Serializer[Any]):
    reason = _reason_field(RIDER_CANCEL_REASONS)

    def validate_reason(self, value: str) -> str:
        return _check_reason(value, RIDER_CANCEL_REASONS)


class CaptainCancelSerializer(serializers.Serializer[Any]):
    reason = _reason_field(CAPTAIN_CANCEL_REASONS)

    def validate_reason(self, value: str) -> str:
        return _check_reason(value, CAPTAIN_CANCEL_REASONS)


class OperationsCancelSerializer(serializers.Serializer[Any]):
    reason = serializers.CharField(max_length=64, help_text="Why Operations closed the ride.")


class RatingSerializer(serializers.Serializer[Any]):
    stars = serializers.IntegerField(min_value=1, max_value=5)


class SosRequestSerializer(serializers.Serializer[Any]):
    """Where the phone is, if it knows. Both or neither: an SOS is never refused for lack of it."""

    latitude = serializers.DecimalField(
        max_digits=9,
        decimal_places=6,
        min_value=Decimal(-90),
        max_value=Decimal(90),
        required=False,
        allow_null=True,
        default=None,
    )
    longitude = serializers.DecimalField(
        max_digits=9,
        decimal_places=6,
        min_value=Decimal(-180),
        max_value=Decimal(180),
        required=False,
        allow_null=True,
        default=None,
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if (attrs["latitude"] is None) != (attrs["longitude"] is None):
            raise serializers.ValidationError("Send latitude and longitude together.")
        return attrs


class SosSerializer(serializers.Serializer[Any]):
    sos_id = serializers.UUIDField(source="id")
    emergency_number = serializers.SerializerMethodField(
        help_text="Show a Call button for this number. From the server; never hard-coded."
    )

    def get_emergency_number(self, obj: Any) -> str:
        del obj
        return str(settings.RIDES_EMERGENCY_NUMBER)


class RideHistorySerializer(serializers.ModelSerializer[Ride]):
    """One past or current ride in a list, for the rider or the captain."""

    pickup_address = serializers.CharField(source="pickup_label")
    drop_address = serializers.CharField(source="drop_label")
    search_starts_at = serializers.SerializerMethodField(
        help_text="A booked trip only: when the search for a captain starts."
    )

    def get_search_starts_at(self, obj: Ride) -> datetime | None:
        return _search_starts_at(obj)

    class Meta:
        model = Ride
        fields: tuple[str, ...] = (
            "id",
            "kind",
            "state",
            "vehicle_type",
            "pickup_address",
            "drop_address",
            "fare_paise",
            "final_fare_paise",
            "payment_status",
            "created_at",
            "completed_at",
            "cancelled_by",
            "pickup_at",
            "rental_hours",
            "round_trip",
            "return_at",
            "search_starts_at",
        )
        read_only_fields = fields


class HistoryVehicleSerializer(serializers.Serializer[Any]):
    vehicle_type = serializers.CharField()
    make_model = serializers.CharField()
    colour = serializers.CharField()
    plate_last4 = serializers.CharField(help_text="The last 4 characters of the plate.")


class HistoryCaptainSerializer(serializers.Serializer[Any]):
    """The captain on a past ride, for the rider's Activity list."""

    name = serializers.CharField(source="display_name")
    photo_url = serializers.SerializerMethodField()
    vehicle = serializers.SerializerMethodField()

    def get_photo_url(self, obj: PartnerProfile) -> str | None:
        return partner_photo_url(obj)

    @extend_schema_field(HistoryVehicleSerializer)
    def get_vehicle(self, obj: PartnerProfile) -> dict[str, Any]:
        vehicle = obj.ride_vehicle
        return {
            "vehicle_type": vehicle.vehicle_type,
            "make_model": vehicle.make_model,
            "colour": vehicle.colour,
            "plate_last4": _plate_last4(vehicle.registration_number),
        }


class RiderRideHistorySerializer(RideHistorySerializer):
    """The rider's Activity row: the ride, who drove, how far it went and the route."""

    captain = serializers.SerializerMethodField(
        help_text="Null until a captain accepts, and when the captain's details were erased."
    )
    my_rating = serializers.SerializerMethodField(help_text="The stars the rider gave, or null.")
    distance_m = serializers.IntegerField(source="quote.distance_m", read_only=True)
    duration_s = serializers.IntegerField(source="quote.duration_s", read_only=True)
    route_polyline = serializers.CharField(source="quote.route_polyline", read_only=True)

    class Meta(RideHistorySerializer.Meta):
        fields = (
            *RideHistorySerializer.Meta.fields,
            "captain",
            "my_rating",
            "distance_m",
            "duration_s",
            "route_polyline",
        )
        read_only_fields = fields

    @extend_schema_field(HistoryCaptainSerializer(allow_null=True))
    def get_captain(self, obj: Ride) -> dict[str, Any] | None:
        if obj.captain is None or getattr(obj.captain, "ride_vehicle", None) is None:
            return None
        return dict(HistoryCaptainSerializer(obj.captain).data)

    def get_my_rating(self, obj: Ride) -> int | None:
        return _my_rating(obj, ActorKind.RIDER)


class CaptainTripSerializer(RideHistorySerializer):
    """The captain's Trips row: earnings, route, the rider's first name and the rating received."""

    earned_paise = serializers.SerializerMethodField(
        help_text="What this trip adds to the Earnings totals; 0 until it is completed."
    )
    rider_first_name = serializers.SerializerMethodField(
        help_text="First name only; empty when the rider has none."
    )
    rating_received = serializers.SerializerMethodField(
        help_text="The stars the rider gave the captain, or null."
    )
    route_polyline = serializers.CharField(source="quote.route_polyline", read_only=True)

    class Meta(RideHistorySerializer.Meta):
        fields = (
            *RideHistorySerializer.Meta.fields,
            "earned_paise",
            "rider_first_name",
            "rating_received",
            "route_polyline",
        )
        read_only_fields = fields

    def get_earned_paise(self, obj: Ride) -> int:
        return trip_earned_paise(obj)

    def get_rider_first_name(self, obj: Ride) -> str:
        parts = (obj.rider.full_name or "").split()
        return parts[0] if parts else ""

    def get_rating_received(self, obj: Ride) -> int | None:
        return _my_rating(obj, ActorKind.RIDER)


class EarningsQuerySerializer(serializers.Serializer[Any]):
    period = serializers.CharField(help_text="today or week.")

    def validate_period(self, value: str) -> str:
        if value not in EARNINGS_PERIODS:
            raise serializers.ValidationError("Choose today or week.")
        return value


class EarningsSerializer(serializers.Serializer[Any]):
    period = serializers.CharField()
    since = serializers.DateTimeField(help_text="Local midnight today, or Monday for week.")
    rides = serializers.IntegerField(help_text="Completed rides in the period.")
    earned_paise = serializers.IntegerField(help_text="What riders owed for those rides.")
    cash_collected_paise = serializers.IntegerField(
        help_text="The part the captain marked as received."
    )


def _my_rating(ride: Ride, rater_kind: str) -> int | None:
    rating = next((r for r in ride.ratings.all() if r.rater_kind == rater_kind), None)
    return rating.stars if rating else None


class OpsRideRowSerializer(serializers.ModelSerializer[Ride]):
    """One ride in the Operations list."""

    service_area_id = serializers.UUIDField(read_only=True)
    rider_name = serializers.CharField(source="rider.full_name", read_only=True)
    captain_name = serializers.CharField(
        source="captain.display_name", read_only=True, allow_null=True, default=None
    )

    class Meta:
        model = Ride
        fields = (
            "id",
            "kind",
            "state",
            "vehicle_type",
            "service_area_id",
            "rider_name",
            "captain_name",
            "fare_paise",
            "final_fare_paise",
            "payment_status",
            "created_at",
            "cancelled_by",
            "pickup_at",
        )
        read_only_fields = fields


class OpsTransitionSerializer(serializers.Serializer[Any]):
    from_state = serializers.CharField(help_text="Blank for the ride's first row.")
    to_state = serializers.CharField()
    actor_kind = serializers.CharField(help_text="RIDER, CAPTAIN, OPERATIONS or SYSTEM.")
    actor_name = serializers.CharField(source="actor.full_name", allow_null=True, default=None)
    reason = serializers.CharField()
    at = serializers.DateTimeField()


class OpsOfferSerializer(serializers.Serializer[Any]):
    captain_id = serializers.UUIDField()
    captain_name = serializers.CharField(source="captain.display_name")
    round = serializers.IntegerField()
    status = serializers.CharField(help_text="PENDING, ACCEPTED, DECLINED, EXPIRED or WITHDRAWN.")
    pickup_distance_m = serializers.IntegerField()
    offered_at = serializers.DateTimeField()
    expires_at = serializers.DateTimeField()
    responded_at = serializers.DateTimeField(allow_null=True)


class OpsPersonSerializer(serializers.Serializer[Any]):
    name = serializers.CharField()
    phone_number = serializers.CharField()


class OpsParcelSerializer(_ParcelBaseSerializer):
    """The parcel block for Operations: both ends' details, always (D20), and the PIN tries."""

    pin_attempts = serializers.IntegerField(help_text="Wrong delivery PINs so far, out of 5.")


class OpsRideDetailSerializer(_RideBaseSerializer):
    """Everything Operations needs to understand one ride: both people, the history and offers."""

    service_area_id = serializers.UUIDField(read_only=True)
    rider = serializers.SerializerMethodField()
    captain = serializers.SerializerMethodField()
    vehicle = serializers.SerializerMethodField()
    parcel = serializers.SerializerMethodField(help_text="Pick up & Drop only; null for a ride.")
    transitions = OpsTransitionSerializer(many=True, read_only=True)
    offers = OpsOfferSerializer(many=True, read_only=True)
    ratings = serializers.SerializerMethodField()

    class Meta(_RideBaseSerializer.Meta):
        fields = (
            *_RideBaseSerializer.Meta.fields,
            "service_area_id",
            "rider",
            "captain",
            "vehicle",
            "otp_attempts",
            "dispatch_round",
            "no_captain_found_at",
            "parcel",
            "ratings",
            "transitions",
            "offers",
        )
        read_only_fields = fields

    @extend_schema_field(OpsParcelSerializer(allow_null=True))
    def get_parcel(self, obj: Ride) -> dict[str, Any] | None:
        if obj.kind != RideKind.PARCEL:
            return None
        return dict(OpsParcelSerializer(obj.parcel).data)

    @extend_schema_field(OpsPersonSerializer)
    def get_rider(self, obj: Ride) -> dict[str, str]:
        return {"name": obj.rider.full_name, "phone_number": str(obj.rider.phone_number)}

    @extend_schema_field(OpsPersonSerializer(allow_null=True))
    def get_captain(self, obj: Ride) -> dict[str, str] | None:
        if obj.captain is None:
            return None
        return {
            "name": obj.captain.display_name,
            "phone_number": str(obj.captain.user.phone_number),
        }

    @extend_schema_field(CaptainVehicleSerializer(allow_null=True))
    def get_vehicle(self, obj: Ride) -> dict[str, Any] | None:
        vehicle = getattr(obj.captain, "ride_vehicle", None) if obj.captain else None
        return dict(CaptainVehicleSerializer(vehicle).data) if vehicle else None

    @extend_schema_field(serializers.DictField(child=serializers.IntegerField()))
    def get_ratings(self, obj: Ride) -> dict[str, int]:
        """Stars by who gave them: `RIDER` (for the captain) and `CAPTAIN` (for the rider)."""
        return {rating.rater_kind: rating.stars for rating in obj.ratings.all()}


class OpsCaptainSerializer(serializers.Serializer[Any]):
    """One captain in the Operations list."""

    partner_id = serializers.UUIDField(source="id")
    name = serializers.CharField(source="display_name")
    phone_number = serializers.CharField(source="user.phone_number")
    approval = serializers.CharField(help_text="The captain application's status.")
    vehicle = CaptainVehicleSerializer(source="ride_vehicle", allow_null=True, default=None)
    fee_due_paise = serializers.IntegerField(
        default=0, help_text="Daily fees this captain still has to pay; 0 when none."
    )
    on_duty = serializers.BooleanField()
    rides_completed = serializers.IntegerField(allow_null=True, default=0)
    rating = serializers.FloatField(
        allow_null=True, help_text="Average stars from riders; null before any rating."
    )
    cancels = serializers.IntegerField(
        allow_null=True, default=0, help_text="Rides this captain accepted and then cancelled."
    )

    permit = serializers.SerializerMethodField(
        help_text="The commercial permit, or null for a vehicle that can't take outstation trips."
    )

    @extend_schema_field(PaperStateSerializer(allow_null=True))
    def get_permit(self, obj: PartnerProfile) -> dict[str, Any] | None:
        vehicle = getattr(obj, "ride_vehicle", None)
        if vehicle is None or vehicle.vehicle_type not in KIND_VEHICLE_TYPES[RideKind.OUTSTATION]:
            return None
        return dict(
            PaperStateSerializer(paper_state(obj, PartnerDocument.Kind.COMMERCIAL_PERMIT)).data
        )

    def to_representation(self, instance: Any) -> dict[str, Any]:
        data = dict(super().to_representation(instance))
        data["rides_completed"] = data["rides_completed"] or 0
        data["cancels"] = data["cancels"] or 0
        data["fee_due_paise"] = data["fee_due_paise"] or 0
        if data["rating"] is not None:
            data["rating"] = round(float(data["rating"]), 2)
        return data


class OpsVehicleTypeSerializer(serializers.Serializer[Any]):
    vehicle_type = serializers.ChoiceField(choices=VehicleType.choices)


class OpsSosSerializer(serializers.ModelSerializer[RideSosEvent]):
    """One SOS in the Operations queue."""

    ride_id = serializers.UUIDField(read_only=True)
    ride_state = serializers.CharField(source="ride.state", read_only=True)
    raised_by_name = serializers.CharField(source="raised_by.full_name", read_only=True)
    raised_by_phone = serializers.CharField(source="raised_by.phone_number", read_only=True)
    raised_by_kind = serializers.SerializerMethodField(help_text="rider or captain.")
    status = serializers.CharField(read_only=True, help_text="OPEN or RESOLVED.")
    resolved_by_name = serializers.CharField(
        source="resolved_by.full_name", read_only=True, allow_null=True, default=None
    )

    class Meta:
        model = RideSosEvent
        fields = (
            "id",
            "ride_id",
            "ride_state",
            "raised_by_name",
            "raised_by_phone",
            "raised_by_kind",
            "latitude",
            "longitude",
            "status",
            "created_at",
            "resolved_at",
            "resolved_by_name",
            "resolution_note",
        )
        read_only_fields = fields

    def get_raised_by_kind(self, obj: RideSosEvent) -> str:
        return "rider" if obj.raised_by_id == obj.ride.rider_id else "captain"


class SosResolveSerializer(serializers.Serializer[Any]):
    resolution_note = serializers.CharField(max_length=2000, help_text="What Operations did.")


class StartTripSerializer(serializers.Serializer[Any]):
    otp = serializers.RegexField(r"\A[0-9]{4}\Z", help_text="The rider's 4-digit start code.")


class DeliverParcelSerializer(serializers.Serializer[Any]):
    pin = serializers.RegexField(
        r"\A[0-9]{4}\Z",
        required=False,
        help_text="The receiver's 4-digit delivery PIN. Required only when PIN confirmation is on.",
    )


class ParcelOfferSerializer(serializers.Serializer[Any]):
    """What a captain sees of a parcel before accepting it. No names or phones yet (D20)."""

    pickup_meet_at = serializers.ChoiceField(choices=ParcelDetails.MeetAt.choices)
    drop_meet_at = serializers.ChoiceField(choices=ParcelDetails.MeetAt.choices)
    payment_point = serializers.CharField(help_text="PICKUP or DROP: where to collect the money.")


class RideOfferSerializer(serializers.ModelSerializer[RideOffer]):
    """A ride request on the captain's screen, with the server's deadline."""

    ride_id = serializers.UUIDField(read_only=True)
    kind = serializers.CharField(source="ride.kind", read_only=True)
    vehicle_type = serializers.CharField(source="ride.vehicle_type", read_only=True)
    pickup = serializers.SerializerMethodField()
    drop = serializers.SerializerMethodField()
    parcel = serializers.SerializerMethodField(
        help_text="Pick up & Drop only: how to meet at each end and where the money is collected."
    )
    fare_paise = serializers.IntegerField(source="ride.fare_paise", read_only=True)
    trip_distance_m = serializers.IntegerField(source="ride.quote.distance_m", read_only=True)
    trip_duration_s = serializers.IntegerField(source="ride.quote.duration_s", read_only=True)
    pickup_at = serializers.DateTimeField(source="ride.pickup_at", read_only=True, allow_null=True)
    rental_hours = serializers.IntegerField(
        source="ride.rental_hours", read_only=True, allow_null=True
    )
    round_trip = serializers.BooleanField(source="ride.round_trip", read_only=True)
    return_at = serializers.DateTimeField(source="ride.return_at", read_only=True, allow_null=True)
    stops = TripPointSerializer(source="ride.quote.stops", many=True, read_only=True)
    billed_km = serializers.SerializerMethodField(
        help_text="Outstation only: the km the fixed price is for."
    )

    class Meta:
        model = RideOffer
        fields = (
            "id",
            "ride_id",
            "kind",
            "vehicle_type",
            "pickup",
            "drop",
            "parcel",
            "pickup_distance_m",
            "fare_paise",
            "trip_distance_m",
            "trip_duration_s",
            "pickup_at",
            "rental_hours",
            "round_trip",
            "return_at",
            "stops",
            "billed_km",
            "offered_at",
            "expires_at",
        )
        read_only_fields = fields

    @extend_schema_field(RidePlaceSerializer)
    def get_pickup(self, obj: RideOffer) -> dict[str, Any]:
        return _pickup(obj.ride)

    @extend_schema_field(RideDropSerializer)
    def get_drop(self, obj: RideOffer) -> dict[str, Any]:
        return _drop(obj.ride)

    def get_billed_km(self, obj: RideOffer) -> int | None:
        return _trip_billed_km(obj.ride)

    @extend_schema_field(ParcelOfferSerializer(allow_null=True))
    def get_parcel(self, obj: RideOffer) -> dict[str, Any] | None:
        if obj.ride.kind != RideKind.PARCEL:
            return None
        parcel = obj.ride.parcel
        return {
            "pickup_meet_at": parcel.pickup_meet_at,
            "drop_meet_at": parcel.drop_meet_at,
            "payment_point": _payment_point(parcel),
        }


class CurrentOfferSerializer(serializers.Serializer[Any]):
    offer = RideOfferSerializer(allow_null=True)
    server_now = serializers.DateTimeField(
        help_text="The server's clock, so the countdown is right even if the phone's clock is off."
    )


def _six_places(value: float) -> Decimal:
    return Decimal(str(round(value, 6)))


class LocationPingSerializer(serializers.Serializer[Any]):
    """One GPS reading. Phones send plain numbers; they are kept to 6 decimal places (~0.1 m)."""

    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)
    accuracy_m = serializers.FloatField(help_text="Metres; must be above 0.")
    heading = serializers.FloatField(
        min_value=0, max_value=360, required=False, allow_null=True, default=None
    )
    captured_at = serializers.DateTimeField(help_text="When the phone took the reading.")

    def validate_accuracy_m(self, value: float) -> int:
        if value <= 0:
            raise serializers.ValidationError("Accuracy must be above 0.")
        return max(1, round(value))

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs["latitude"] = _six_places(attrs["latitude"])
        attrs["longitude"] = _six_places(attrs["longitude"])
        return attrs


class CopyRateCardsSerializer(serializers.Serializer[Any]):
    source_area_id = serializers.UUIDField()
    target_area_ids = serializers.ListField(
        child=serializers.UUIDField(), min_length=1, max_length=50, allow_empty=False
    )
    confirm = serializers.BooleanField(
        default=False, help_text="False: only say what would be created. True: create them."
    )


class CopiedRateCardSerializer(serializers.Serializer[Any]):
    service_area_id = serializers.UUIDField()
    service_area_name = serializers.CharField()
    vehicle_type = serializers.CharField()
    kind = serializers.CharField()
    outcome = serializers.ChoiceField(choices=["will_create", "created", "exists"])


class CopyRateCardsResultSerializer(serializers.Serializer[Any]):
    confirmed = serializers.BooleanField()
    created = serializers.IntegerField(help_text="Cards created (or that would be, in a preview).")
    skipped = serializers.IntegerField(help_text="Cards already active in the target: untouched.")
    cards = CopiedRateCardSerializer(many=True)


class RideRateCardSerializer(serializers.ModelSerializer[RideRateCard]):
    service_area_id = serializers.UUIDField(read_only=True)
    service_area_name = serializers.CharField(source="service_area.name", read_only=True)

    class Meta:
        model = RideRateCard
        fields = (
            "id",
            "service_area_id",
            "service_area_name",
            "vehicle_type",
            "kind",
            *RATE_FIELDS,
            *PARCEL_LIMIT_FIELDS,
            *TAXI_RATE_FIELDS,
            "is_active",
            "version",
            "created_at",
        )
        read_only_fields = fields


def _amount(*, required: bool) -> serializers.IntegerField:
    """Paise, metres or minutes: a whole number, never negative."""
    return serializers.IntegerField(min_value=0, required=required)


def _weight() -> serializers.IntegerField:
    return serializers.IntegerField(
        min_value=1,
        required=False,
        help_text="Pick up & Drop cards only: the heaviest item, in grams.",
    )


def _size_label() -> serializers.CharField:
    return serializers.CharField(
        max_length=40,
        required=False,
        help_text="Pick up & Drop cards only, such as '40 x 30 x 20 cm'.",
    )


class RateCardCreateSerializer(serializers.Serializer[Any]):
    service_area_id = serializers.UUIDField()
    vehicle_type = serializers.ChoiceField(choices=VehicleType.choices)
    kind = serializers.ChoiceField(choices=RideKind.choices, default=RideKind.RIDE)
    max_parcel_weight_grams = _weight()
    parcel_size_label = _size_label()
    base_fare_paise = _amount(required=False)
    included_distance_m = _amount(required=False)
    per_km_paise = _amount(required=False)
    per_minute_paise = _amount(required=False)
    minimum_fare_paise = _amount(required=False)
    free_waiting_minutes = _amount(required=False)
    waiting_per_minute_paise = _amount(required=False)
    rental_2h_paise = _amount(required=False)
    rental_4h_paise = _amount(required=False)
    rental_8h_paise = _amount(required=False)
    round_trip_per_km_paise = _amount(required=False)
    round_trip_min_km_per_day = _amount(required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """Each kind sends its own fields only (Taxi brief §4.1); the server sets the rest to 0."""
        kind = attrs["kind"]
        own = CARD_FIELDS_BY_KIND[kind]
        sent = [
            name
            for name in (*RATE_FIELDS, *PARCEL_LIMIT_FIELDS, *TAXI_RATE_FIELDS)
            if name in attrs
        ]
        foreign = [name for name in sent if name not in own]
        if foreign:
            raise serializers.ValidationError(
                {
                    name: "Only a Pick up & Drop card has limits."
                    if name in PARCEL_LIMIT_FIELDS
                    else "This kind of card doesn't use this."
                    for name in foreign
                }
            )
        if kind == RideKind.PARCEL and attrs["vehicle_type"] not in (
            VehicleType.BIKE,
            VehicleType.AUTO,
        ):
            raise serializers.ValidationError({"vehicle_type": "Pick up & Drop is bike and auto."})
        missing = [name for name in own if name not in attrs and name not in RENTAL_PACKAGE_FIELDS]
        if missing:
            raise serializers.ValidationError(
                {
                    name: "A Pick up & Drop card needs this."
                    if name in PARCEL_LIMIT_FIELDS
                    else "This field is required."
                    for name in missing
                }
            )
        if kind == RideKind.RENTAL and not any(name in attrs for name in RENTAL_PACKAGE_FIELDS):
            raise serializers.ValidationError(
                {"rental_2h_paise": "Set the price of at least one package."}
            )
        for name in RATE_FIELDS:
            attrs.setdefault(name, 0)
        return attrs


class RateCardUpdateSerializer(serializers.Serializer[Any]):
    """Change prices (a new version), or send only `is_active: false` to switch the vehicle off."""

    is_active = serializers.BooleanField(required=False)
    base_fare_paise = _amount(required=False)
    included_distance_m = _amount(required=False)
    per_km_paise = _amount(required=False)
    per_minute_paise = _amount(required=False)
    minimum_fare_paise = _amount(required=False)
    free_waiting_minutes = _amount(required=False)
    waiting_per_minute_paise = _amount(required=False)
    max_parcel_weight_grams = _weight()
    parcel_size_label = _size_label()
    rental_2h_paise = _amount(required=False)
    rental_4h_paise = _amount(required=False)
    rental_8h_paise = _amount(required=False)
    round_trip_per_km_paise = _amount(required=False)
    round_trip_min_km_per_day = _amount(required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        price_fields = (*RATE_FIELDS, *PARCEL_LIMIT_FIELDS, *TAXI_RATE_FIELDS)
        rates = {k: v for k, v in attrs.items() if k in price_fields}
        if attrs.get("is_active") is False and rates:
            raise serializers.ValidationError(
                "Switch the card off on its own, without price changes."
            )
        if attrs.get("is_active") is not False and not rates:
            raise serializers.ValidationError("Send at least one price or limit to change.")
        return attrs


class FeeSlabSerializer(serializers.ModelSerializer[CaptainFeeSlab]):
    """A day that earned at least `from_paise` pays `fee_paise`: 0, or 100 and above."""

    class Meta:
        model = CaptainFeeSlab
        fields = ("vehicle_type", "from_paise", "fee_paise")
        read_only_fields = ("vehicle_type",)

    def validate_fee_paise(self, value: int) -> int:
        if 0 < value < MIN_FEE_PAISE:
            raise serializers.ValidationError("A fee is ₹0 or at least ₹1.")
        return value


class FeeSlabsReplaceSerializer(serializers.Serializer[Any]):
    """One vehicle's whole table. An empty list means no fee for that vehicle."""

    slabs = serializers.ListField(child=FeeSlabSerializer(), max_length=50)

    def validate_slabs(self, value: list[dict[str, int]]) -> list[dict[str, int]]:
        if len({slab["from_paise"] for slab in value}) != len(value):
            raise serializers.ValidationError("Two slabs start at the same amount.")
        return value


class FareQuoteListSerializer(serializers.Serializer[Any]):
    quotes = FareQuoteSerializer(
        many=True, help_text="Cheapest vehicle first; only the bookable ones."
    )

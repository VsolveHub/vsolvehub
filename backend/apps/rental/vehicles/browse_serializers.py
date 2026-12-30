"""What a customer sees of a vehicle. Never the vehicle number, the owner's phone or the address."""

from typing import Any

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.locations.nearby import distance_of
from apps.locations.pins import AREA_DECIMALS
from apps.rental.pickup_hours import pickup_hours_payload
from apps.rental.serializers import PickupHoursSerializer
from apps.rental.vehicles import after
from apps.rental.vehicles.after_serializers import PublicReviewSerializer, ScoreSerializer
from apps.rental.vehicles.availability import MAX_RENTAL_DAYS
from apps.rental.vehicles.browse import RECOMMENDED, SORTS, minimum_age, quote
from apps.rental.vehicles.kinds import VehicleKind
from apps.rental.vehicles.listings import CAR_FEATURES
from apps.rental.vehicles.models import RentalVehicle, VehicleBlock
from apps.rental.vehicles.serializers import VehiclePhotoSerializer, photos_of


class RentalTimesQuerySerializer(serializers.Serializer[Any]):
    starts_at = serializers.DateTimeField(help_text="Collection time, on the hour or half hour.")
    days = serializers.IntegerField(
        min_value=1,
        max_value=MAX_RENTAL_DAYS,
        help_text="24-hour days. The return time is this many days after `starts_at`.",
    )


class VehicleSearchQuerySerializer(RentalTimesQuerySerializer):
    kind = serializers.ChoiceField(choices=VehicleKind.choices, default=VehicleKind.CAR)
    q = serializers.CharField(max_length=80, required=False, allow_blank=True)
    sort = serializers.ChoiceField(
        choices=SORTS,
        default=RECOMMENDED,
        help_text="`nearest` needs `lat` and `lng`. Without them it is the same as `recommended`.",
    )
    gearbox = serializers.ChoiceField(choices=RentalVehicle.Gearbox.choices, required=False)
    fuel = serializers.ChoiceField(choices=RentalVehicle.Fuel.choices, required=False)
    body_type = serializers.ChoiceField(choices=RentalVehicle.BodyType.choices, required=False)
    seats = serializers.IntegerField(
        min_value=2, max_value=9, required=False, help_text="At least this many."
    )
    min_engine_cc = serializers.IntegerField(min_value=0, required=False)
    max_engine_cc = serializers.IntegerField(min_value=0, required=False)
    min_price = serializers.IntegerField(min_value=0, required=False, help_text="Paise a day.")
    max_price = serializers.IntegerField(min_value=0, required=False, help_text="Paise a day.")
    unlimited_km = serializers.BooleanField(required=False)
    delivery = serializers.BooleanField(required=False)
    helmet = serializers.BooleanField(required=False)


class VehicleCardSerializer(serializers.Serializer[Any]):
    """One vehicle in the list. Needs `days` and `fee_percent` in the context."""

    id = serializers.UUIDField(source="pk")
    title = serializers.CharField(source="asset.title")
    kind = serializers.ChoiceField(choices=VehicleKind.choices)
    body_type = serializers.ChoiceField(choices=RentalVehicle.BodyType.choices, allow_blank=True)
    fuel = serializers.ChoiceField(choices=RentalVehicle.Fuel.choices)
    gearbox = serializers.ChoiceField(choices=RentalVehicle.Gearbox.choices)
    seats = serializers.IntegerField(allow_null=True)
    engine_cc = serializers.IntegerField(allow_null=True)
    cover_url = serializers.SerializerMethodField()
    daily_rate_paise = serializers.IntegerField(source="asset.daily_rate_paise")
    rent_paise = serializers.SerializerMethodField(help_text="For all the days asked for.")
    platform_fee_paise = serializers.SerializerMethodField(help_text="On the rent.")
    deposit_paise = serializers.IntegerField(source="asset.deposit_paise")
    km_limit_per_day = serializers.IntegerField(
        allow_null=True, help_text="Null: unlimited distance."
    )
    delivery_available = serializers.BooleanField(source="asset.delivery_available")
    area = serializers.CharField(source="asset.pickup_area")
    city = serializers.CharField(source="asset.pickup_city")
    distance_km = serializers.SerializerMethodField(
        help_text="From the searched point to the vehicle's area. Null without a point."
    )
    rating = serializers.SerializerMethodField(help_text="Null until somebody has rated it.")
    rating_count = serializers.SerializerMethodField()

    @extend_schema_field(serializers.FloatField(allow_null=True))
    def get_rating(self, vehicle: RentalVehicle) -> float | None:
        found: float | None = self._rating(vehicle)["average"]
        return found

    def get_rating_count(self, vehicle: RentalVehicle) -> int:
        return int(self._rating(vehicle)["count"])

    def _rating(self, vehicle: RentalVehicle) -> dict[str, Any]:
        ready = self.context.get("ratings", {})
        return dict(ready.get(vehicle.pk) or after.rating_of(vehicle))

    def get_cover_url(self, vehicle: RentalVehicle) -> str:
        photos = photos_of(vehicle)
        return photos[0]["url"] if photos else ""

    def _quote(self, vehicle: RentalVehicle) -> dict[str, int]:
        return quote(vehicle, self.context["days"], self.context["fee_percent"])

    def get_rent_paise(self, vehicle: RentalVehicle) -> int:
        return self._quote(vehicle)["rent_paise"]

    def get_platform_fee_paise(self, vehicle: RentalVehicle) -> int:
        return self._quote(vehicle)["platform_fee_paise"]

    @extend_schema_field(serializers.FloatField(allow_null=True))
    def get_distance_km(self, vehicle: RentalVehicle) -> float | None:
        return distance_of(vehicle)


class VehicleSearchResultSerializer(serializers.Serializer[Any]):
    count = serializers.IntegerField(help_text="All matches, not only this page.")
    results = VehicleCardSerializer(many=True)


class VehicleHostSerializer(serializers.Serializer[Any]):
    name = serializers.CharField()
    member_since = serializers.DateTimeField()
    vehicle_count = serializers.IntegerField(help_text="Vehicles on sale now.")
    rentals_count = serializers.IntegerField(help_text="Rentals finished, all their vehicles.")
    owner_name = serializers.CharField(allow_blank=True, help_text="The owner's first name only.")


class VehicleBusyTimeSerializer(serializers.Serializer[Any]):
    starts_at = serializers.DateTimeField()
    ends_at = serializers.DateTimeField()


class VehicleRentalTermsSerializer(serializers.Serializer[Any]):
    """The platform's rules a rental booked now would follow."""

    grace_minutes = serializers.IntegerField()
    free_cancel_hours = serializers.IntegerField()
    late_cancel_refund_percent = serializers.IntegerField()
    minimum_age = serializers.IntegerField()


class PublicVehicleSerializer(VehicleCardSerializer):
    """The vehicle page. Needs the card's context, and `host`, `available`, `busy`, `rules`."""

    year = serializers.IntegerField()
    colour = serializers.CharField()
    photos = serializers.SerializerMethodField()
    features = serializers.ListField(child=serializers.ChoiceField(choices=CAR_FEATURES))
    helmet_count = serializers.IntegerField()
    helmet_sizes = serializers.CharField()
    description = serializers.CharField(source="asset.description")
    extra_km_paise = serializers.IntegerField()
    late_fee_per_hour_paise = serializers.IntegerField()
    available = serializers.SerializerMethodField(help_text="Free for the times asked for.")
    host = serializers.SerializerMethodField()
    hours = serializers.SerializerMethodField(
        help_text="Collection and return must both be inside these."
    )
    busy = serializers.SerializerMethodField(
        help_text="Times already taken, including the gap between rentals."
    )
    blocked_days = serializers.SerializerMethodField()
    terms = serializers.SerializerMethodField()
    area_latitude = serializers.SerializerMethodField(
        help_text="The middle of the area, about 1 km wide. Never the exact place."
    )
    area_longitude = serializers.SerializerMethodField()
    ratings = serializers.SerializerMethodField(help_text="Of this vehicle.")
    partner_ratings = serializers.SerializerMethodField(help_text="Of everything they rent.")
    reviews = serializers.SerializerMethodField(help_text="The newest ten of this vehicle.")

    @extend_schema_field(ScoreSerializer)
    def get_ratings(self, vehicle: RentalVehicle) -> dict[str, Any]:
        return dict(ScoreSerializer(self._rating(vehicle)).data)

    @extend_schema_field(ScoreSerializer)
    def get_partner_ratings(self, vehicle: RentalVehicle) -> dict[str, Any]:
        theirs = after.shown_reviews().filter(vehicle__asset__partner=vehicle.asset.partner)
        return dict(ScoreSerializer(after.score_of(theirs, "partner_score")).data)

    @extend_schema_field(PublicReviewSerializer(many=True))
    def get_reviews(self, vehicle: RentalVehicle) -> Any:
        newest = after.shown_reviews().filter(vehicle=vehicle)
        return PublicReviewSerializer(
            newest.select_related("rental__booking__customer")[:10], many=True
        ).data

    @extend_schema_field(VehiclePhotoSerializer(many=True))
    def get_photos(self, vehicle: RentalVehicle) -> list[dict[str, str]]:
        return photos_of(vehicle)

    def get_available(self, _vehicle: RentalVehicle) -> bool:
        return bool(self.context["available"])

    @extend_schema_field(VehicleHostSerializer)
    def get_host(self, _vehicle: RentalVehicle) -> dict[str, Any]:
        return dict(VehicleHostSerializer(self.context["host"]).data)

    @extend_schema_field(PickupHoursSerializer)
    def get_hours(self, vehicle: RentalVehicle) -> dict[str, Any]:
        return pickup_hours_payload(vehicle.asset.partner_id)

    @extend_schema_field(VehicleBusyTimeSerializer(many=True))
    def get_busy(self, _vehicle: RentalVehicle) -> list[dict[str, Any]]:
        return [dict(VehicleBusyTimeSerializer(row).data) for row in self.context["busy"]]

    @extend_schema_field(serializers.ListField(child=serializers.DateField()))
    def get_blocked_days(self, _vehicle: RentalVehicle) -> list[str]:
        return [day.isoformat() for day in self.context["blocked_days"]]

    @extend_schema_field(VehicleRentalTermsSerializer(allow_null=True))
    def get_terms(self, vehicle: RentalVehicle) -> dict[str, Any] | None:
        rules = self.context["rules"]
        if rules is None:
            return None
        return {
            "grace_minutes": rules.grace_minutes,
            "free_cancel_hours": rules.free_cancel_hours,
            "late_cancel_refund_percent": rules.late_cancel_refund_percent,
            "minimum_age": minimum_age(vehicle.kind, rules),
        }

    @extend_schema_field(serializers.FloatField(allow_null=True))
    def get_area_latitude(self, vehicle: RentalVehicle) -> float | None:
        return _area(vehicle.asset.pickup_latitude)

    @extend_schema_field(serializers.FloatField(allow_null=True))
    def get_area_longitude(self, vehicle: RentalVehicle) -> float | None:
        return _area(vehicle.asset.pickup_longitude)


def _area(value: Any) -> float | None:
    return None if value is None else float(round(value, AREA_DECIMALS))


# The partner's calendar ----------------------------------------------------------------------


class VehicleBlockSerializer(serializers.Serializer[Any]):
    day = serializers.DateField()
    reason = serializers.ChoiceField(choices=VehicleBlock.Reason.choices)


class VehicleCalendarSerializer(serializers.Serializer[Any]):
    first_day = serializers.DateField()
    last_day = serializers.DateField(help_text="Days can be blocked up to this one.")
    booked_days = serializers.ListField(child=serializers.DateField())
    blocks = VehicleBlockSerializer(many=True)


class VehicleCalendarChangeSerializer(serializers.Serializer[Any]):
    action = serializers.ChoiceField(choices=("block", "free"))
    days = serializers.ListField(child=serializers.DateField(), allow_empty=False, max_length=200)
    reason = serializers.ChoiceField(
        choices=VehicleBlock.Reason.choices, default=VehicleBlock.Reason.SERVICING
    )

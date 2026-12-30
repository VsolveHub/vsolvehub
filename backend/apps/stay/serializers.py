from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.catalog.models import A9VariantConfiguration
from apps.commerce.summary_serializers import PaymentSummaryField, summaries_of
from apps.locations.nearby import DISTANCE_KM, distance_of
from apps.locations.pins import area_of, combine_pin, latitude_field, longitude_field
from apps.stay.models import (
    Property,
    PropertyMedia,
    Room,
    RoomLook,
    StayContactPass,
    StayContactPlan,
    StayContactUnlock,
    StayEnquiry,
    StayFeaturedSlot,
    StayMonetizationSettings,
    StayReservation,
    StayReview,
    StaySubscription,
    StaySubscriptionPlan,
    StayVisit,
    Unit,
    UnitMedia,
    VisitSlot,
    public_title,
)
from apps.stay.monetisation import has_unlocked


class UnitMediaSerializer(serializers.ModelSerializer[UnitMedia]):
    class Meta:
        model = UnitMedia
        fields = ("id", "url", "display_order")


class RoomLookSerializer(serializers.Serializer[dict[str, Any]]):
    """One look of a room type, as guests see it: its photos and how many of its rooms are
    available. Never the room numbers."""

    id = serializers.UUIDField()
    #: The host's label. Blank on a type's first look.
    name = serializers.CharField(allow_blank=True)
    #: "1 BHK" or "1 BHK · With balcony": the card's title.
    display_name = serializers.CharField()
    display_order = serializers.IntegerField()
    media = UnitMediaSerializer(many=True)
    available_count = serializers.IntegerField()
    room_count = serializers.IntegerField()


def _unit_and_look_name(unit: Unit | None, look: RoomLook | None, *, fallback: str) -> str:
    from apps.stay.services import look_display_name  # noqa: PLC0415

    if unit is None:
        return fallback
    return look_display_name(unit=unit, look=look)


def _rooms_full_today(unit: Unit) -> set[Any]:
    """Rooms of the type with no room or bed free today (one query per type)."""
    from apps.stay import inventory  # noqa: PLC0415

    today = timezone.localdate()
    holds = inventory.overlapping(
        inventory.active_holds(unit=unit), today, today + timedelta(days=1)
    ).values_list("room_id", "bed")
    sharing = max(int(unit.sharing_count or 1), 1)
    beds: dict[Any, set[Any]] = {}
    full: set[Any] = set()
    for room_id, bed in holds:
        if bed is None:
            full.add(room_id)
        else:
            beds.setdefault(room_id, set()).add(bed)
    full.update(room_id for room_id, taken in beds.items() if len(taken) >= sharing)
    return full


def unit_looks(unit: Unit) -> list[dict[str, Any]]:
    """The type's looks with per-look room counts. Reads prefetched ``looks``/``rooms`` when the
    caller loaded them, so a list of properties costs no query per room type."""
    from apps.stay.services import look_display_name  # noqa: PLC0415

    rooms = list(unit.rooms.all())
    taken = _rooms_full_today(unit)
    out = []
    for look in sorted(unit.looks.all(), key=lambda lk: (lk.display_order, lk.created_at)):
        mine = [r for r in rooms if r.look_id == look.id]
        out.append(
            {
                "id": look.id,
                "name": look.name,
                "display_name": look_display_name(unit=unit, look=look),
                "display_order": look.display_order,
                "media": sorted(look.media.all(), key=lambda m: (m.display_order, m.created_at)),
                "available_count": sum(
                    1 for r in mine if r.status == Room.Status.AVAILABLE and r.id not in taken
                ),
                "room_count": len(mine),
            }
        )
    return out


PRICE_PERIODS = ("HOUR", "DAY", "NIGHT", "WEEK", "MONTH")
PRICE_BASES = ("PER_BED", "PER_ROOM")


class StayPriceSerializer(serializers.Serializer[dict[str, Any]]):
    period = serializers.ChoiceField(choices=PRICE_PERIODS)
    amount_paise = serializers.IntegerField(min_value=1, max_value=100000000)


class StayPricesField(serializers.ListField):
    def __init__(self, **kwargs: Any) -> None:
        super().__init__(child=StayPriceSerializer(), min_length=1, max_length=5, **kwargs)

    def to_internal_value(self, data: Any) -> list[dict[str, Any]]:
        prices: list[dict[str, Any]] = super().to_internal_value(data)
        if len({price["period"] for price in prices}) != len(prices):
            raise serializers.ValidationError("Offer each period once.")
        return prices


class CustomAmenitiesField(serializers.ListField):
    def __init__(self, **kwargs: Any) -> None:
        super().__init__(
            child=serializers.CharField(min_length=2, max_length=30, trim_whitespace=True),
            max_length=kwargs.pop("max_length", 15),
            **kwargs,
        )

    def to_internal_value(self, data: Any) -> list[str]:
        values: list[str] = super().to_internal_value(data)
        from apps.stay.room_management import clean_features  # noqa: PLC0415

        if self.max_length is not None and len(values) > self.max_length:
            raise serializers.ValidationError(
                f"Add up to {self.max_length} names.", code="max_length"
            )
        return clean_features(values, limit=self.max_length or 15)


class UnitSerializer(serializers.ModelSerializer[Unit]):
    prices = StayPriceSerializer(many=True, read_only=True)
    price_basis = serializers.ChoiceField(choices=PRICE_BASES, read_only=True)
    deposit_paise = serializers.IntegerField(read_only=True, allow_null=True)
    custom_features = serializers.ListField(child=serializers.CharField(), read_only=True)
    #: Photos of this room type; the property gallery shows the building.
    media = UnitMediaSerializer(many=True, read_only=True)
    #: The type's looks: one guest card each. A type made before looks has one.
    looks = serializers.SerializerMethodField()

    @extend_schema_field(RoomLookSerializer(many=True))
    def get_looks(self, obj: Unit) -> list[dict[str, Any]]:
        return [dict(RoomLookSerializer(look).data) for look in unit_looks(obj)]

    class Meta:
        model = Unit
        fields: tuple[str, ...] = (
            "id",
            "media",
            "looks",
            "name",
            "room_type",
            "configuration_name",
            "sharing_count",
            "quantity",
            #: Rooms of this type a guest can ask for right now.
            "available_count",
            "max_guests",
            "nightly_rate_paise",
            "prices",
            "price_basis",
            "deposit_paise",
            "custom_features",
            "is_active",
            "attributes",
        )


class RoomBookingSerializer(serializers.Serializer[Any]):
    """A booking on one room, for the host's room list: "Booked 21 Dec to 20 Jan, Ravi"."""

    id = serializers.UUIDField()
    bed = serializers.IntegerField(allow_null=True)
    bed_label = serializers.CharField()
    check_in = serializers.DateField()
    check_out = serializers.DateField(allow_null=True)
    guest_name = serializers.CharField()
    source = serializers.CharField()  # type: ignore[assignment]
    needs_dates = serializers.BooleanField()


class RoomSerializer(serializers.ModelSerializer[Room]):
    """One numbered room, as the host manages it. Guests never see room numbers.

    ``status`` is the host's switch, except that a room switched on whose whole room (or every
    bed) is taken today reads ``BOOKED``. ``bookings`` lists its current and upcoming stays."""

    #: Priced beds/units guests can book online. Zero means this room still needs setup.
    space_count = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    occupant_name = serializers.SerializerMethodField()
    booked_at = serializers.SerializerMethodField()
    #: Current and upcoming stays on this room, soonest first.
    bookings = serializers.SerializerMethodField()
    #: Beds in this room (its type's sharing count). 1 for a private room.
    bed_count = serializers.SerializerMethodField()

    def get_space_count(self, obj: Room) -> int:
        return len(obj.spaces.all())

    def _holds(self, obj: Room) -> list[Any]:
        from apps.stay import inventory  # noqa: PLC0415

        cache = getattr(obj, "_holds_cache", None)
        if cache is None:
            today = timezone.localdate()
            cache = list(
                inventory.overlapping(inventory.active_holds(room=obj), today, None).order_by(
                    "check_in", "bed"
                )
            )
            obj._holds_cache = cache  # type: ignore[attr-defined]
        return cache

    def _today(self, obj: Room) -> list[Any]:
        today = timezone.localdate()
        return [h for h in self._holds(obj) if h.check_in <= today]

    @extend_schema_field(serializers.ChoiceField(choices=Room.Status.choices))
    def get_status(self, obj: Room) -> str:
        if obj.status != Room.Status.AVAILABLE:
            return str(obj.status)
        today = self._today(obj)
        sharing = max(int(obj.unit.sharing_count or 1), 1)
        if any(h.bed is None for h in today) or len({h.bed for h in today}) >= sharing:
            return str(Room.Status.BOOKED)
        return str(Room.Status.AVAILABLE)

    def get_occupant_name(self, obj: Room) -> str:
        from apps.stay.bookings import guest_name  # noqa: PLC0415

        return ", ".join(name for h in self._today(obj) if (name := guest_name(h)))

    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_booked_at(self, obj: Room) -> Any:
        today = self._today(obj)
        return today[0].created_at if today else None

    def get_bed_count(self, obj: Room) -> int:
        return max(int(obj.unit.sharing_count or 1), 1)

    @extend_schema_field(RoomBookingSerializer(many=True))
    def get_bookings(self, obj: Room) -> list[dict[str, Any]]:
        from apps.stay.bookings import guest_name  # noqa: PLC0415
        from apps.stay.inventory import bed_label  # noqa: PLC0415

        return [
            {
                "id": h.id,
                "bed": h.bed,
                "bed_label": bed_label(h.bed),
                "check_in": h.check_in,
                "check_out": h.check_out,
                "guest_name": guest_name(h),
                "source": h.source,
                "needs_dates": h.needs_dates,
            }
            for h in self._holds(obj)
        ]

    class Meta:
        model = Room
        fields = (
            "id",
            "look",
            "number",
            "floor",
            "status",
            "occupant_name",
            "booked_enquiry",
            "booked_visit",
            "booked_at",
            "space_count",
            "bed_count",
            "bookings",
        )


class PartnerUnitSerializer(UnitSerializer):
    """The host's view of a room type: its numbered rooms, and bookings that still have nights
    ahead."""

    upcoming_booking_count = serializers.SerializerMethodField()
    rooms = RoomSerializer(many=True, read_only=True)

    class Meta(UnitSerializer.Meta):
        fields = (*UnitSerializer.Meta.fields, "upcoming_booking_count", "rooms")

    def get_upcoming_booking_count(self, obj: Unit) -> int:
        from apps.stay.services import upcoming_booking_count  # noqa: PLC0415

        return upcoming_booking_count(unit=obj)


class PropertyMediaSerializer(serializers.ModelSerializer[PropertyMedia]):
    class Meta:
        model = PropertyMedia
        fields = ("id", "url", "caption", "display_order", "created_at")


#: Reviews shown on the property page; the rest page in from ``/stays/{id}/reviews``.
REVIEW_PAGE_SIZE = 10


class StayReviewSerializer(serializers.ModelSerializer[StayReview]):
    #: First name and last initial ("Ravi K."), never the full name.
    customer_name = serializers.SerializerMethodField()

    def get_customer_name(self, obj: StayReview) -> str:
        from apps.stay.reviews import display_name  # noqa: PLC0415

        return display_name(str(getattr(obj.customer, "full_name", "") or ""))

    class Meta:
        model = StayReview
        fields = ("id", "rating", "comment", "image_urls", "customer_name", "created_at")


class OpsStayReviewSerializer(serializers.ModelSerializer[StayReview]):
    """Every review, hidden ones too, for moderation. Ops sees the full name."""

    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    property_id = serializers.UUIDField(source="property.id", read_only=True)
    property_title = serializers.CharField(source="property.title", read_only=True)

    class Meta:
        model = StayReview
        fields = (
            "id",
            "property_id",
            "property_title",
            "rating",
            "comment",
            "image_urls",
            "customer_name",
            "status",
            "hidden_reason",
            "hidden_at",
            "created_at",
        )


def _active_config(obj: Property) -> A9VariantConfiguration | None:
    variant = obj.variant
    prefetch_cache = getattr(variant, "_prefetched_objects_cache", {})
    if "a9_configurations" in prefetch_cache:
        for cfg in variant.a9_configurations.all():
            if cfg.status == A9VariantConfiguration.Status.ACTIVE:
                return cfg
        return None
    return (
        A9VariantConfiguration.objects.filter(
            variant_id=obj.variant_id, status=A9VariantConfiguration.Status.ACTIVE
        )
        .order_by("-version")
        .first()
    )


def _extract_booking_mode(obj: Property) -> str:
    from apps.stay.payment_policy import stay_payments_enabled  # noqa: PLC0415
    from apps.stay.platform import policy  # noqa: PLC0415

    if not stay_payments_enabled():
        return "ENQUIRY"
    if policy(obj).get("enabled"):
        return "RESERVATION"
    config = _active_config(obj)
    if config is None:
        return str(A9VariantConfiguration.BookingMode.ENQUIRY)
    return str(config.booking_mode)


def _extract_price_period(obj: Property) -> str:
    """What room rates are quoted per: ``NIGHT`` or ``MONTH``."""
    from apps.stay.platform import policy  # noqa: PLC0415
    from apps.stay.room_management import starting_price  # noqa: PLC0415

    starting = starting_price(obj)
    if starting:
        return str(starting["period"])

    display = policy(obj).get("display_period")
    if policy(obj).get("enabled") and display in ("HOUR", "DAY", "NIGHT", "WEEK", "MONTH"):
        return str(display)
    config = _active_config(obj)
    if config is None:
        return str(A9VariantConfiguration.PricePeriod.MONTH)
    return str(config.price_period)


class StayAmenitySerializer(serializers.Serializer[dict[str, object]]):
    #: Stable key ("wifi", "ac") the app maps to an icon; ``label`` is what guests read.
    key = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]


class StayHighlightSerializer(serializers.Serializer[dict[str, object]]):
    label = serializers.CharField()  # type: ignore[assignment]
    value = serializers.CharField()


def _extract_amenities(obj: Property) -> list[dict[str, str]]:
    from apps.stay.services import property_amenities  # noqa: PLC0415

    return property_amenities(obj)


def _extract_room_style(obj: Property) -> str:
    """``SHARED`` (beds), ``PRIVATE`` (whole room) or ``MIXED`` — see ``ROOM_STYLE_*``."""
    from apps.stay.services import room_style_for_property  # noqa: PLC0415

    return room_style_for_property(obj)


#: What guests see in place of the owner's name until they unlock the contact.
OWNER_LABEL = "Verified owner"


class _PublicIdentityMixin:
    """The real title, owner name and number stay hidden from guests.

    ``title`` is the public title ("Boys PG in Gachibowli"), ``host_name`` is
    :data:`OWNER_LABEL` and ``host_phone`` is empty. The real values come from
    ``GET /stays/{id}/contact`` once the guest unlocks the property.
    """

    def get_title(self, obj: Property) -> str:
        return public_title(obj)

    def get_host_name(self, _obj: Property) -> str:
        return OWNER_LABEL

    def get_host_phone(self, _obj: Property) -> str:
        return ""

    def get_is_featured(self, obj: Property) -> bool:
        annotated = getattr(obj, "is_featured", None)
        if annotated is not None:
            return bool(annotated)
        from apps.stay.monetisation import featured_property_ids  # noqa: PLC0415

        return featured_property_ids().filter(property=obj).exists()


class PropertySummarySerializer(_PublicIdentityMixin, serializers.ModelSerializer[Property]):
    title = serializers.SerializerMethodField(help_text="Public title; the real name is private.")
    is_featured = serializers.SerializerMethodField()
    starting_price = serializers.SerializerMethodField()
    booking_enabled = serializers.SerializerMethodField()
    custom_amenities = CustomAmenitiesField(read_only=True)
    public_state = serializers.CharField(read_only=True)
    host_name = serializers.SerializerMethodField(help_text="Always 'Verified owner'.")
    media = PropertyMediaSerializer(many=True, read_only=True)
    units = UnitSerializer(many=True, read_only=True)
    booking_mode = serializers.SerializerMethodField()
    price_period = serializers.SerializerMethodField()
    room_style = serializers.SerializerMethodField()
    amenities = serializers.SerializerMethodField()
    review_count = serializers.SerializerMethodField()
    average_rating = serializers.SerializerMethodField()
    distance_km = serializers.SerializerMethodField()

    class Meta:
        model = Property
        fields = (
            "id",
            "slug",
            "title",
            "description",
            "location_text",
            "moderation_status",
            "public_state",
            "host_name",
            "is_featured",
            "variant",
            "structured_fields",
            "min_stay_nights",
            "media",
            "units",
            "booking_mode",
            "price_period",
            "starting_price",
            "booking_enabled",
            "custom_amenities",
            "room_style",
            "amenities",
            "review_count",
            "average_rating",
            "distance_km",
            "created_at",
        )

    def get_booking_mode(self, obj: Property) -> str:
        return _extract_booking_mode(obj)

    @extend_schema_field(StayPriceSerializer(allow_null=True))
    def get_starting_price(self, obj: Property) -> dict[str, Any] | None:
        from apps.stay.room_management import starting_price  # noqa: PLC0415

        return starting_price(obj)

    def get_booking_enabled(self, obj: Property) -> bool:
        from apps.stay.payment_policy import stay_payments_enabled  # noqa: PLC0415
        from apps.stay.platform import policy  # noqa: PLC0415

        return stay_payments_enabled() and bool(policy(obj).get("enabled"))

    @extend_schema_field(DISTANCE_KM)
    def get_distance_km(self, obj: Property) -> float | None:
        return distance_of(obj)

    def get_price_period(self, obj: Property) -> str:
        return _extract_price_period(obj)

    def get_room_style(self, obj: Property) -> str:
        return _extract_room_style(obj)

    @extend_schema_field(StayAmenitySerializer(many=True))
    def get_amenities(self, obj: Property) -> list[dict[str, str]]:
        return _extract_amenities(obj)

    def get_review_count(self, obj: Property) -> int:
        reviews = getattr(obj, "_prefetched_objects_cache", {}).get("reviews")
        if reviews is not None:
            return len(reviews)
        return obj.reviews.filter(status=StayReview.Status.PUBLISHED).count()

    def get_average_rating(self, obj: Property) -> float | None:
        reviews = getattr(obj, "_prefetched_objects_cache", {}).get("reviews")
        items = (
            list(reviews)
            if reviews is not None
            else list(obj.reviews.filter(status=StayReview.Status.PUBLISHED))
        )
        if not items:
            return None
        total = sum(int(r.rating) for r in items)
        return round(total / len(items), 1)


AREA_COORDINATE = serializers.DecimalField(max_digits=5, decimal_places=2, allow_null=True)


def _area_text(value: Decimal | None) -> str | None:
    area = area_of(value)
    return None if area is None else f"{area:.2f}"


class StayVisitSlotSerializer(serializers.ModelSerializer[VisitSlot]):
    class Meta:
        model = VisitSlot
        fields = ("id", "weekday", "start_time", "end_time")


class PropertySerializer(_PublicIdentityMixin, serializers.ModelSerializer[Property]):
    """A property as guests see it. See :class:`_PublicIdentityMixin` for what is hidden."""

    title = serializers.SerializerMethodField(help_text="Public title; the real name is private.")
    is_featured = serializers.SerializerMethodField()
    starting_price = serializers.SerializerMethodField()
    booking_enabled = serializers.SerializerMethodField()
    custom_amenities = CustomAmenitiesField(read_only=True)
    visit_slots = serializers.SerializerMethodField()
    public_state = serializers.CharField(read_only=True)
    host_name = serializers.SerializerMethodField(help_text="Always 'Verified owner'.")
    host_id = serializers.UUIDField(source="host.id", read_only=True)
    partner_id = serializers.UUIDField(source="host.id", read_only=True)
    host_phone = serializers.SerializerMethodField(help_text="Always empty; see /contact.")
    media = PropertyMediaSerializer(many=True, read_only=True)
    #: The newest published reviews; the rest come from ``/stays/{id}/reviews``.
    reviews = serializers.SerializerMethodField()
    #: Every published review, not only the newest page in ``reviews``.
    review_count = serializers.SerializerMethodField()
    average_rating = serializers.SerializerMethodField()
    units = UnitSerializer(many=True, read_only=True)
    booking_mode = serializers.SerializerMethodField()
    price_period = serializers.SerializerMethodField()
    room_style = serializers.SerializerMethodField()
    amenities = serializers.SerializerMethodField()
    highlights = serializers.SerializerMethodField()
    #: True only for the signed-in guest with a confirmed stay here and no review yet.
    can_review = serializers.SerializerMethodField()
    #: When ``can_review`` is false because the guest's stay has not started: the day it opens.
    review_opens_on = serializers.SerializerMethodField()
    #: Whether guests can "Schedule a visit": the host switched visits on and set slots.
    visits_offered = serializers.SerializerMethodField()
    #: The host's pin rounded to an area (about 1 km), for a map of where the property is.
    #: Null when the host has not pinned it. The exact pin is the host's only.
    area_latitude = serializers.SerializerMethodField()
    area_longitude = serializers.SerializerMethodField()

    class Meta:
        model = Property
        fields: tuple[str, ...] = (
            "id",
            "slug",
            "title",
            "description",
            "location_text",
            "moderation_status",
            "public_state",
            "host_id",
            "partner_id",
            "host_name",
            "host_phone",
            "is_featured",
            "variant",
            "structured_fields",
            "cancellation_policy_text",
            "house_rules",
            "min_stay_nights",
            "media",
            "reviews",
            "review_count",
            "average_rating",
            "units",
            "booking_mode",
            "price_period",
            "starting_price",
            "booking_enabled",
            "custom_amenities",
            "visit_slots",
            "room_style",
            "amenities",
            "highlights",
            "can_review",
            "review_opens_on",
            "visits_offered",
            "area_latitude",
            "area_longitude",
            "created_at",
        )

    def get_booking_mode(self, obj: Property) -> str:
        return _extract_booking_mode(obj)

    @extend_schema_field(StayPriceSerializer(allow_null=True))
    def get_starting_price(self, obj: Property) -> dict[str, Any] | None:
        from apps.stay.room_management import starting_price  # noqa: PLC0415

        return starting_price(obj)

    def get_booking_enabled(self, obj: Property) -> bool:
        from apps.stay.payment_policy import stay_payments_enabled  # noqa: PLC0415
        from apps.stay.platform import policy  # noqa: PLC0415

        return stay_payments_enabled() and bool(policy(obj).get("enabled"))

    @extend_schema_field(StayVisitSlotSerializer(many=True))
    def get_visit_slots(self, obj: Property) -> list[dict[str, Any]]:
        return list(StayVisitSlotSerializer(obj.visit_slots.all(), many=True).data)

    def get_price_period(self, obj: Property) -> str:
        return _extract_price_period(obj)

    def get_room_style(self, obj: Property) -> str:
        return _extract_room_style(obj)

    @extend_schema_field(StayAmenitySerializer(many=True))
    def get_amenities(self, obj: Property) -> list[dict[str, str]]:
        return _extract_amenities(obj)

    @extend_schema_field(StayHighlightSerializer(many=True))
    def get_highlights(self, obj: Property) -> list[dict[str, str]]:
        from apps.stay.services import property_highlights, split_stay_schema  # noqa: PLC0415

        config = _active_config(obj)
        property_schema, _room_schema, _names = split_stay_schema(
            config.property_schema if config else None
        )
        return property_highlights(obj, property_schema)

    def _review_state(self, obj: Property) -> tuple[bool, Any]:
        from apps.stay.reviews import review_state  # noqa: PLC0415

        cache = self.context.setdefault("_review_state", {})
        if obj.id not in cache:
            request = self.context.get("request")
            cache[obj.id] = review_state(customer=getattr(request, "user", None), prop=obj)
        state: tuple[bool, Any] = cache[obj.id]
        return state

    def get_can_review(self, obj: Property) -> bool:
        return self._review_state(obj)[0]

    @extend_schema_field(serializers.DateField(allow_null=True))
    def get_review_opens_on(self, obj: Property) -> Any:
        opens = self._review_state(obj)[1]
        return opens.isoformat() if opens else None

    @extend_schema_field(StayReviewSerializer(many=True))
    def get_reviews(self, obj: Property) -> list[dict[str, Any]]:
        cached = getattr(obj, "_prefetched_objects_cache", {}).get("reviews")
        rows = (
            list(cached)[:REVIEW_PAGE_SIZE]
            if cached is not None
            else list(
                obj.reviews.filter(status=StayReview.Status.PUBLISHED).select_related("customer")[
                    :REVIEW_PAGE_SIZE
                ]
            )
        )
        return [dict(StayReviewSerializer(row).data) for row in rows]

    def get_review_count(self, obj: Property) -> int:
        return PropertySummarySerializer.get_review_count(self, obj)  # type: ignore[arg-type]

    def get_average_rating(self, obj: Property) -> float | None:
        return PropertySummarySerializer.get_average_rating(self, obj)  # type: ignore[arg-type]

    @extend_schema_field(AREA_COORDINATE)
    def get_area_latitude(self, obj: Property) -> str | None:
        return _area_text(obj.latitude)

    @extend_schema_field(AREA_COORDINATE)
    def get_area_longitude(self, obj: Property) -> str | None:
        return _area_text(obj.longitude)

    def get_visits_offered(self, obj: Property) -> bool:
        from apps.stay.visits import visits_offered  # noqa: PLC0415

        return visits_offered(obj)


class PropertyPinFields(serializers.Serializer[dict[str, Any]]):
    """The host's map pin for the property.

    Send ``latitude`` and ``longitude`` together. Two nulls clear the pin; leaving both out of an
    edit keeps it. One without the other is a 400 (``pin_incomplete``). Guests only ever see it
    rounded to an area (``area_latitude`` / ``area_longitude``).
    """

    latitude = latitude_field()
    longitude = longitude_field()

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = super().validate(attrs)
        combine_pin(attrs, latitude="latitude", longitude="longitude", into="pin")
        return attrs


class OpsPropertySerializer(PropertySerializer):
    """The real identity, for Operations and the property's own host."""

    # The guest serializer computes these; Operations and the host read the real values.
    title = serializers.CharField(read_only=True)  # type: ignore[assignment]
    host_name = serializers.CharField(  # type: ignore[assignment]
        source="host.display_name", read_only=True
    )
    host_phone = serializers.CharField(  # type: ignore[assignment]
        source="host.user.phone_number", read_only=True
    )
    public_title = serializers.SerializerMethodField(help_text="What guests see as the title.")
    unlocks_30d = serializers.SerializerMethodField(
        help_text="Guests who unlocked this property's contact in the last 30 days."
    )

    contact_consent_at = serializers.DateTimeField(
        read_only=True,
        allow_null=True,
        help_text=(
            "When the owner agreed to share their contact on unlock. Asked once per owner and "
            "carried by all their properties. Required to go live."
        ),
    )

    class Meta(PropertySerializer.Meta):
        fields = (
            *PropertySerializer.Meta.fields,
            "address",
            "public_title",
            "unlocks_30d",
            "contact_consent_at",
        )

    def get_public_title(self, obj: Property) -> str:
        return public_title(obj)

    def get_unlocks_30d(self, obj: Property) -> int:
        since = timezone.now() - timedelta(days=30)
        return obj.contact_unlocks.filter(created_at__gte=since).count()


class PartnerPropertySerializer(OpsPropertySerializer):
    """The host's own view: every room (inactive too), the Operations note and the listing switch.

    Guests never see the note, inactive rooms or a paused/archived property.
    """

    review_on_publish = serializers.SerializerMethodField()

    def get_review_on_publish(self, obj: Property) -> bool:
        return obj.host.paid_stays_trusted_at is None or obj.moderation_status == "REJECTED"

    units = PartnerUnitSerializer(many=True, read_only=True)
    managed_floors = serializers.ListField(
        child=serializers.CharField(max_length=60), read_only=True
    )
    visit_slots = serializers.SerializerMethodField()
    visit_blocked_dates = serializers.SerializerMethodField()

    class Meta(OpsPropertySerializer.Meta):
        fields = (
            *OpsPropertySerializer.Meta.fields,
            "managed_floors",
            "review_on_publish",
            # The exact pin, for the host only. Guests get `area_latitude`/`area_longitude`.
            "latitude",
            "longitude",
            "moderation_reason",
            "listing_status",
            "visits_enabled",
            "visit_slots",
            "visit_blocked_dates",
        )

    @extend_schema_field(StayVisitSlotSerializer(many=True))
    def get_visit_slots(self, obj: Property) -> list[dict[str, Any]]:
        return list(StayVisitSlotSerializer(obj.visit_slots.all(), many=True).data)

    @extend_schema_field(serializers.ListField(child=serializers.DateField()))
    def get_visit_blocked_dates(self, obj: Property) -> list[date]:
        today = timezone.localdate()
        return list(obj.visit_blocked_dates.filter(date__gte=today).values_list("date", flat=True))


class StayReviewPhotoUploadSerializer(serializers.Serializer[dict[str, object]]):
    upload_id = serializers.UUIDField()
    url = serializers.URLField()


class StayPhotoUploadSerializer(serializers.Serializer[dict[str, Any]]):
    upload_id = serializers.UUIDField()
    url = serializers.URLField()
    original_name = serializers.CharField()


class StayTaxonomyVariantSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    code = serializers.CharField()
    #: Questions asked once per property. Room-level facts are split out into ``room_schema``.
    property_schema = serializers.JSONField()
    #: Questions asked per room (for example AC, bathroom), stored in ``Unit.attributes``.
    room_schema = serializers.JSONField()
    #: Room names the category suggests ("Double sharing", "Deluxe"); the host may type any name.
    room_name_suggestions = serializers.ListField(child=serializers.CharField())
    booking_mode = serializers.CharField()
    #: ``NIGHT`` or ``MONTH`` — what room rates for this type are quoted per.
    price_period = serializers.CharField()
    #: ``SHARED`` (host gives people sharing each room), ``PRIVATE`` (host gives guests per
    #: room) or ``MIXED`` (host gives both).
    room_style = serializers.CharField()
    #: Amenity checkboxes for this type: the platform list minus what the category already asks.
    amenity_options = StayAmenitySerializer(many=True)


class StayTaxonomyServiceSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    slug = serializers.CharField()
    variants = StayTaxonomyVariantSerializer(many=True)


class StayTaxonomySubcategorySerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    slug = serializers.CharField()
    services = StayTaxonomyServiceSerializer(many=True)


class CreatePropertySerializer(PropertyPinFields):
    custom_amenities = CustomAmenitiesField(required=False, default=list)
    total_floors = serializers.IntegerField(min_value=1, max_value=100, required=False)
    variant_id = serializers.UUIDField()
    title = serializers.CharField(max_length=180)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    location_text = serializers.CharField(
        max_length=180, required=False, allow_blank=True, default=""
    )
    unit_name = serializers.CharField(required=False, allow_blank=True, default="")
    nightly_rate_paise = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    sharing_count = serializers.IntegerField(min_value=1, required=False, default=1)
    structured_fields = serializers.JSONField(required=False, default=dict)
    cancellation_policy_text = serializers.CharField(required=False, allow_blank=True, default="")
    address = serializers.CharField(
        max_length=300,
        required=False,
        allow_blank=True,
        default="",
        help_text="Full address. Shown to a guest only after they unlock the contact.",
    )
    house_rules = serializers.CharField(required=False, allow_blank=True, default="")
    min_stay_nights = serializers.IntegerField(min_value=1, required=False, default=1)
    #: Building and common-area photos. Optional: guests choose by the room photos.
    image_urls = serializers.ListField(
        child=serializers.CharField(min_length=1),
        required=False,
        default=list,
        max_length=8,
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = super().validate(attrs)
        if attrs.get("nightly_rate_paise") is not None:
            raise serializers.ValidationError("Create a priced room type, then add its rooms.")
        return attrs


class UpdatePropertySerializer(PropertyPinFields):
    custom_amenities = CustomAmenitiesField(required=False)
    title = serializers.CharField(max_length=180, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    location_text = serializers.CharField(max_length=180, required=False)
    structured_fields = serializers.JSONField(required=False)
    cancellation_policy_text = serializers.CharField(required=False, allow_blank=True)
    house_rules = serializers.CharField(required=False, allow_blank=True)
    min_stay_nights = serializers.IntegerField(min_value=1, required=False)
    address = serializers.CharField(max_length=300, required=False, allow_blank=True)


class CreateUnitSerializer(serializers.Serializer[dict[str, Any]]):
    prices = StayPricesField()
    price_basis = serializers.ChoiceField(choices=PRICE_BASES)
    deposit_paise = serializers.IntegerField(
        min_value=0, max_value=100000000, required=False, allow_null=True
    )
    custom_features = CustomAmenitiesField(required=False, default=list, max_length=10)
    name = serializers.CharField(max_length=120)
    nightly_rate_paise = serializers.IntegerField(min_value=1, required=False)
    sharing_count = serializers.IntegerField(min_value=1, required=False, default=1)
    quantity = serializers.IntegerField(min_value=0, max_value=0, required=False, default=0)
    room_type_id = serializers.UUIDField(required=False, allow_null=True)
    configuration_name = serializers.CharField(max_length=60, required=False, allow_blank=True)
    room_floors = serializers.ListField(
        child=serializers.CharField(max_length=60, allow_blank=True), required=False, max_length=500
    )
    #: Defaults to the sharing count when omitted.
    max_guests = serializers.IntegerField(min_value=1, max_value=50, required=False)
    attributes = serializers.DictField(required=False, default=dict)
    is_active = serializers.BooleanField(required=False, default=True)
    #: Numbers for each room ("101", "102"). When given, ``quantity`` is their count.
    room_numbers = serializers.ListField(
        child=serializers.CharField(max_length=40),
        required=False,
        default=list,
        max_length=500,
    )
    #: Photos of this room type, uploaded first through the stay photo upload.
    image_urls = serializers.ListField(
        child=serializers.CharField(max_length=1024),
        required=False,
        default=list,
        max_length=8,
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs.get("room_numbers") or attrs.get("room_floors"):
            raise serializers.ValidationError("Add rooms using the room type's rooms endpoint.")
        return attrs


class AddUnitMediaSerializer(serializers.Serializer[dict[str, Any]]):
    url = serializers.CharField(max_length=1024)


class CreateLookSerializer(serializers.Serializer[dict[str, Any]]):
    #: Required: a second look needs a name guests can tell apart.
    name = serializers.CharField(max_length=60)
    image_urls = serializers.ListField(
        child=serializers.CharField(max_length=1024), required=False, default=list, max_length=8
    )


class UpdateLookSerializer(serializers.Serializer[dict[str, Any]]):
    name = serializers.CharField(max_length=60, allow_blank=True)


class AddLookMediaSerializer(serializers.Serializer[dict[str, Any]]):
    url = serializers.CharField(max_length=1024)


class UpdateUnitSerializer(serializers.Serializer[dict[str, Any]]):
    prices = StayPricesField(required=False)
    price_basis = serializers.ChoiceField(choices=PRICE_BASES, required=False)
    deposit_paise = serializers.IntegerField(
        min_value=0, max_value=100000000, required=False, allow_null=True
    )
    custom_features = CustomAmenitiesField(required=False, max_length=10)
    configuration_name = serializers.CharField(max_length=60, required=False)
    name = serializers.CharField(max_length=120, required=False)
    nightly_rate_paise = serializers.IntegerField(min_value=1, required=False)
    sharing_count = serializers.IntegerField(min_value=1, required=False)
    quantity = serializers.IntegerField(min_value=0, max_value=500, required=False)
    max_guests = serializers.IntegerField(min_value=1, max_value=50, required=False)
    attributes = serializers.DictField(required=False)
    is_active = serializers.BooleanField(required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if "quantity" in attrs:
            raise serializers.ValidationError("Manage room counts through the rooms endpoint.")
        return attrs


class PartnerReservationActionSerializer(serializers.Serializer[dict[str, Any]]):
    #: Required when cancelling: it is the explanation the guest receives.
    reason = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    deposit_return_paise = serializers.IntegerField(min_value=0, required=False)
    deposit_deduction_reason = serializers.CharField(
        max_length=240, required=False, allow_blank=True, default=""
    )


class CreateEnquirySerializer(serializers.Serializer[dict[str, Any]]):
    price_period = serializers.ChoiceField(choices=PRICE_PERIODS)
    stay_length = serializers.IntegerField(min_value=1, max_value=366)
    adults = serializers.IntegerField(min_value=1, max_value=50, required=False)
    children = serializers.IntegerField(min_value=0, max_value=49, required=False, default=0)
    property_id = serializers.UUIDField()
    unit_id = serializers.UUIDField(required=False, allow_null=True)
    #: The look the guest picked on the room page, when the type has several.
    look_id = serializers.UUIDField(required=False, allow_null=True)
    check_in = serializers.DateField()
    #: How long, in the property's ``price_period`` (nights or months). Send this or check_out.
    length = serializers.IntegerField(min_value=1, max_value=366, required=False, allow_null=True)
    check_out = serializers.DateField(required=False, allow_null=True)
    guest_count = serializers.IntegerField(min_value=1, required=False, default=1)
    message = serializers.CharField(required=False, allow_blank=True, default="")


class StayQuoteRequestSerializer(serializers.Serializer[dict[str, Any]]):
    price_period = serializers.ChoiceField(choices=PRICE_PERIODS, required=False)
    stay_length = serializers.IntegerField(min_value=1, max_value=366, required=False)
    guest_count = serializers.IntegerField(min_value=1, max_value=50, required=False, default=1)
    property_id = serializers.UUIDField()
    unit_id = serializers.UUIDField(required=False, allow_null=True)
    check_in = serializers.DateField()
    length = serializers.IntegerField(min_value=1, max_value=366, required=False, allow_null=True)
    check_out = serializers.DateField(required=False, allow_null=True)


class StayQuoteResponseSerializer(serializers.Serializer[dict[str, Any]]):
    property_id = serializers.UUIDField()
    unit_id = serializers.UUIDField(allow_null=True)
    unit_name = serializers.CharField()
    check_out = serializers.DateField(required=False)
    nights = serializers.IntegerField()
    stay_length = serializers.IntegerField(required=False)
    price_period = serializers.CharField(required=False)
    nightly_rate_paise = serializers.IntegerField()
    total_quote_paise = serializers.IntegerField()
    booking_mode = serializers.CharField(required=False)
    min_stay_nights = serializers.IntegerField(required=False)
    max_guests = serializers.IntegerField(required=False)


#: Enquiries the guest walked away from: the owner's number is no longer shown on them.
_HOST_CONTACT_HIDDEN = frozenset(
    {StayEnquiry.Status.CANCELLED, StayEnquiry.Status.WITHDRAWN, StayEnquiry.Status.EXPIRED}
)


class _OwnerAfterUnlockMixin(serializers.Serializer[Any]):
    """Keeps the owner private on a guest's own enquiry or visit until they unlock that owner.

    Enquiring and asking for a visit are free, so neither may hand over what Contact Owner
    charges for: the number, the owner's name, and the property's real name (it can carry the
    owner's). The partner and Operations views set ``shows_owner`` and always see them.
    """

    shows_owner = False

    property_title = serializers.SerializerMethodField(
        help_text="The public title until the guest unlocks this owner."
    )
    host_name = serializers.SerializerMethodField(
        help_text=f'"{OWNER_LABEL}" until the guest unlocks this owner.'
    )
    host_phone = serializers.SerializerMethodField(
        help_text="Empty until the guest unlocks this owner."
    )

    def _owner_visible(self, obj: Any) -> bool:
        if self.shows_owner:
            return True

        # One answer per guest and owner, so a page of rows does not repeat the question.
        seen = self.context.setdefault("_owner_visible", {})
        key = (obj.customer_id, obj.property.host_id)
        if key not in seen:
            seen[key] = has_unlocked(obj.customer, obj.property)
        return bool(seen[key])

    def _phone_open(self, _obj: Any) -> bool:
        return True

    def get_property_title(self, obj: Any) -> str:
        return str(obj.property.title) if self._owner_visible(obj) else public_title(obj.property)

    def get_host_name(self, obj: Any) -> str:
        return str(obj.property.host.display_name) if self._owner_visible(obj) else OWNER_LABEL

    def get_host_phone(self, obj: Any) -> str:
        if not self._phone_open(obj) or not self._owner_visible(obj):
            return ""
        return str(obj.property.host.user.phone_number or "")


class StayEnquirySerializer(_OwnerAfterUnlockMixin, serializers.ModelSerializer[StayEnquiry]):
    """The guest's view of their enquiry.

    The guest's details go to the owner the moment they enquire, so the owner can call. The
    owner's own number shows here only once the guest has unlocked it.
    """

    adults = serializers.IntegerField(read_only=True)
    children = serializers.IntegerField(read_only=True)
    estimate_paise = serializers.IntegerField(source="total_quote_paise", read_only=True)
    property_slug = serializers.CharField(source="property.slug", read_only=True)
    #: "1 BHK · With balcony" when the guest picked a named look, so the host knows which room.
    unit_name = serializers.SerializerMethodField()
    nightly_rate_paise = serializers.IntegerField(
        source="unit.nightly_rate_paise", read_only=True, default=0
    )

    class Meta:
        model = StayEnquiry
        fields: tuple[str, ...] = (
            "id",
            "property",
            "property_title",
            "unit",
            "look",
            "unit_name",
            "nightly_rate_paise",
            "status",
            "check_in",
            "check_out",
            "nights",
            "stay_length",
            "price_period",
            "total_quote_paise",
            "guest_count",
            "adults",
            "children",
            "estimate_paise",
            "message",
            "host_response",
            "responded_at",
            "created_at",
            "property_slug",
            "host_name",
            "host_phone",
        )

    def get_unit_name(self, obj: StayEnquiry) -> str:
        return _unit_and_look_name(obj.unit, obj.look, fallback="Standard room")

    def _phone_open(self, obj: StayEnquiry) -> bool:
        return obj.status not in _HOST_CONTACT_HIDDEN


class OpsStayEnquirySerializer(StayEnquirySerializer):
    """Operations see the real owner and property on every enquiry."""

    shows_owner = True


class PartnerStayEnquirySerializer(StayEnquirySerializer):
    """The host's view: the guest's name and number, so the host can call them.

    The guest is told on the enquiry form that these are shared with the host.
    """

    shows_owner = True

    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone_number", read_only=True)

    class Meta(StayEnquirySerializer.Meta):
        fields = (*StayEnquirySerializer.Meta.fields, "customer_name", "customer_phone")


class ConfirmEnquirySerializer(serializers.Serializer[dict[str, Any]]):
    #: The numbered room the guest is taking. Required where the property has numbered rooms.
    room_id = serializers.UUIDField(required=False, allow_null=True)
    #: 1-based bed in a shared room; empty books the whole room.
    bed = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=50)
    #: Defaults to the enquiry's move-in.
    check_in = serializers.DateField(required=False, allow_null=True)
    #: Defaults to the enquiry's move-out.
    check_out = serializers.DateField(required=False, allow_null=True)
    #: A monthly stay with no move-out date.
    open_ended = serializers.BooleanField(required=False, default=False)


class RespondEnquirySerializer(serializers.Serializer[dict[str, Any]]):
    #: Required for a reply; optional when marking the enquiry "Not available" (decline).
    response = serializers.CharField(max_length=4000, required=False, allow_blank=True, default="")
    decline = serializers.BooleanField(required=False, default=False)


class StayModerationSerializer(serializers.Serializer[dict[str, Any]]):
    action = serializers.ChoiceField(choices=["APPROVE", "REJECT", "REMOVE", "REINSTATE"])
    reason = serializers.CharField(max_length=480)


class StayReservationSerializer(serializers.ModelSerializer[StayReservation]):
    space_label = serializers.CharField(source="space.label", read_only=True, default="")
    room_number = serializers.CharField(source="space.room.number", read_only=True, default="")
    floor = serializers.CharField(source="space.room.floor", read_only=True, default="")
    property_title = serializers.CharField(source="property.title", read_only=True)
    unit_name = serializers.CharField(source="unit.name", read_only=True, default="Standard room")
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone_number", read_only=True)

    class Meta:
        model = StayReservation
        fields: tuple[str, ...] = (
            "id",
            "property",
            "property_title",
            "unit",
            "unit_name",
            "customer",
            "customer_name",
            "customer_phone",
            "payment_attempt",
            "space",
            "space_label",
            "room_number",
            "floor",
            "starts_at",
            "ends_at",
            "price_period",
            "stay_length",
            "guest_name",
            "guest_phone",
            "deposit_paise",
            "deposit_deduction_paise",
            "deposit_deduction_reason",
            "due_now_paise",
            "status",
            "check_in",
            "check_out",
            "guest_count",
            "nights",
            "total_paise",
            "checked_in_at",
            "checked_out_at",
            "cancelled_at",
            "cancellation_reason",
            "created_at",
        )


class CustomerStayReservationSerializer(StayReservationSerializer):
    """The reservation as its guest and Operations read it. A host never sees how it was paid."""

    payment_summary = PaymentSummaryField(load=summaries_of("payment_attempt_id"))

    class Meta(StayReservationSerializer.Meta):
        fields = (*StayReservationSerializer.Meta.fields, "payment_summary")


class CreateReservationSerializer(serializers.Serializer[dict[str, Any]]):
    property_id = serializers.UUIDField()
    unit_id = serializers.UUIDField()
    check_in = serializers.DateField()
    check_out = serializers.DateField()
    guest_count = serializers.IntegerField(min_value=1, required=False, default=1)


class CreateStayReviewSerializer(serializers.Serializer[dict[str, Any]]):
    property_id = serializers.UUIDField()
    rating = serializers.IntegerField(min_value=1, max_value=5)
    comment = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    body = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    enquiry_id = serializers.UUIDField(required=False, allow_null=True)
    reservation_id = serializers.UUIDField(required=False, allow_null=True)
    #: Links returned by ``POST /stays/reviews/photos`` for this guest; at most 5.
    image_urls = serializers.ListField(
        child=serializers.URLField(), required=False, default=list, max_length=5
    )


class AddPropertyMediaSerializer(serializers.Serializer[dict[str, Any]]):
    url = serializers.URLField()
    caption = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")
    display_order = serializers.IntegerField(min_value=0, required=False, default=0)


class OpsCancelStayReservationSerializer(serializers.Serializer[dict[str, Any]]):
    reason = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")


# --- numbered rooms -------------------------------------------------------------------------


class AddRoomSerializer(serializers.Serializer[dict[str, Any]]):
    floor = serializers.CharField(max_length=60)
    numbers = serializers.ListField(
        child=serializers.CharField(max_length=40), min_length=1, max_length=50
    )
    look_id = serializers.UUIDField(required=False, allow_null=True)
    available = serializers.BooleanField(required=False, default=True)


class UpdateRoomSerializer(serializers.Serializer[dict[str, Any]]):
    floor = serializers.CharField(max_length=60, required=False, allow_blank=True)
    number = serializers.CharField(max_length=40, required=False)
    #: Move the room to another look of its type.
    look_id = serializers.UUIDField(required=False)
    #: Move the room to another configuration of its room type. With ``look_id`` it takes that
    #: look of the new configuration; otherwise the first.
    unit_id = serializers.UUIDField(required=False)
    #: The ON / OFF switch. Not for booked rooms: use the "release" action.
    available = serializers.BooleanField(required=False)


class PropertyFloorsSerializer(serializers.Serializer[dict[str, Any]]):
    floors = serializers.ListField(child=serializers.CharField(max_length=60), max_length=100)


class MarkRoomBookedSerializer(serializers.Serializer[dict[str, Any]]):
    """Book this room after a visit (``visit_id``) or for an offline guest (name and mobile)."""

    occupant_name = serializers.CharField(
        max_length=120, required=False, allow_blank=True, default=""
    )
    guest_phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    #: The accepted visit this booking came from, if any.
    visit_id = serializers.UUIDField(required=False, allow_null=True)
    bed = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=50)
    check_in = serializers.DateField(required=False, allow_null=True)
    #: Empty for an open-ended monthly stay.
    check_out = serializers.DateField(required=False, allow_null=True)
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")


class HostStaySummarySerializer(serializers.Serializer[dict[str, Any]]):
    total_beds = serializers.IntegerField()
    total_bookings = serializers.IntegerField()
    total_properties = serializers.IntegerField()
    live_properties = serializers.IntegerField()
    total_rooms = serializers.IntegerField()
    available_rooms = serializers.IntegerField()
    booked_rooms = serializers.IntegerField()
    unavailable_rooms = serializers.IntegerField()
    review_count = serializers.IntegerField()
    average_rating = serializers.FloatField(allow_null=True)
    new_enquiries = serializers.IntegerField()
    pending_visits = serializers.IntegerField()
    upcoming_visits = serializers.IntegerField()


# --- visits ---------------------------------------------------------------------------------


class VisitSlotInputSerializer(serializers.Serializer[dict[str, Any]]):
    #: 0 = Monday ... 6 = Sunday.
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    start_time = serializers.TimeField()
    end_time = serializers.TimeField()


class SetVisitingHoursSerializer(serializers.Serializer[dict[str, Any]]):
    visits_enabled = serializers.BooleanField()
    slots = VisitSlotInputSerializer(many=True)
    blocked_dates = serializers.ListField(
        child=serializers.DateField(), required=False, default=list
    )


class VisitAvailabilitySlotSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    start_time = serializers.TimeField()
    end_time = serializers.TimeField()


class VisitAvailabilityDaySerializer(serializers.Serializer[dict[str, Any]]):
    date = serializers.DateField()
    slots = VisitAvailabilitySlotSerializer(many=True)


class CreateVisitSerializer(serializers.Serializer[dict[str, Any]]):
    property_id = serializers.UUIDField()
    slot_id = serializers.UUIDField()
    visit_date = serializers.DateField()
    unit_id = serializers.UUIDField(required=False, allow_null=True)
    look_id = serializers.UUIDField(required=False, allow_null=True)
    message = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")


class DeclineVisitSerializer(serializers.Serializer[dict[str, Any]]):
    #: Optional. ROOM_UNAVAILABLE, DATE_MISMATCH, ALREADY_OCCUPIED or OTHER.
    reason = serializers.ChoiceField(
        choices=StayVisit.DeclineReason.choices, required=False, allow_blank=True, default=""
    )
    #: Shown to the guest only with OTHER.
    note = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")


class StayVisitSerializer(_OwnerAfterUnlockMixin, serializers.ModelSerializer[StayVisit]):
    """The guest's view of a visit. The owner's number appears once the visit is accepted and
    the guest has unlocked the owner; a reason for a declined visit appears only when the owner
    chose one."""

    property_slug = serializers.CharField(source="property.slug", read_only=True)
    unit_name = serializers.SerializerMethodField()
    reason_text = serializers.SerializerMethodField()
    booked_at = serializers.DateTimeField(read_only=True, allow_null=True)

    class Meta:
        model = StayVisit
        fields: tuple[str, ...] = (
            "id",
            "property",
            "property_title",
            "property_slug",
            "unit",
            "look",
            "unit_name",
            "visit_date",
            "start_time",
            "end_time",
            "message",
            "status",
            "reason_text",
            "booked_at",
            "host_name",
            "host_phone",
            "responded_at",
            "created_at",
        )

    def get_unit_name(self, obj: StayVisit) -> str:
        return _unit_and_look_name(obj.unit, obj.look, fallback="")

    def _phone_open(self, obj: StayVisit) -> bool:
        return obj.status == StayVisit.Status.ACCEPTED

    def get_reason_text(self, obj: StayVisit) -> str:
        from apps.stay.visits import guest_reason_text  # noqa: PLC0415

        return guest_reason_text(obj) if obj.status == StayVisit.Status.DECLINED else ""


class PartnerStayVisitSerializer(StayVisitSerializer):
    """The host's view: who is coming, with their number, and the reason the host gave."""

    shows_owner = True

    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone_number", read_only=True)

    class Meta(StayVisitSerializer.Meta):
        fields = (
            *StayVisitSerializer.Meta.fields,
            "customer_name",
            "customer_phone",
            "decline_reason",
            "decline_note",
        )


class StayGstPriceSerializer(serializers.Serializer[dict[str, Any]]):
    """A price as the buyer sees it before paying: before GST, the GST, and the total."""

    base_paise = serializers.IntegerField()
    gst_rate_bps = serializers.IntegerField(help_text="1800 = 18%. 0 when GST is off.")
    gst_paise = serializers.IntegerField()
    total_paise = serializers.IntegerField()


class StayPlanPeriodPriceSerializer(StayGstPriceSerializer):
    period = serializers.ChoiceField(choices=("MONTHLY", "QUARTERLY", "ANNUAL"))
    days = serializers.IntegerField()


class StaySubscriptionPlanSerializer(serializers.ModelSerializer[StaySubscriptionPlan]):
    period_prices = serializers.SerializerMethodField(
        help_text="Every period this plan is sold for, with GST, cheapest period first."
    )

    class Meta:
        model = StaySubscriptionPlan
        fields = (
            "id",
            "code",
            "name",
            "price_paise",
            "quarterly_price_paise",
            "annual_price_paise",
            "period_prices",
            "duration_days",
            "max_properties",
            "max_rooms",
            "included_featured_slots",
            "capabilities",
            "details",
            "is_active",
            "created_at",
            "updated_at",
        )

    @extend_schema_field(StayPlanPeriodPriceSerializer(many=True))
    def get_period_prices(self, obj: StaySubscriptionPlan) -> list[dict[str, Any]]:
        from apps.stay.monetisation import gst_breakup  # noqa: PLC0415
        from apps.stay.services import plan_period_price  # noqa: PLC0415

        rows = []
        for period in ("MONTHLY", "QUARTERLY", "ANNUAL"):
            found = plan_period_price(obj, period)
            if found is not None:
                rows.append({"period": period, "days": found[1], **gst_breakup(found[0])})
        return rows


class OpsCreateStaySubscriptionPlanSerializer(serializers.ModelSerializer[StaySubscriptionPlan]):
    class Meta:
        model = StaySubscriptionPlan
        fields = (
            "code",
            "name",
            "price_paise",
            "duration_days",
            "quarterly_price_paise",
            "annual_price_paise",
            "max_properties",
            "max_rooms",
            "included_featured_slots",
            "capabilities",
            "details",
            "is_active",
        )


class OpsUpdateStaySubscriptionPlanSerializer(serializers.ModelSerializer[StaySubscriptionPlan]):
    class Meta:
        model = StaySubscriptionPlan
        fields = (
            "name",
            "price_paise",
            "duration_days",
            "quarterly_price_paise",
            "annual_price_paise",
            "max_properties",
            "max_rooms",
            "included_featured_slots",
            "capabilities",
            "details",
            "is_active",
        )


class StaySubscriptionSerializer(serializers.ModelSerializer[StaySubscription]):
    plan = StaySubscriptionPlanSerializer(read_only=True)
    payment_attempt_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = StaySubscription
        fields: tuple[str, ...] = (
            "id",
            "plan",
            "payment_attempt_id",
            "status",
            "period",
            "base_paise",
            "gst_paise",
            "starts_at",
            "ends_at",
            "grace_ends_at",
            "created_at",
        )


class HostPlanUsageSerializer(serializers.Serializer[dict[str, Any]]):
    active_properties = serializers.IntegerField()
    property_limit = serializers.IntegerField(allow_null=True, help_text="Null means no limit.")
    active_rooms = serializers.IntegerField(help_text="Rooms across the host's live properties.")
    room_limit = serializers.IntegerField(allow_null=True, help_text="Null means no limit.")
    featured_slots = serializers.IntegerField()
    featured_slots_assigned = serializers.IntegerField()


class StayFeaturedOptionSerializer(StayGstPriceSerializer):
    days = serializers.IntegerField()


class StartFeaturedSlotPurchaseSerializer(serializers.Serializer[dict[str, Any]]):
    days = serializers.IntegerField(
        required=False, help_text="One of the featured options' days. Defaults to the longest."
    )


class HostSubscriptionStatusSerializer(serializers.Serializer[dict[str, Any]]):
    subscription = StaySubscriptionSerializer(allow_null=True)
    available_plans = StaySubscriptionPlanSerializer(many=True)
    live_properties_count = serializers.IntegerField()
    max_properties = serializers.IntegerField()
    usage = HostPlanUsageSerializer()
    free_property_limit = serializers.IntegerField()
    free_room_limit = serializers.IntegerField()
    featured_slot_price_paise = serializers.IntegerField()
    featured_slot_days = serializers.IntegerField()
    featured_options = StayFeaturedOptionSerializer(many=True)
    trial_available = serializers.BooleanField(help_text="The one free trial is still unused.")
    trial_days = serializers.IntegerField()
    trial_plan_name = serializers.CharField(allow_blank=True)


class StartStaySubscriptionPurchaseSerializer(serializers.Serializer[dict[str, Any]]):
    plan_id = serializers.UUIDField()
    period = serializers.ChoiceField(
        choices=("MONTHLY", "QUARTERLY", "ANNUAL"), required=False, default="MONTHLY"
    )


# ---------------------------------------------------------------------------------------------
# Monetisation
# ---------------------------------------------------------------------------------------------

UNLOCK_ACTIONS = ("UNLOCKED", "UNAVAILABLE", "SIGN_IN", "USE_FREE", "USE_PLAN", "BUY_PLAN")


class StayUnlockStateSerializer(serializers.Serializer[dict[str, Any]]):
    is_unlocked = serializers.BooleanField()
    next_action = serializers.ChoiceField(
        choices=UNLOCK_ACTIONS, help_text="What the Contact Owner button does next."
    )
    free_remaining = serializers.IntegerField()
    plan_credits_remaining = serializers.IntegerField()
    plan_ends_at = serializers.DateTimeField(allow_null=True)
    plan_name = serializers.CharField(allow_blank=True)


class StayOwnerContactSerializer(serializers.Serializer[dict[str, Any]]):
    property_name = serializers.CharField()
    owner_name = serializers.CharField(allow_blank=True)
    phone = serializers.CharField(allow_blank=True)
    whatsapp = serializers.CharField(allow_blank=True)
    address = serializers.CharField(allow_blank=True)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, allow_null=True)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, allow_null=True)


class StayContactSerializer(serializers.Serializer[dict[str, Any]]):
    unlock_state = StayUnlockStateSerializer()
    contact = StayOwnerContactSerializer(allow_null=True)


class StayContactPlanSerializer(serializers.ModelSerializer[StayContactPlan]):
    price = serializers.SerializerMethodField(help_text="The package price with its GST.")

    class Meta:
        model = StayContactPlan
        fields = ("id", "code", "name", "price_paise", "price", "credits", "validity_days")

    @extend_schema_field(StayGstPriceSerializer)
    def get_price(self, obj: StayContactPlan) -> dict[str, int]:
        from apps.stay.monetisation import gst_breakup  # noqa: PLC0415

        return gst_breakup(obj.price_paise)


class OpsStayContactPlanSerializer(serializers.ModelSerializer[StayContactPlan]):
    class Meta:
        model = StayContactPlan
        fields = (
            "id",
            "code",
            "name",
            "price_paise",
            "credits",
            "validity_days",
            "is_active",
            "sort_order",
        )
        read_only_fields = ("id",)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        for field in ("price_paise", "credits", "validity_days"):
            if field in attrs and attrs[field] <= 0:
                raise serializers.ValidationError({field: ["Must be more than zero."]})
        return attrs


class StartContactPlanPurchaseSerializer(serializers.Serializer[dict[str, Any]]):
    plan_id = serializers.UUIDField()
    property_id = serializers.UUIDField(help_text="Unlocked as soon as the payment is captured.")


class StayContactPassSerializer(serializers.ModelSerializer[StayContactPass]):
    plan_name = serializers.SerializerMethodField()
    payment_attempt_id = serializers.UUIDField(read_only=True, allow_null=True)
    credits_remaining = serializers.IntegerField(read_only=True)
    payment_summary = PaymentSummaryField(load=summaries_of("payment_attempt_id"))

    class Meta:
        model = StayContactPass
        fields = (
            "id",
            "plan_name",
            "payment_attempt_id",
            "status",
            "credits_total",
            "credits_used",
            "credits_remaining",
            "base_paise",
            "gst_paise",
            "starts_at",
            "ends_at",
            "payment_summary",
        )

    def get_plan_name(self, obj: StayContactPass) -> str:
        return obj.plan.name if obj.plan else "Replacement credit"


class StayContactBalanceSerializer(serializers.Serializer[dict[str, Any]]):
    free_remaining = serializers.IntegerField()
    plan_credits_remaining = serializers.IntegerField()
    plan_ends_at = serializers.DateTimeField(allow_null=True)
    plan_name = serializers.CharField(allow_blank=True)
    unlocked_count = serializers.IntegerField()


class MyStayUnlockSerializer(serializers.ModelSerializer[StayContactUnlock]):
    property_slug = serializers.CharField(source="property.slug", read_only=True)
    public_title = serializers.SerializerMethodField()
    still_listed = serializers.SerializerMethodField()
    contact = serializers.SerializerMethodField()

    class Meta:
        model = StayContactUnlock
        fields = (
            "id",
            "property",
            "property_slug",
            "public_title",
            "still_listed",
            "contact",
            "source",
            "flagged_at",
            "credit_replaced_at",
            "created_at",
        )

    def get_public_title(self, obj: StayContactUnlock) -> str:
        return public_title(obj.property)

    def get_still_listed(self, obj: StayContactUnlock) -> bool:
        return obj.property.public_state == "PUBLISHED"

    @extend_schema_field(StayOwnerContactSerializer)
    def get_contact(self, obj: StayContactUnlock) -> dict[str, Any]:
        from apps.stay.monetisation import contact_details  # noqa: PLC0415

        return dict(StayOwnerContactSerializer(contact_details(obj.property)).data)


class FlagUnlockSerializer(serializers.Serializer[dict[str, Any]]):
    reason = serializers.CharField(max_length=240, allow_blank=True, required=False, default="")


class OpsStayUnlockSerializer(serializers.ModelSerializer[StayContactUnlock]):
    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_phone = serializers.CharField(source="customer.phone_number", read_only=True)
    property_title = serializers.CharField(source="property.title", read_only=True)

    class Meta:
        model = StayContactUnlock
        fields = (
            "id",
            "customer",
            "customer_name",
            "customer_phone",
            "property",
            "property_title",
            "source",
            "flagged_at",
            "flag_reason",
            "credit_replaced_at",
            "created_at",
        )


class StayMonetizationSettingsSerializer(serializers.ModelSerializer[StayMonetizationSettings]):
    class Meta:
        model = StayMonetizationSettings
        fields = (
            "free_contacts",
            "daily_unlock_limit",
            "free_property_limit",
            "free_room_limit",
            "grace_days",
            "trial_plan",
            "trial_days",
            "gst_enabled",
            "gst_rate_bps",
            "featured_slot_price_paise",
            "featured_slot_days",
            "featured_short_price_paise",
            "featured_short_days",
            "updated_at",
        )
        read_only_fields = ("updated_at",)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if "gst_rate_bps" in attrs and attrs["gst_rate_bps"] > 5000:  # noqa: PLR2004
            raise serializers.ValidationError({"gst_rate_bps": ["Enter a rate of 50% or less."]})
        for field in (
            "featured_slot_price_paise",
            "featured_slot_days",
            "featured_short_price_paise",
            "featured_short_days",
            "daily_unlock_limit",
        ):
            if field in attrs and attrs[field] <= 0:
                raise serializers.ValidationError({field: ["Must be more than zero."]})
        return attrs


class StayFeaturedSlotSerializer(serializers.ModelSerializer[StayFeaturedSlot]):
    property_title = serializers.CharField(source="property.title", read_only=True, default="")
    payment_attempt_id = serializers.UUIDField(read_only=True, allow_null=True)
    reassign_available_at = serializers.SerializerMethodField()

    class Meta:
        model = StayFeaturedSlot
        fields = (
            "id",
            "source",
            "status",
            "property",
            "property_title",
            "assigned_at",
            "reassign_available_at",
            "payment_attempt_id",
            "days",
            "base_paise",
            "gst_paise",
            "starts_at",
            "ends_at",
        )

    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_reassign_available_at(self, obj: StayFeaturedSlot) -> Any:
        from apps.stay.monetisation import FEATURED_REASSIGN_COOLDOWN  # noqa: PLC0415

        if obj.assigned_at is None:
            return None
        available = obj.assigned_at + FEATURED_REASSIGN_COOLDOWN
        return available if available > timezone.now() else None


class AssignFeaturedSlotSerializer(serializers.Serializer[dict[str, Any]]):
    property_id = serializers.UUIDField(allow_null=True, help_text="Null empties the slot.")


class OpsStaySubscriptionSerializer(StaySubscriptionSerializer):
    host_name = serializers.CharField(source="host.display_name", read_only=True)
    host_phone = serializers.CharField(source="host.user.phone_number", read_only=True)

    class Meta(StaySubscriptionSerializer.Meta):
        fields = (*StaySubscriptionSerializer.Meta.fields, "host_name", "host_phone")


class StayBookingSerializer(serializers.Serializer[Any]):
    """One offline booking (enquiry, visit or manual) with what the card may do next."""

    id = serializers.UUIDField()
    source = serializers.ChoiceField(choices=("ENQUIRY", "VISIT", "MANUAL"))  # type: ignore[assignment]
    #: BOOKED, COMPLETED, CANCELLED or NO_SHOW.
    status = serializers.ChoiceField(choices=("BOOKED", "COMPLETED", "CANCELLED", "NO_SHOW"))
    #: UPCOMING, ONGOING or ENDED, from the dates.
    phase = serializers.ChoiceField(choices=("UPCOMING", "ONGOING", "ENDED"))
    property_id = serializers.UUIDField()
    property_title = serializers.CharField()
    unit_id = serializers.UUIDField()
    unit_name = serializers.CharField()
    room_id = serializers.UUIDField()
    room_number = serializers.CharField()
    bed = serializers.IntegerField(allow_null=True)
    bed_label = serializers.CharField()
    check_in = serializers.DateField()
    check_out = serializers.DateField(allow_null=True)
    #: The move-out is a placeholder from before dated bookings.
    needs_dates = serializers.BooleanField()
    guest_name = serializers.CharField()
    guest_phone = serializers.CharField()
    note = serializers.CharField()
    enquiry_id = serializers.UUIDField(allow_null=True)
    visit_id = serializers.UUIDField(allow_null=True)
    #: Which of extend, set_move_out, complete, cancel, no_show apply now.
    actions = serializers.ListField(child=serializers.CharField())
    monthly = serializers.BooleanField()
    created_at = serializers.DateTimeField()

    @staticmethod
    def row(hold: Any) -> dict[str, Any]:
        from apps.stay import bookings  # noqa: PLC0415
        from apps.stay.inventory import bed_label  # noqa: PLC0415

        return {
            "id": hold.id,
            "source": hold.source,
            "status": bookings.booking_status(hold),
            "phase": bookings.phase(hold),
            "property_id": hold.property_id,
            "property_title": hold.property.title,
            "unit_id": hold.unit_id,
            "unit_name": hold.unit.name,
            "room_id": hold.room_id,
            "room_number": hold.room.number,
            "bed": hold.bed,
            "bed_label": bed_label(hold.bed),
            "check_in": hold.check_in,
            "check_out": hold.check_out,
            "needs_dates": hold.needs_dates,
            "guest_name": bookings.guest_name(hold),
            "guest_phone": bookings.guest_phone(hold),
            "note": hold.manual.note if hold.manual is not None else "",
            "enquiry_id": hold.enquiry_id,
            "visit_id": hold.visit_id,
            "actions": bookings.available_actions(hold),
            "monthly": bookings.is_monthly(hold.property, enquiry=hold.enquiry),
            "created_at": hold.created_at,
        }

    def to_representation(self, instance: Any) -> dict[str, Any]:
        data = instance if isinstance(instance, dict) else self.row(instance)
        return dict(super().to_representation(data))


class BookingDatesSerializer(serializers.Serializer[dict[str, Any]]):
    """Room, bed and dates of a new booking. ``check_out`` empty = open-ended monthly stay."""

    room_id = serializers.UUIDField(required=False, allow_null=True)
    #: 1-based bed in a shared room; empty for the whole room.
    bed = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=50)
    check_in = serializers.DateField(required=False, allow_null=True)
    check_out = serializers.DateField(required=False, allow_null=True)


class ManualBookingCreateSerializer(BookingDatesSerializer):
    property_id = serializers.UUIDField()
    room_id = serializers.UUIDField()
    check_in = serializers.DateField()
    guest_name = serializers.CharField(max_length=120)
    guest_phone = serializers.CharField(max_length=20)
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")


class BookingActionSerializer(serializers.Serializer[dict[str, Any]]):
    #: For extend / set_move_out. Empty on a monthly stay makes it open-ended.
    check_out = serializers.DateField(required=False, allow_null=True)


class OpsBookingActionSerializer(BookingActionSerializer):
    reason = serializers.CharField(max_length=240)


class OpsReviewActionSerializer(serializers.Serializer[dict[str, Any]]):
    reason = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")


class HostPaymentSerializer(serializers.Serializer[dict[str, Any]]):
    """One payment a host made to the platform: a plan or a featured slot."""

    id = serializers.UUIDField()
    invoice_number = serializers.CharField(allow_null=True)
    document_id = serializers.UUIDField(allow_null=True)
    base_paise = serializers.IntegerField()
    gst_paise = serializers.IntegerField()
    credit_notes = serializers.ListField(child=serializers.DictField())
    kind = serializers.ChoiceField(choices=("PLAN", "FEATURED_SLOT"))
    item = serializers.CharField()
    #: For a featured slot: the property in it now, if any.
    detail = serializers.CharField(allow_blank=True)
    amount_paise = serializers.IntegerField()
    refunded_paise = serializers.IntegerField()
    paid_at = serializers.DateTimeField()
    starts_at = serializers.DateTimeField(allow_null=True)
    ends_at = serializers.DateTimeField(allow_null=True)
    status = serializers.CharField()
    #: The payment reference to quote to support.
    reference = serializers.CharField()


class OpsStayPricingChangeSerializer(serializers.Serializer[Any]):
    """One Operations edit to a Stays price, limit or tax setting."""

    id = serializers.UUIDField()
    created_at = serializers.DateTimeField()
    actor_name = serializers.SerializerMethodField()
    actor_phone = serializers.SerializerMethodField()
    object_type = serializers.CharField()
    object_name = serializers.SerializerMethodField()
    changes = serializers.SerializerMethodField(
        help_text='Each changed field: {"old": ..., "new": ...}.'
    )

    def get_actor_name(self, obj: Any) -> str:
        return str(getattr(obj.actor, "full_name", "") or "") if obj.actor else ""

    def get_actor_phone(self, obj: Any) -> str:
        return str(getattr(obj.actor, "phone_number", "") or "") if obj.actor else ""

    def get_object_name(self, obj: Any) -> str:
        return str((obj.metadata or {}).get("name", ""))

    @extend_schema_field(serializers.DictField(child=serializers.DictField()))
    def get_changes(self, obj: Any) -> dict[str, Any]:
        return dict((obj.metadata or {}).get("changes", {}))

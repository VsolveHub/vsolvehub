from collections.abc import Sequence
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.commerce.serializers import PriceLineSerializer
from apps.commerce.services.customer_payments import rental_price_lines
from apps.commerce.services.payment_summary import PaymentSummary, payment_summaries
from apps.commerce.summary_serializers import PaymentSummaryField
from apps.locations.nearby import DISTANCE_KM, distance_of
from apps.locations.pins import combine_pin, directions_url, latitude_field, longitude_field
from apps.rental.models import (
    AssetReservation,
    RentalAsset,
    RentalAssetMedia,
    RentalBooking,
    RentalDeposit,
    RentalTransportRequest,
)
from apps.rental.pickup_address import pickup_address_payload
from apps.rental.pickup_hours import MAX_CLOSED_DATES, payload_from_rows
from apps.rental.services import booking_amount_due


class PickupAddressSerializer(serializers.Serializer[dict[str, Any]]):
    """Where a Self Pickup customer collects the item. ``maps_url`` opens Google Maps."""

    partner_name = serializers.CharField()
    line = serializers.CharField()
    area = serializers.CharField()
    city = serializers.CharField()
    pincode = serializers.CharField()
    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, allow_null=True, help_text="The owner's pin, or null."
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, allow_null=True, help_text="The owner's pin, or null."
    )
    maps_url = serializers.CharField(
        help_text="Google Maps link: the pin when there is one, else a search for the address. "
        "Empty if neither."
    )


class PickupPinFields(serializers.Serializer[dict[str, Any]]):
    """The owner's map pin for the pickup address.

    Send ``pickup_latitude`` and ``pickup_longitude`` together. Two nulls clear the pin; leaving
    both out of an edit keeps it. One without the other is a 400 (``pin_incomplete``).
    """

    pickup_latitude = latitude_field()
    pickup_longitude = longitude_field()

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = super().validate(attrs)
        combine_pin(
            attrs, latitude="pickup_latitude", longitude="pickup_longitude", into="pickup_pin"
        )
        return attrs


class PickupDaySerializer(serializers.Serializer[dict[str, Any]]):
    weekday = serializers.IntegerField(min_value=0, max_value=6, help_text="Monday = 0.")
    day_name = serializers.CharField(read_only=True)
    is_open = serializers.BooleanField()
    opens_at = serializers.CharField(allow_null=True, help_text="HH:MM, 24-hour. Null if closed.")
    closes_at = serializers.CharField(allow_null=True, help_text="HH:MM, 24-hour. Null if closed.")


class PickupHoursSerializer(serializers.Serializer[dict[str, Any]]):
    is_set = serializers.BooleanField(help_text="False until the owner saves their hours.")
    days = PickupDaySerializer(many=True)
    summary = serializers.CharField(help_text='e.g. "Mon-Sat 9 AM-9 PM · Sun 9 AM-6 PM".')
    closed_dates = serializers.ListField(
        child=serializers.DateField(),
        help_text="Upcoming dates with no pickups or returns, whatever the weekly hours say.",
    )


class PickupDayInputSerializer(serializers.Serializer[dict[str, Any]]):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    opens_at = serializers.TimeField()
    closes_at = serializers.TimeField()


class PickupHoursUpdateSerializer(serializers.Serializer[dict[str, Any]]):
    """The open days only. A day left out is closed.

    ``closed_dates`` replaces the owner's closed dates when sent; leaving it out keeps them.
    """

    days = PickupDayInputSerializer(many=True)
    closed_dates = serializers.ListField(
        child=serializers.DateField(), required=False, max_length=MAX_CLOSED_DATES
    )


def _pickup_hours(asset: RentalAsset) -> dict[str, Any]:
    return payload_from_rows(
        list(asset.partner.rental_pickup_days.all()),
        list(asset.partner.rental_pickup_closed_dates.all()),
    )


class RentalAssetMediaSerializer(serializers.ModelSerializer[RentalAssetMedia]):
    image_url = serializers.CharField(source="url", read_only=True)
    sort_order = serializers.IntegerField(source="display_order", read_only=True)

    class Meta:
        model = RentalAssetMedia
        fields = ("id", "url", "image_url", "caption", "display_order", "sort_order", "created_at")


class RentalAssetSerializer(serializers.ModelSerializer[RentalAsset]):
    public_state = serializers.CharField(read_only=True)
    partner_name = serializers.CharField(source="partner.display_name", read_only=True)
    partner_id = serializers.UUIDField(source="partner.id", read_only=True)
    media = RentalAssetMediaSerializer(many=True, read_only=True)
    reserved_ranges = serializers.SerializerMethodField()
    pickup_address = serializers.SerializerMethodField()
    distance_km = serializers.SerializerMethodField()

    @extend_schema_field(DISTANCE_KM)
    def get_distance_km(self, asset: RentalAsset) -> float | None:
        return distance_of(asset)

    @extend_schema_field(PickupAddressSerializer)
    def get_pickup_address(self, asset: RentalAsset) -> dict[str, Any]:
        return pickup_address_payload(asset)

    def get_reserved_ranges(self, asset: RentalAsset) -> list[dict[str, str]]:
        today = timezone.localdate()
        return [
            {
                "start_date": r.start_date.isoformat(),
                "end_date": r.end_date.isoformat(),
            }
            for r in asset.reservations.filter(
                status__in=[AssetReservation.Status.CONFIRMED, AssetReservation.Status.TENTATIVE],
                end_date__gte=today,
            )
        ]

    class Meta:
        model = RentalAsset
        fields: tuple[str, ...] = (
            "id",
            "slug",
            "title",
            "description",
            "location_text",
            "daily_rate_paise",
            "deposit_paise",
            "quantity_available",
            "condition_grade",
            "current_status",
            "moderation_status",
            "public_state",
            "partner_id",
            "partner_name",
            "variant",
            "structured_fields",
            "media",
            "reserved_ranges",
            "pickup_address_line",
            "pickup_area",
            "pickup_city",
            "pickup_pincode",
            "pickup_latitude",
            "pickup_longitude",
            "pickup_address",
            "delivery_available",
            "distance_km",
            "created_at",
        )
        read_only_fields: tuple[str, ...] = fields


class RentalAssetDetailSerializer(RentalAssetSerializer):
    """One item's page: adds the owner's pickup hours."""

    pickup_hours = serializers.SerializerMethodField()

    class Meta(RentalAssetSerializer.Meta):
        fields = (*RentalAssetSerializer.Meta.fields, "pickup_hours")
        read_only_fields = fields

    @extend_schema_field(PickupHoursSerializer)
    def get_pickup_hours(self, asset: RentalAsset) -> dict[str, Any]:
        return _pickup_hours(asset)


class OpsRentalAssetSerializer(RentalAssetSerializer):
    """Operations' view of a listing: adds the owner's phone.

    The phone lives only here. The base serializer answers signed-out browsers.
    """

    partner_phone = serializers.CharField(source="partner.user.phone_number", read_only=True)

    class Meta(RentalAssetSerializer.Meta):
        fields = (*RentalAssetSerializer.Meta.fields, "partner_phone")
        read_only_fields = fields


class RentalPhotoUploadSerializer(serializers.Serializer[dict[str, Any]]):
    upload_id = serializers.UUIDField()
    url = serializers.URLField()
    original_name = serializers.CharField()


class CreateAssetSerializer(PickupPinFields):
    variant_id = serializers.UUIDField()
    title = serializers.CharField(max_length=180)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    location_text = serializers.CharField(
        max_length=180, required=False, allow_blank=True, default=""
    )
    daily_rate_paise = serializers.IntegerField(min_value=1)
    deposit_paise = serializers.IntegerField(min_value=0)
    quantity_available = serializers.IntegerField(min_value=1, required=False, default=1)
    asset_identifier = serializers.CharField(required=False, allow_blank=True, default="")
    structured_fields = serializers.JSONField(required=False, default=dict)
    pickup_address_line = serializers.CharField(
        max_length=240, required=False, allow_blank=True, default=""
    )
    pickup_area = serializers.CharField(
        max_length=120, required=False, allow_blank=True, default=""
    )
    pickup_city = serializers.CharField(
        max_length=120, required=False, allow_blank=True, default=""
    )
    pickup_pincode = serializers.CharField(
        max_length=6, required=False, allow_blank=True, default=""
    )
    delivery_available = serializers.BooleanField(required=False, default=False)
    media = serializers.ListField(child=serializers.DictField(), required=False, default=list)
    image_urls = serializers.ListField(
        child=serializers.CharField(min_length=1),
        min_length=1,
        max_length=8,
    )


class RentalAssetMediaCreateSerializer(serializers.Serializer[dict[str, Any]]):
    url = serializers.URLField(max_length=1024, required=False)
    image_url = serializers.URLField(max_length=1024, required=False)
    caption = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")
    display_order = serializers.IntegerField(required=False, default=0)
    sort_order = serializers.IntegerField(required=False, default=0)


class RentalTaxonomyVariantSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    code = serializers.CharField()
    asset_schema = serializers.JSONField()
    default_deposit_paise = serializers.IntegerField()


class RentalTaxonomyServiceSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    slug = serializers.CharField()
    variants = RentalTaxonomyVariantSerializer(many=True)


class RentalTaxonomySubcategorySerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    name = serializers.CharField()
    slug = serializers.CharField()
    services = RentalTaxonomyServiceSerializer(many=True)


class DeliveryAddressSerializer(serializers.Serializer[dict[str, Any]]):
    line = serializers.CharField(max_length=240)
    area = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=120)
    pincode = serializers.CharField(max_length=6)
    contact_phone = serializers.CharField(max_length=20)
    #: The saved address's map pin, sent together or not at all. The owner's directions link
    #: routes to it.
    latitude = latitude_field()
    longitude = longitude_field()

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = super().validate(attrs)
        if (attrs.get("latitude") is None) != (attrs.get("longitude") is None):
            raise serializers.ValidationError(
                {"latitude": "Send the pin's latitude and longitude together."},
                code="pin_incomplete",
            )
        return attrs


class CreateBookingSerializer(serializers.Serializer[dict[str, Any]]):
    asset_id = serializers.UUIDField()
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    quantity = serializers.IntegerField(min_value=1, required=False, default=1)
    pickup_or_delivery_mode = serializers.ChoiceField(
        choices=RentalBooking.Mode.choices, required=False, default=RentalBooking.Mode.PICKUP
    )
    #: Required for DELIVERY; ignored for PICKUP.
    delivery_address = DeliveryAddressSerializer(required=False)
    delivery_note = serializers.CharField(
        max_length=480, required=False, allow_blank=True, default=""
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    #: Self pickup only: a delivery booking is paid later, when the price is accepted.
    coupon_code = serializers.CharField(max_length=20, required=False, allow_blank=True)
    coin_burn_amount = serializers.IntegerField(min_value=0, required=False)
    expected_to_pay_paise = serializers.IntegerField(min_value=0, required=False)


class RentalTransportSerializer(serializers.ModelSerializer[RentalTransportRequest]):
    max_quotes = serializers.SerializerMethodField()

    class Meta:
        model = RentalTransportRequest
        fields = (
            "id",
            "status",
            "trip",
            "customer_note",
            "reject_note",
            "decline_reason",
            "quote_paise",
            "quote_note",
            "quote_count",
            "max_quotes",
            "respond_by",
            "requested_at",
            "quoted_at",
            "accepted_at",
            "delivered_at",
        )
        read_only_fields = fields

    def get_max_quotes(self, _request: RentalTransportRequest) -> int:
        return RentalTransportRequest.MAX_QUOTES


class TransportQuoteSerializer(serializers.Serializer[dict[str, Any]]):
    amount_paise = serializers.IntegerField(min_value=1)
    trip = serializers.ChoiceField(choices=RentalTransportRequest.Trip.choices)
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")


class TransportNoteSerializer(serializers.Serializer[dict[str, Any]]):
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")


class CustomerTransportActionSerializer(TransportNoteSerializer):
    """`accept` and `switch-to-pickup` start the payment, so they take a coupon and V Coins."""

    coupon_code = serializers.CharField(max_length=20, required=False, allow_blank=True)
    coin_burn_amount = serializers.IntegerField(min_value=0, required=False)
    expected_to_pay_paise = serializers.IntegerField(min_value=0, required=False)


class OpsRentalBookingCancelSerializer(serializers.Serializer[dict[str, Any]]):
    reason = serializers.CharField(
        max_length=240, help_text="Why Operations cancelled. Kept in the access log."
    )


class OpsRentalDisputeDecisionSerializer(serializers.Serializer[dict[str, Any]]):
    decision = serializers.ChoiceField(choices=["APPROVE", "REJECT"])


class OpsRentalDisputePhotoSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.CharField()
    url = serializers.CharField()


class OpsRentalDisputeSerializer(serializers.Serializer[dict[str, Any]]):
    """One disputed rental, with what the deposit holds and what the owner asked to keep."""

    booking_id = serializers.CharField()
    asset_title = serializers.CharField()
    partner_name = serializers.CharField()
    reason = serializers.CharField(allow_blank=True)
    deposit_amount_paise = serializers.IntegerField()
    requested_consume_paise = serializers.IntegerField()
    consumed_paise = serializers.IntegerField()
    deposit_status = serializers.CharField()
    awaiting_decision = serializers.BooleanField()
    photos = OpsRentalDisputePhotoSerializer(many=True)


class PartnerBookingActionSerializer(serializers.Serializer[dict[str, Any]]):
    pin = serializers.CharField(required=False, allow_blank=True, default="")
    reason = serializers.CharField(required=False, allow_blank=True, default="")
    # Optional partial deposit consume for dispute-deposit. Default 0 = dispute
    # without consuming; only amounts > 0 consume held deposit (never silent full).
    consume_paise = serializers.IntegerField(min_value=0, required=False, default=0)
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        default=list,
        max_length=5,
    )


class UpdateAssetSerializer(PickupPinFields):
    """Fields the owner can edit on an existing ad. All optional — only sent fields change."""

    title = serializers.CharField(max_length=180, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    daily_rate_paise = serializers.IntegerField(min_value=1, required=False)
    deposit_paise = serializers.IntegerField(min_value=0, required=False)
    location_text = serializers.CharField(max_length=180, required=False)
    quantity_available = serializers.IntegerField(min_value=1, required=False)
    structured_fields = serializers.JSONField(required=False)
    pickup_address_line = serializers.CharField(max_length=240, required=False, allow_blank=True)
    pickup_area = serializers.CharField(max_length=120, required=False, allow_blank=True)
    pickup_city = serializers.CharField(max_length=120, required=False, allow_blank=True)
    pickup_pincode = serializers.CharField(max_length=6, required=False, allow_blank=True)
    delivery_available = serializers.BooleanField(required=False)


class RentalDepositSerializer(serializers.ModelSerializer[RentalDeposit]):
    payment_attempt_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = RentalDeposit
        fields = (
            "id",
            "amount_paise",
            "status",
            "consumed_paise",
            "requested_consume_paise",
            "provider_note",
            "payment_attempt_id",
        )


class RentalVehicleTimesSerializer(serializers.Serializer[Any]):
    """Set on a self-drive rental, which has its own page (`/me/rentals/vehicles/{id}`)."""

    id = serializers.UUIDField(source="asset_id")
    starts_at = serializers.DateTimeField(source="vehicle_rental.starts_at")
    ends_at = serializers.DateTimeField(source="vehicle_rental.ends_at")
    days = serializers.IntegerField(source="vehicle_rental.days")


#: The owner's exact place in a listing, blank until a vehicle rental is paid for.
_HIDDEN_PLACE: dict[str, Any] = {
    "pickup_address_line": "",
    "pickup_pincode": "",
    "pickup_latitude": None,
    "pickup_longitude": None,
}
_HIDDEN_ADDRESS: dict[str, Any] = {
    "line": "",
    "pincode": "",
    "latitude": None,
    "longitude": None,
    "maps_url": "",
}


def _rental_payments(rows: Sequence[RentalBooking]) -> dict[UUID, PaymentSummary]:
    return payment_summaries({row.id: [row.deposit.payment_attempt_id] for row in rows})


class RentalBookingBaseSerializer(serializers.ModelSerializer[RentalBooking]):
    """What both sides read. How the renter paid is not here: it is private to them."""

    #: The customer's own view. The owner and Operations always see the address.
    hides_unpaid_vehicle_address = True

    asset = RentalAssetSerializer(read_only=True)
    deposit = RentalDepositSerializer(read_only=True)
    handover_pin = serializers.SerializerMethodField()
    quantity = serializers.SerializerMethodField()
    transport = serializers.SerializerMethodField()
    pickup_hours = serializers.SerializerMethodField()
    amount_due_paise = serializers.SerializerMethodField()
    vehicle = serializers.SerializerMethodField(help_text="Null for tools and appliances.")

    class Meta:
        model = RentalBooking
        fields: tuple[str, ...] = (
            "id",
            "status",
            "start_date",
            "end_date",
            "quantity",
            "price_paise",
            "platform_fee_percent",
            "platform_fee_paise",
            "pickup_or_delivery_mode",
            "delivery_address",
            "transport_paise",
            "transport_fee_percent",
            "transport_fee_paise",
            "amount_due_paise",
            "transport",
            "pickup_hours",
            "notes",
            "asset",
            "deposit",
            "handover_pin",
            "vehicle",
            "created_at",
        )

    def to_representation(self, booking: RentalBooking) -> dict[str, Any]:
        data = super().to_representation(booking)
        if (
            self.hides_unpaid_vehicle_address
            and data["vehicle"] is not None
            and booking.status
            in (
                RentalBooking.Status.AWAITING_TRANSPORT_QUOTE,
                RentalBooking.Status.PENDING_PAYMENT,
                RentalBooking.Status.CANCELLED,
            )
        ):
            address = {**data["asset"]["pickup_address"], **_HIDDEN_ADDRESS}
            data["asset"] = {**data["asset"], **_HIDDEN_PLACE, "pickup_address": address}
        return data

    @extend_schema_field(RentalVehicleTimesSerializer(allow_null=True))
    def get_vehicle(self, booking: RentalBooking) -> dict[str, Any] | None:
        if not hasattr(booking, "vehicle_rental"):
            return None
        return dict(RentalVehicleTimesSerializer(booking).data)

    @extend_schema_field(RentalTransportSerializer(allow_null=True))
    def get_transport(self, booking: RentalBooking) -> dict[str, Any] | None:
        try:
            request = booking.transport
        except RentalTransportRequest.DoesNotExist:
            return None
        return dict(RentalTransportSerializer(request).data)

    @extend_schema_field(PickupHoursSerializer)
    def get_pickup_hours(self, booking: RentalBooking) -> dict[str, Any]:
        return _pickup_hours(booking.asset)

    @extend_schema_field(serializers.IntegerField())
    def get_amount_due_paise(self, booking: RentalBooking) -> int:
        """Rent + platform fee + deposit + agreed transport: the one charge for this booking."""
        return booking_amount_due(booking)

    def get_quantity(self, booking: RentalBooking) -> int:
        line = booking.lines.order_by("id").first()
        if line is None:
            return 1
        return int(line.quantity or 1)

    def get_handover_pin(self, booking: RentalBooking) -> str | None:
        """Plaintext PIN for the customer only, once the booking is paid/active."""
        request = self.context.get("request")
        if request is None or not getattr(request, "user", None):
            return None
        user = request.user
        if not user.is_authenticated or user.id != booking.customer_id:
            return None
        if booking.status not in (
            RentalBooking.Status.CONFIRMED,
            RentalBooking.Status.HANDOVER,
        ):
            return None
        if hasattr(booking, "vehicle_rental"):
            # A vehicle's code is shown only once its condition is agreed at the handover.
            return None
        return booking.handover_pin_hash or None


class RentalBookingSerializer(RentalBookingBaseSerializer):
    """The renter's view of the booking."""

    #: What was really paid and what came back, the deposit included.
    payment_summary = PaymentSummaryField(load=_rental_payments)
    price_lines = serializers.SerializerMethodField()

    class Meta(RentalBookingBaseSerializer.Meta):
        fields = (*RentalBookingBaseSerializer.Meta.fields, "price_lines", "payment_summary")

    @extend_schema_field(PriceLineSerializer(many=True))
    def get_price_lines(self, booking: RentalBooking) -> list[dict[str, Any]]:
        """The bill line by line. The lines add up to `amount_due_paise`."""
        lines = rental_price_lines(
            rent_paise=int(booking.price_paise),
            fee_paise=int(booking.platform_fee_paise),
            transport_paise=int(booking.transport_paise),
            deposit_paise=int(booking.deposit.amount_paise) if booking.deposit_id else 0,
        )
        return [dict(PriceLineSerializer(line).data) for line in lines]


class PartnerRentalBookingSerializer(RentalBookingBaseSerializer):
    """The owner's view of the booking: includes renter's name and phone to coordinate."""

    hides_unpaid_vehicle_address = False
    customer_name = serializers.SerializerMethodField()
    customer_phone = serializers.SerializerMethodField()
    #: A route to the customer's delivery pin, for the owner on the way. Empty for pickup, and
    #: for a delivery address that has no pin.
    delivery_directions_url = serializers.SerializerMethodField()

    class Meta(RentalBookingBaseSerializer.Meta):
        fields = (
            *RentalBookingBaseSerializer.Meta.fields,
            "customer_name",
            "customer_phone",
            "delivery_directions_url",
        )

    def get_delivery_directions_url(self, booking: RentalBooking) -> str:
        address = booking.delivery_address or {}
        try:
            latitude = Decimal(str(address["latitude"]))
            longitude = Decimal(str(address["longitude"]))
        except (KeyError, InvalidOperation):
            return ""
        return directions_url(latitude, longitude)

    def get_customer_name(self, booking: RentalBooking) -> str:
        customer = booking.customer
        return (
            getattr(customer, "display_name", "")
            or getattr(customer, "full_name", "")
            or getattr(customer, "first_name", "Customer")
        )

    def get_customer_phone(self, booking: RentalBooking) -> str | None:
        customer = booking.customer
        return getattr(customer, "phone", None) or getattr(customer, "phone_number", None)


class OpsRentalVehicleSerializer(serializers.Serializer[Any]):
    """What Operations sees of a self-drive rental beside the ordinary booking."""

    reference = serializers.CharField(help_text="The number the customer and partner see.")
    registration_number = serializers.CharField()
    licence_added = serializers.BooleanField(help_text="The customer paid with a licence.")
    licence_mismatch = serializers.BooleanField(
        help_text="The partner says the original does not match. The handover is on hold."
    )
    ended_by = serializers.CharField(
        allow_blank=True,
        help_text="CUSTOMER, PARTNER, OPERATIONS, PAYMENT_TIME or REQUEST_ENDED. Blank: not ended.",
    )
    cancel_reason = serializers.CharField(allow_blank=True)


class OpsRentalBookingSerializer(PartnerRentalBookingSerializer):
    """Operations' view of a booking: both parties, so a cancel or a dispute call has a name."""

    partner_name = serializers.CharField(source="asset.partner.display_name", read_only=True)
    partner_id = serializers.UUIDField(source="asset.partner_id", read_only=True)
    payment_summary = PaymentSummaryField(load=_rental_payments)
    vehicle_details = serializers.SerializerMethodField(help_text="Null for tools and appliances.")

    class Meta(PartnerRentalBookingSerializer.Meta):
        fields = (
            *PartnerRentalBookingSerializer.Meta.fields,
            "payment_summary",
            "partner_id",
            "partner_name",
            "vehicle_details",
        )

    @extend_schema_field(OpsRentalVehicleSerializer(allow_null=True))
    def get_vehicle_details(self, booking: RentalBooking) -> dict[str, Any] | None:
        from apps.rental.vehicles.booking_serializers import operations_details  # noqa: PLC0415

        if not hasattr(booking, "vehicle_rental"):
            return None
        return dict(OpsRentalVehicleSerializer(operations_details(booking)).data)


class RentalEstimateRequestSerializer(serializers.Serializer[dict[str, Any]]):
    asset_id = serializers.UUIDField()
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    quantity = serializers.IntegerField(min_value=1, required=False, default=1)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["end_date"] <= attrs["start_date"]:
            raise serializers.ValidationError({"end_date": "End date must be after start date."})
        return attrs


class RentalEstimateSerializer(serializers.Serializer[Any]):
    """What these dates cost, before any transport. Booking them charges the same amounts."""

    lines = PriceLineSerializer(many=True)
    total_paise = serializers.IntegerField()


class RentalPlatformFeeSerializer(serializers.Serializer[dict[str, Any]]):
    percent = serializers.IntegerField(min_value=0, max_value=100)
    transport_fee_percent = serializers.IntegerField(
        read_only=True,
        help_text="Commission on an owner's transport price. 0 means the owner keeps all of it.",
    )


class RentalPlatformFeeVersionSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField()
    version = serializers.IntegerField()
    percent = serializers.IntegerField()
    effective_from = serializers.DateTimeField()
    approval_reference = serializers.CharField()
    created_by_name = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField()

    def get_created_by_name(self, version: Any) -> str:
        return version.created_by.full_name if version.created_by else ""


class OpsRentalPlatformFeeSerializer(serializers.Serializer[Any]):
    percent = serializers.IntegerField(help_text="In force now. 0 when no version is.")
    current = RentalPlatformFeeVersionSerializer(allow_null=True)
    upcoming = RentalPlatformFeeVersionSerializer(
        many=True, help_text="Scheduled, not yet in force. Soonest first; can be withdrawn."
    )
    history = RentalPlatformFeeVersionSerializer(
        many=True, help_text="Earlier versions, newest first."
    )


class RentalPlatformFeeScheduleSerializer(serializers.Serializer[Any]):
    percent = serializers.IntegerField(min_value=0, max_value=100)
    approval_reference = serializers.CharField(max_length=120)
    effective_from = serializers.DateTimeField(
        required=False, help_text="When it takes effect. Leave out to take effect now."
    )


class RentalModerationSerializer(serializers.Serializer[dict[str, Any]]):
    action = serializers.ChoiceField(choices=["APPROVE", "REJECT", "REMOVE", "REINSTATE"])
    reason = serializers.CharField(max_length=480)

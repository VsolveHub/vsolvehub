"""A vehicle rental as the customer, the partner and Operations see it."""

from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Final

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.serializers import PaymentFundingRequestSerializer
from apps.locations.pins import directions_url
from apps.rental.models import RentalBooking, RentalTransportRequest
from apps.rental.pickup_address import pickup_address_payload
from apps.rental.serializers import (
    DeliveryAddressSerializer,
    PickupAddressSerializer,
    RentalTransportSerializer,
)
from apps.rental.services import _customer_name, booking_amount_due
from apps.rental.vehicles.availability import MAX_RENTAL_DAYS
from apps.rental.vehicles.bookings import (
    CUSTOMER_TABS,
    PAID_STATUSES,
    PARTNER_TABS,
    has_lapsed,
    reference_of,
)
from apps.rental.vehicles.kinds import VehicleKind
from apps.rental.vehicles.listings import display_number
from apps.rental.vehicles.models import RentalExtension, RentalVehicle, VehicleBooking
from apps.rental.vehicles.serializers import photos_of

_Status = RentalBooking.Status

#: How a rental ended before it started.
PAYMENT_TIME: Final = "PAYMENT_TIME"
REQUEST_ENDED: Final = "REQUEST_ENDED"
ENDINGS: Final = (*VehicleBooking.CancelledBy.values, PAYMENT_TIME, REQUEST_ENDED)

CANCELLABLE: Final = (
    _Status.AWAITING_TRANSPORT_QUOTE,
    _Status.PENDING_PAYMENT,
    _Status.CONFIRMED,
)


# Requests -------------------------------------------------------------------------------------


class VehicleBookSerializer(PaymentFundingRequestSerializer):
    starts_at = serializers.DateTimeField(help_text="Collection time, on the hour or half hour.")
    days = serializers.IntegerField(
        min_value=1, max_value=MAX_RENTAL_DAYS, help_text="24-hour days."
    )
    mode = serializers.ChoiceField(
        choices=RentalBooking.Mode.choices, default=RentalBooking.Mode.PICKUP
    )
    terms_accepted = serializers.BooleanField(
        default=False, help_text="Needed to pay, so not for a delivery request."
    )
    delivery_address = DeliveryAddressSerializer(required=False)
    delivery_note = serializers.CharField(
        max_length=480, required=False, allow_blank=True, default=""
    )


class VehicleDeliveryAnswerSerializer(PaymentFundingRequestSerializer):
    action = serializers.ChoiceField(
        choices=("accept", "reject", "collect"),
        help_text="`accept` the price and `collect` it yourself instead both start the payment.",
    )
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")
    terms_accepted = serializers.BooleanField(
        default=False, help_text="Needed for `accept` and `collect`."
    )


class VehicleCancelSerializer(serializers.Serializer[Any]):
    reason = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")


class CustomerVehicleTabSerializer(serializers.Serializer[Any]):
    tab = serializers.ChoiceField(choices=tuple(CUSTOMER_TABS), default="upcoming")


class PartnerVehicleTabSerializer(serializers.Serializer[Any]):
    tab = serializers.ChoiceField(choices=tuple(PARTNER_TABS), default="requests")


# Answers --------------------------------------------------------------------------------------


class BookedVehicleSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField(source="pk")
    title = serializers.CharField(source="asset.title")
    kind = serializers.ChoiceField(choices=VehicleKind.choices)
    fuel = serializers.ChoiceField(choices=RentalVehicle.Fuel.choices)
    gearbox = serializers.ChoiceField(choices=RentalVehicle.Gearbox.choices)
    seats = serializers.IntegerField(allow_null=True)
    engine_cc = serializers.IntegerField(allow_null=True)
    cover_url = serializers.SerializerMethodField()

    def get_cover_url(self, vehicle: RentalVehicle) -> str:
        photos = photos_of(vehicle)
        return photos[0]["url"] if photos else ""


class VehicleRentalEndSerializer(serializers.Serializer[Any]):
    by = serializers.ChoiceField(
        choices=ENDINGS,
        help_text="Who cancelled it, or `PAYMENT_TIME` / `REQUEST_ENDED` when nobody did.",
    )
    reason = serializers.CharField(allow_blank=True)


class VehicleRefundSerializer(serializers.Serializer[Any]):
    amount_paise = serializers.IntegerField(help_text="Money going back, without V Coins.")
    done = serializers.BooleanField(help_text="The bank has it. False: on its way.")


def _transport_of(booking: RentalBooking) -> RentalTransportRequest | None:
    return getattr(booking, "transport", None)


def _attempt_of(booking: RentalBooking) -> PaymentAttempt | None:
    return booking.deposit.payment_attempt


def _is_paid(booking: RentalBooking) -> bool:
    return booking.status in PAID_STATUSES


def _how_it_ended(booking: RentalBooking) -> dict[str, str] | None:
    if has_lapsed(booking):
        return {"by": REQUEST_ENDED, "reason": ""}
    if booking.status != _Status.CANCELLED:
        return None
    rental = booking.vehicle_rental
    if rental.cancelled_by:
        return {"by": rental.cancelled_by, "reason": rental.cancel_reason}
    # Nobody cancelled it. Money that still arrives afterwards is refunded, and changes nothing.
    return {"by": PAYMENT_TIME if _attempt_of(booking) else REQUEST_ENDED, "reason": ""}


def operations_details(booking: RentalBooking) -> dict[str, Any]:
    """`OpsRentalVehicleSerializer`'s fields."""
    ended = _how_it_ended(booking)
    return {
        "reference": reference_of(booking.pk),
        "registration_number": display_number(booking.asset.vehicle.registration_number),
        "licence_added": booking.vehicle_rental.licence_id is not None,
        "licence_mismatch": (
            booking.status == _Status.CONFIRMED
            and booking.vehicle_rental.licence_mismatch_at is not None
        ),
        "ended_by": ended["by"] if ended else "",
        "cancel_reason": ended["reason"] if ended else "",
    }


class VehicleRentalSerializer(serializers.Serializer[Any]):
    """What every side sees. The amounts are the ones agreed when it was booked."""

    id = serializers.UUIDField()
    reference = serializers.SerializerMethodField(help_text='The number to read out: "VR1A2B3C4D".')
    status = serializers.ChoiceField(choices=RentalBooking.Status.choices)
    mode = serializers.ChoiceField(
        choices=RentalBooking.Mode.choices, source="pickup_or_delivery_mode"
    )
    starts_at = serializers.DateTimeField(source="vehicle_rental.starts_at")
    ends_at = serializers.DateTimeField(source="vehicle_rental.ends_at")
    days = serializers.IntegerField(source="vehicle_rental.days")
    vehicle = BookedVehicleSerializer(source="asset.vehicle")
    daily_rate_paise = serializers.IntegerField(source="vehicle_rental.daily_rate_paise")
    rent_paise = serializers.IntegerField(source="price_paise")
    platform_fee_percent = serializers.IntegerField()
    platform_fee_paise = serializers.IntegerField()
    deposit_paise = serializers.IntegerField(source="deposit.amount_paise")
    delivery_paise = serializers.SerializerMethodField(
        help_text="The accepted delivery price, or the one waiting for an answer. Else 0."
    )
    total_paise = serializers.SerializerMethodField(
        help_text="Rent, fee, deposit and `delivery_paise`, before any coupon or V Coins."
    )
    delivery_address = serializers.SerializerMethodField()
    delivery = serializers.SerializerMethodField()
    paid_at = serializers.SerializerMethodField()
    can_cancel = serializers.SerializerMethodField()
    ended = serializers.SerializerMethodField()
    refund = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField()

    def get_reference(self, booking: RentalBooking) -> str:
        return reference_of(booking.pk)

    def _waiting_price(self, booking: RentalBooking) -> int:
        transport = _transport_of(booking)
        waiting = (
            booking.status == _Status.AWAITING_TRANSPORT_QUOTE
            and transport is not None
            and transport.status == RentalTransportRequest.Status.QUOTED
        )
        return int(transport.quote_paise or 0) if waiting and transport else 0

    def get_delivery_paise(self, booking: RentalBooking) -> int:
        return int(booking.transport_paise) + self._waiting_price(booking)

    def get_total_paise(self, booking: RentalBooking) -> int:
        return booking_amount_due(booking) + self._waiting_price(booking)

    @extend_schema_field(DeliveryAddressSerializer(allow_null=True))
    def get_delivery_address(self, booking: RentalBooking) -> dict[str, Any] | None:
        if booking.pickup_or_delivery_mode != RentalBooking.Mode.DELIVERY:
            return None
        return dict(booking.delivery_address)

    @extend_schema_field(RentalTransportSerializer(allow_null=True))
    def get_delivery(self, booking: RentalBooking) -> dict[str, Any] | None:
        transport = _transport_of(booking)
        if transport is None or booking.pickup_or_delivery_mode != RentalBooking.Mode.DELIVERY:
            return None
        return dict(RentalTransportSerializer(transport).data)

    def get_paid_at(self, booking: RentalBooking) -> datetime | None:
        attempt = _attempt_of(booking)
        return attempt.captured_at if attempt else None

    def get_can_cancel(self, booking: RentalBooking) -> bool:
        return booking.status in CANCELLABLE and not has_lapsed(booking)

    @extend_schema_field(VehicleRentalEndSerializer(allow_null=True))
    def get_ended(self, booking: RentalBooking) -> dict[str, str] | None:
        return _how_it_ended(booking)

    @extend_schema_field(VehicleRefundSerializer(allow_null=True))
    def get_refund(self, booking: RentalBooking) -> dict[str, Any] | None:
        """The full refund of a cancelled rental. A deposit's own refund comes with the return."""
        attempt = _attempt_of(booking)
        if attempt is None or booking.status != _Status.CANCELLED:
            return None
        refunds = [r for r in attempt.refunds.all() if r.status != Refund.Status.FAILED]
        if not refunds:
            return None
        money = sum(
            refund.amount_paise - refund.coupon_share_paise - refund.coin_share_paise
            for refund in refunds
        )
        return {
            "amount_paise": money,
            "done": all(refund.status == Refund.Status.SUCCEEDED for refund in refunds),
        }


class CustomerVehicleRentalSerializer(VehicleRentalSerializer):
    """The customer's own rental. The address and the partner's phone come after payment."""

    payment_attempt_id = serializers.UUIDField(source="deposit.payment_attempt_id", allow_null=True)
    pay_by = serializers.SerializerMethodField(help_text="Set while a payment is waiting.")
    to_pay_paise = serializers.SerializerMethodField(
        help_text="For a waiting payment: what is left after any coupon and V Coins. Else 0."
    )
    paid_paise = serializers.SerializerMethodField(
        help_text="Money the customer paid, without a coupon or V Coins."
    )
    partner_name = serializers.CharField(source="asset.partner.display_name")
    partner_phone = serializers.SerializerMethodField(help_text="Empty until it is paid for.")
    area = serializers.CharField(source="asset.pickup_area")
    city = serializers.CharField(source="asset.pickup_city")
    collection = serializers.SerializerMethodField(
        help_text="The exact place. Null until it is paid for."
    )

    def get_pay_by(self, booking: RentalBooking) -> datetime | None:
        attempt = _attempt_of(booking)
        waiting = booking.status == _Status.PENDING_PAYMENT and attempt is not None
        return attempt.expires_at if waiting and attempt else None

    def get_to_pay_paise(self, booking: RentalBooking) -> int:
        attempt = _attempt_of(booking)
        if attempt is None or booking.status != _Status.PENDING_PAYMENT:
            return 0
        return attempt.gateway_amount_paise

    def get_paid_paise(self, booking: RentalBooking) -> int:
        attempt = _attempt_of(booking)
        if attempt is None or attempt.captured_at is None:
            return 0
        # Days added later were paid for separately.
        extended = sum(
            extension.total_paise
            for extension in RentalExtension.objects.filter(
                rental_id=booking.pk, status=RentalExtension.Status.PAID
            )
        )
        return attempt.gateway_amount_paise + attempt.wallet_reserved_paise + extended

    def get_partner_phone(self, booking: RentalBooking) -> str:
        return str(booking.asset.partner.user.phone_number) if _is_paid(booking) else ""

    @extend_schema_field(PickupAddressSerializer(allow_null=True))
    def get_collection(self, booking: RentalBooking) -> dict[str, Any] | None:
        if not _is_paid(booking):
            return None
        return dict(PickupAddressSerializer(pickup_address_payload(booking.asset)).data)


def _delivery_directions(booking: RentalBooking) -> str:
    try:
        return directions_url(
            Decimal(str(booking.delivery_address["latitude"])),
            Decimal(str(booking.delivery_address["longitude"])),
        )
    except (KeyError, InvalidOperation):
        return ""


class PartnerVehicleRentalSerializer(VehicleRentalSerializer):
    """The partner's side: their vehicle's number, who is coming and what they earn."""

    registration_number = serializers.SerializerMethodField()
    customer_name = serializers.SerializerMethodField()
    customer_phone = serializers.CharField(source="customer.phone_number")
    licence_added = serializers.SerializerMethodField(
        help_text="The customer paid with a licence. The partner checks the original."
    )
    earn_paise = serializers.SerializerMethodField(
        help_text="The rent and the accepted delivery price, less any commission on delivery."
    )
    collection = serializers.SerializerMethodField(help_text="The partner's own address.")
    delivery_directions_url = serializers.SerializerMethodField(
        help_text="A route to the customer's pin. Empty without one."
    )

    def get_registration_number(self, booking: RentalBooking) -> str:
        return display_number(booking.asset.vehicle.registration_number)

    def get_customer_name(self, booking: RentalBooking) -> str:
        return _customer_name(booking.customer)

    def get_licence_added(self, booking: RentalBooking) -> bool:
        return booking.vehicle_rental.licence_id is not None

    def get_earn_paise(self, booking: RentalBooking) -> int:
        return (
            int(booking.price_paise)
            + int(booking.transport_paise)
            - int(booking.transport_fee_paise)
        )

    @extend_schema_field(PickupAddressSerializer())
    def get_collection(self, booking: RentalBooking) -> dict[str, Any]:
        return dict(PickupAddressSerializer(pickup_address_payload(booking.asset)).data)

    def get_delivery_directions_url(self, booking: RentalBooking) -> str:
        return _delivery_directions(booking)

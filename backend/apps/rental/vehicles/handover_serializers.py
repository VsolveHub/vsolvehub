"""The handover as the partner and the customer see it."""

from typing import Any

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.rental.models import RentalBooking
from apps.rental.vehicles import handover
from apps.rental.vehicles.conditions import photo_links
from apps.rental.vehicles.licences import MISMATCH
from apps.rental.vehicles.listings import ANGLES, display_number
from apps.rental.vehicles.models import (
    ConditionPhoto,
    ConditionRecord,
    LicenceClass,
    VehiclePaper,
)

MAX_ODOMETER_KM = 2_000_000
_ON_RENT = RentalBooking.Status.HANDOVER


# Requests -------------------------------------------------------------------------------------


class ConditionPhotoUploadSerializer(serializers.Serializer[Any]):
    """The photo about to be sent, declared first so that what arrives can be compared with it."""

    content_type = serializers.CharField(max_length=120, help_text="JPEG or PNG.")
    size_bytes = serializers.IntegerField(min_value=1)
    sha256 = serializers.RegexField(r"^[0-9a-f]{64}$", max_length=64)


class PartnerConditionPhotoUploadSerializer(ConditionPhotoUploadSerializer):
    angle = serializers.ChoiceField(choices=ANGLES)


class ConditionPhotoUploadGrantSerializer(serializers.Serializer[Any]):
    photo_id = serializers.UUIDField()
    upload_url = serializers.CharField(help_text="PUT the photo here.")
    expires_at = serializers.DateTimeField()
    max_bytes = serializers.IntegerField()


class LicenceCheckSerializer(serializers.Serializer[Any]):
    matches = serializers.BooleanField(
        help_text="False puts the handover on hold and tells Operations."
    )


class ConditionRecordRequestSerializer(serializers.Serializer[Any]):
    odometer_km = serializers.IntegerField(min_value=0, max_value=MAX_ODOMETER_KM)
    fuel_percent = serializers.IntegerField(
        min_value=0, max_value=100, help_text="Fuel, or battery for an electric vehicle."
    )
    marks = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")
    items = serializers.ListField(
        child=serializers.ChoiceField(choices=handover.ITEMS), required=False, default=list
    )
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(),
        max_length=len(ANGLES),
        help_text="One for each of `angles`. An update may send photos of the last record again.",
    )


class HandoverCodeSerializer(serializers.Serializer[Any]):
    code = serializers.RegexField(r"^\d{4}$", help_text="The customer's collection code.")


class ConditionAnswerSerializer(serializers.Serializer[Any]):
    record_id = serializers.UUIDField(help_text="The record on the customer's screen.")
    matches = serializers.BooleanField()
    difference = serializers.CharField(
        max_length=480,
        required=False,
        allow_blank=True,
        default="",
        help_text="Needed when it does not match.",
    )
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(),
        max_length=handover.MAX_CUSTOMER_PHOTOS,
        required=False,
        default=list,
        help_text="Anything the partner missed.",
    )


# Answers --------------------------------------------------------------------------------------


class ConditionPhotoSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField()
    angle = serializers.ChoiceField(choices=ANGLES)
    taken_by = serializers.ChoiceField(choices=ConditionPhoto.TakenBy.choices)
    url = serializers.CharField(
        allow_null=True, help_text="Works for 10 minutes. Null when storage is down."
    )


class ConditionRecordSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField()
    revision = serializers.IntegerField(help_text="Goes up when the partner updates the record.")
    odometer_km = serializers.IntegerField()
    fuel_percent = serializers.IntegerField()
    marks = serializers.CharField(allow_blank=True)
    items = serializers.ListField(child=serializers.ChoiceField(choices=handover.ITEMS))
    recorded_at = serializers.DateTimeField()
    answer = serializers.ChoiceField(choices=ConditionRecord.Answer.choices)
    difference = serializers.CharField(allow_blank=True)
    photos = serializers.SerializerMethodField()

    @extend_schema_field(ConditionPhotoSerializer(many=True))
    def get_photos(self, record: ConditionRecord) -> list[dict[str, Any]]:
        return list(ConditionPhotoSerializer(photo_links(record), many=True).data)


class _HandoverSerializer(serializers.Serializer[Any]):
    """Needs `record`, the newest condition record or None, in the context."""

    step = serializers.SerializerMethodField(help_text="What has to happen next.")
    condition = serializers.SerializerMethodField(help_text="The newest record.")
    handed_over_at = serializers.DateTimeField(source="vehicle_rental.handed_over_at")

    def _record(self) -> ConditionRecord | None:
        record: ConditionRecord | None = self.context["record"]
        return record

    @extend_schema_field(serializers.ChoiceField(choices=handover.STEPS))
    def get_step(self, booking: RentalBooking) -> str:
        return handover.step_of(booking, self._record())

    @extend_schema_field(ConditionRecordSerializer(allow_null=True))
    def get_condition(self, _booking: RentalBooking) -> dict[str, Any] | None:
        record = self._record()
        return dict(ConditionRecordSerializer(record).data) if record else None


class PartnerHandoverSerializer(_HandoverSerializer):
    blocked = serializers.SerializerMethodField(
        help_text=(
            "Why the handover can't go on now: `handover_too_early`, `handover_too_late`, "
            "`handover_not_out`, `vehicle_papers_expired`, `licence_mismatch` or "
            "`handover_not_open`. Empty when it can."
        )
    )
    angles = serializers.SerializerMethodField(help_text="The photos this vehicle needs, in order.")
    items = serializers.SerializerMethodField(help_text="What can be handed over with it.")

    def get_blocked(self, booking: RentalBooking) -> str:
        reason = handover.closed_reason(booking)
        return reason.code if reason else ""

    @extend_schema_field(serializers.ListField(child=serializers.ChoiceField(choices=ANGLES)))
    def get_angles(self, booking: RentalBooking) -> list[str]:
        return list(handover.angles_for(booking.asset.vehicle))

    @extend_schema_field(
        serializers.ListField(child=serializers.ChoiceField(choices=handover.ITEMS))
    )
    def get_items(self, booking: RentalBooking) -> list[str]:
        return list(handover.items_for(booking.asset.vehicle))


class CustomerHandoverSerializer(_HandoverSerializer):
    on_hold = serializers.SerializerMethodField(
        help_text="Support is looking at a problem with the licence check."
    )
    code = serializers.SerializerMethodField(
        help_text="The collection code. Empty until the condition is confirmed, and once used."
    )
    registration_number = serializers.SerializerMethodField(
        help_text="Empty unless the vehicle is with the customer."
    )
    km_included = serializers.SerializerMethodField(
        help_text="For the whole rental. Null: unlimited."
    )
    extra_km_paise = serializers.IntegerField(source="vehicle_rental.extra_km_paise")

    def get_on_hold(self, booking: RentalBooking) -> bool:
        reason = handover.closed_reason(booking)
        return reason is not None and reason.code == MISMATCH

    def get_code(self, booking: RentalBooking) -> str:
        return handover.code_for_customer(booking, self._record())

    def get_registration_number(self, booking: RentalBooking) -> str:
        if booking.status != _ON_RENT:
            return ""
        return display_number(booking.asset.vehicle.registration_number)

    def get_km_included(self, booking: RentalBooking) -> int | None:
        rental = booking.vehicle_rental
        return rental.km_limit_per_day * rental.days if rental.km_limit_per_day else None


class HandoverLicenceSerializer(serializers.Serializer[Any]):
    """What the customer typed and sent, for the partner to compare with the original licence."""

    name = serializers.CharField()
    number = serializers.CharField(help_text='Part of it: "TS 09 •••• 2481".')
    licence_class = serializers.ChoiceField(
        choices=LicenceClass.choices, help_text="What this vehicle needs."
    )
    expires_on = serializers.DateField()
    date_of_birth = serializers.DateField()
    photo_url = serializers.CharField(
        allow_null=True, help_text="The front. Works for 10 minutes. Null when storage is down."
    )


class CarriedPaperSerializer(serializers.Serializer[Any]):
    kind = serializers.ChoiceField(choices=VehiclePaper.Kind.choices)
    expires_on = serializers.DateField()
    content_type = serializers.CharField()
    url = serializers.CharField(
        allow_null=True, help_text="Works for 10 minutes. Null when storage is down."
    )


def handover_data(serializer: type[_HandoverSerializer], booking: RentalBooking) -> dict[str, Any]:
    context = {"record": handover.latest_record(booking)}
    return dict(serializer(booking, context=context).data)

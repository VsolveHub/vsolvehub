from datetime import date
from typing import Any

from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.rental.serializers import PickupPinFields
from apps.rental.vehicles.kinds import VehicleKind
from apps.rental.vehicles.listings import (
    CAR_FEATURES,
    LISTING_STATES,
    MAX_PHOTOS,
    PHOTO_ANGLES,
    display_number,
    listing_state,
    missing_for_review,
)
from apps.rental.vehicles.models import RentalVehicle, VehiclePaper
from apps.rental.vehicles.papers import PAPER_STATES, current_papers, paper_state, paper_url
from apps.rental.vehicles.rules import MINIMUM_AGE

_ANGLE_OF = {label: angle for angle, label in PHOTO_ANGLES.items()}

#: `PositiveSmallIntegerField` and `PositiveIntegerField` limits in PostgreSQL.
SMALL_MAX = 32767
INTEGER_MAX = 2147483647


class SelfDriveAccessSerializer(serializers.Serializer[Any]):
    open = serializers.BooleanField(
        help_text=(
            "Whether self-drive rentals are open to the caller. False hides every self-drive "
            "entry; before launch only listed testers get true."
        )
    )


class SelfDriveRuleValuesSerializer(serializers.Serializer[Any]):
    grace_minutes = serializers.IntegerField(
        min_value=0,
        max_value=SMALL_MAX,
        help_text="Free time after the return time before the late fee starts.",
    )
    late_fee_per_hour_paise = serializers.IntegerField(
        min_value=0,
        max_value=INTEGER_MAX,
        help_text="Starting late fee filled in for partners. They can change it per vehicle.",
    )
    free_cancel_hours = serializers.IntegerField(
        min_value=0,
        max_value=SMALL_MAX,
        help_text="Free cancellation ends this many hours before collection. 0: at handover.",
    )
    late_cancel_refund_percent = serializers.IntegerField(
        min_value=0,
        max_value=100,
        help_text="Share of the rent refunded once free cancellation has ended.",
    )
    minimum_age_car = serializers.IntegerField(min_value=MINIMUM_AGE, max_value=100)
    minimum_age_two_wheeler = serializers.IntegerField(min_value=MINIMUM_AGE, max_value=100)
    booking_gap_minutes = serializers.IntegerField(
        min_value=0,
        max_value=SMALL_MAX,
        help_text="Time kept free between two bookings of the same vehicle.",
    )
    inspection_hours = serializers.IntegerField(
        min_value=1,
        max_value=SMALL_MAX,
        help_text="The partner must inspect within this many hours of the return.",
    )
    charge_reply_hours = serializers.IntegerField(
        min_value=1,
        max_value=SMALL_MAX,
        help_text="The customer must reply to a charge within this many hours.",
    )


class SelfDriveRulesVersionSerializer(SelfDriveRuleValuesSerializer):
    id = serializers.UUIDField()
    version = serializers.IntegerField()
    effective_from = serializers.DateTimeField()
    approval_reference = serializers.CharField()
    created_by_name = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField()

    def get_created_by_name(self, version: Any) -> str:
        return version.created_by.full_name if version.created_by else ""


class OpsSelfDriveRulesSerializer(serializers.Serializer[Any]):
    current = SelfDriveRulesVersionSerializer(allow_null=True)
    upcoming = SelfDriveRulesVersionSerializer(
        many=True, help_text="Scheduled, not yet started. Soonest first; can be withdrawn."
    )
    history = SelfDriveRulesVersionSerializer(many=True, help_text="Earlier, newest first.")


class SelfDriveRulesScheduleSerializer(SelfDriveRuleValuesSerializer):
    approval_reference = serializers.CharField(max_length=120)
    effective_from = serializers.DateTimeField(
        required=False, help_text="When the rules start. Leave out to start now."
    )


# Listing a vehicle ---------------------------------------------------------------------------


class VehiclePhotoSerializer(serializers.Serializer[Any]):
    url = serializers.CharField(max_length=1024)
    angle = serializers.ChoiceField(choices=list(PHOTO_ANGLES))


class VehicleWriteSerializer(PickupPinFields):
    """What a partner types about a vehicle. On an edit, only the fields sent are changed."""

    kind = serializers.ChoiceField(choices=VehicleKind.choices)
    make = serializers.CharField(max_length=60)
    model = serializers.CharField(max_length=60)
    year = serializers.IntegerField(min_value=1900, max_value=2200)
    registration_number = serializers.CharField(max_length=20)
    colour = serializers.CharField(max_length=40)
    fuel = serializers.ChoiceField(choices=RentalVehicle.Fuel.choices)
    gearbox = serializers.ChoiceField(choices=RentalVehicle.Gearbox.choices)
    body_type = serializers.ChoiceField(
        choices=RentalVehicle.BodyType.choices,
        required=False,
        allow_blank=True,
        help_text="Cars only, and required for one.",
    )
    seats = serializers.IntegerField(min_value=2, max_value=9, required=False, allow_null=True)
    engine_cc = serializers.IntegerField(
        min_value=40, max_value=2500, required=False, allow_null=True
    )
    features = serializers.ListField(
        child=serializers.ChoiceField(choices=CAR_FEATURES), required=False
    )
    helmet_count = serializers.IntegerField(min_value=0, max_value=4, required=False)
    helmet_sizes = serializers.CharField(max_length=40, required=False, allow_blank=True)
    photos = VehiclePhotoSerializer(
        many=True,
        required=False,
        help_text=f"Up to {MAX_PHOTOS}. Replaces every photo; the first one is the cover.",
    )
    description = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    daily_rate_paise = serializers.IntegerField(
        min_value=100, max_value=INTEGER_MAX, required=False
    )
    deposit_paise = serializers.IntegerField(min_value=0, max_value=INTEGER_MAX, required=False)
    km_limit_per_day = serializers.IntegerField(
        min_value=1,
        max_value=10000,
        required=False,
        allow_null=True,
        help_text="Null: unlimited distance.",
    )
    extra_km_paise = serializers.IntegerField(min_value=0, max_value=INTEGER_MAX, required=False)
    late_fee_per_hour_paise = serializers.IntegerField(
        min_value=0,
        max_value=INTEGER_MAX,
        required=False,
        help_text="Left out of a new vehicle: the platform's starting late fee.",
    )
    pickup_address_line = serializers.CharField(max_length=240, required=False, allow_blank=True)
    pickup_area = serializers.CharField(max_length=120, required=False, allow_blank=True)
    pickup_city = serializers.CharField(max_length=120, required=False, allow_blank=True)
    pickup_pincode = serializers.CharField(max_length=6, required=False, allow_blank=True)
    delivery_available = serializers.BooleanField(required=False)
    go_live_when_approved = serializers.BooleanField(required=False)

    def validate_photos(self, photos: list[dict[str, str]]) -> list[dict[str, str]]:
        if len(photos) > MAX_PHOTOS:
            raise serializers.ValidationError(f"Add up to {MAX_PHOTOS} photos.")
        return photos


class VehiclePaperSerializer(serializers.Serializer[Any]):
    """Where one of the four papers stands. All four are always listed, missing ones too."""

    kind = serializers.ChoiceField(choices=VehiclePaper.Kind.choices)
    name = serializers.CharField()
    state = serializers.ChoiceField(choices=PAPER_STATES)
    paper_id = serializers.UUIDField(allow_null=True)
    expires_on = serializers.DateField(allow_null=True)
    reason = serializers.CharField(help_text="What to fix, when rejected. Else empty.")


def _paper_rows(vehicle: RentalVehicle, today: date) -> list[dict[str, Any]]:
    papers = current_papers(vehicle)
    rows = []
    for kind in VehiclePaper.Kind:
        paper = papers.get(kind.value)
        rows.append(
            {
                "kind": kind.value,
                "name": kind.label,
                "state": paper_state(paper, today),
                "paper_id": paper.pk if paper else None,
                "expires_on": paper.expires_on if paper else None,
                "reason": paper.review_reason if paper else "",
                "paper": paper,
            }
        )
    return rows


def photos_of(vehicle: RentalVehicle) -> list[dict[str, str]]:
    """The photos in order, the cover first."""
    return [
        {"url": media.url, "angle": _ANGLE_OF.get(media.caption, "OTHER")}
        for media in vehicle.asset.media.all()
    ]


class VehicleDetailsSerializer(serializers.Serializer[Any]):
    """A vehicle as its owner and Operations see it, with its number."""

    id = serializers.UUIDField(source="pk")
    title = serializers.CharField(source="asset.title")
    kind = serializers.ChoiceField(choices=VehicleKind.choices)
    make = serializers.CharField()
    model = serializers.CharField()
    year = serializers.IntegerField()
    registration_number = serializers.SerializerMethodField()
    colour = serializers.CharField()
    fuel = serializers.ChoiceField(choices=RentalVehicle.Fuel.choices)
    gearbox = serializers.ChoiceField(choices=RentalVehicle.Gearbox.choices)
    body_type = serializers.ChoiceField(
        choices=RentalVehicle.BodyType.choices, allow_blank=True, help_text="Empty for a bike."
    )
    seats = serializers.IntegerField(allow_null=True)
    engine_cc = serializers.IntegerField(allow_null=True)
    features = serializers.ListField(child=serializers.ChoiceField(choices=CAR_FEATURES))
    helmet_count = serializers.IntegerField()
    helmet_sizes = serializers.CharField()
    photos = serializers.SerializerMethodField()
    description = serializers.CharField(source="asset.description")
    daily_rate_paise = serializers.IntegerField(source="asset.daily_rate_paise")
    deposit_paise = serializers.IntegerField(source="asset.deposit_paise")
    km_limit_per_day = serializers.IntegerField(allow_null=True)
    extra_km_paise = serializers.IntegerField()
    late_fee_per_hour_paise = serializers.IntegerField()
    location_text = serializers.CharField(source="asset.location_text")
    pickup_address_line = serializers.CharField(source="asset.pickup_address_line")
    pickup_area = serializers.CharField(source="asset.pickup_area")
    pickup_city = serializers.CharField(source="asset.pickup_city")
    pickup_pincode = serializers.CharField(source="asset.pickup_pincode")
    pickup_latitude = serializers.DecimalField(
        source="asset.pickup_latitude", max_digits=9, decimal_places=6, allow_null=True
    )
    pickup_longitude = serializers.DecimalField(
        source="asset.pickup_longitude", max_digits=9, decimal_places=6, allow_null=True
    )
    delivery_available = serializers.BooleanField(source="asset.delivery_available")
    go_live_when_approved = serializers.BooleanField()
    submitted_at = serializers.DateTimeField(allow_null=True)

    def get_registration_number(self, vehicle: RentalVehicle) -> str:
        return display_number(vehicle.registration_number)

    @extend_schema_field(VehiclePhotoSerializer(many=True))
    def get_photos(self, vehicle: RentalVehicle) -> list[dict[str, str]]:
        return photos_of(vehicle)


class PartnerVehicleSerializer(VehicleDetailsSerializer):
    state = serializers.SerializerMethodField()
    papers = serializers.SerializerMethodField()
    todo = serializers.SerializerMethodField()
    reason = serializers.CharField(
        source="asset.moderation_reason",
        help_text="What Operations asked to change, while state is CHANGES_NEEDED.",
    )
    has_open_booking = serializers.SerializerMethodField(
        help_text="A vehicle with one cannot be deleted."
    )

    @extend_schema_field(serializers.ChoiceField(choices=LISTING_STATES))
    def get_state(self, vehicle: RentalVehicle) -> str:
        return listing_state(vehicle, timezone.localdate())

    @extend_schema_field(VehiclePaperSerializer(many=True))
    def get_papers(self, vehicle: RentalVehicle) -> list[dict[str, Any]]:
        rows = _paper_rows(vehicle, timezone.localdate())
        return [dict(VehiclePaperSerializer(row).data) for row in rows]

    @extend_schema_field(
        serializers.ListField(
            child=serializers.CharField(),
            help_text="What is still missing before it can be sent for a check.",
        )
    )
    def get_todo(self, vehicle: RentalVehicle) -> list[str]:
        return missing_for_review(vehicle, timezone.localdate())

    def get_has_open_booking(self, vehicle: RentalVehicle) -> bool:
        return bool(getattr(vehicle, "open_bookings", 0))


class VehicleActionSerializer(serializers.Serializer[Any]):
    action = serializers.ChoiceField(choices=("submit", "go-live", "pause"))


class VehiclePaperUploadSerializer(serializers.Serializer[Any]):
    """The file about to be sent, declared first so that what arrives can be compared with it."""

    kind = serializers.ChoiceField(choices=VehiclePaper.Kind.choices)
    content_type = serializers.CharField(max_length=120, help_text="PDF, JPEG or PNG.")
    size_bytes = serializers.IntegerField(min_value=1)
    sha256 = serializers.RegexField(r"^[0-9a-f]{64}$", max_length=64)


class VehiclePaperUploadGrantSerializer(serializers.Serializer[Any]):
    paper_id = serializers.UUIDField()
    upload_url = serializers.CharField(help_text="PUT the file here.")
    upload_token = serializers.CharField()
    expires_at = serializers.DateTimeField()
    max_bytes = serializers.IntegerField()


class VehiclePaperSubmitSerializer(serializers.Serializer[Any]):
    expires_on = serializers.DateField(
        required=False, allow_null=True, help_text="Can be added later, before sending for a check."
    )


class VehiclePaperExpirySerializer(serializers.Serializer[Any]):
    expires_on = serializers.DateField()


# Operations ----------------------------------------------------------------------------------


class OpsVehiclePaperSerializer(VehiclePaperSerializer):
    view_url = serializers.CharField(
        allow_null=True, help_text="Works for 10 minutes. Null when storage is down."
    )
    content_type = serializers.CharField()


class OpsVehicleSerializer(VehicleDetailsSerializer):
    """One vehicle waiting for a check, with links to its papers."""

    revision = serializers.IntegerField(
        help_text="Send it back with the decision: refused if the partner changed something since."
    )
    partner_id = serializers.UUIDField(source="asset.partner_id")
    partner_name = serializers.CharField(source="asset.partner.display_name")
    partner_phone = serializers.CharField(source="asset.partner.user.phone_number")
    papers = serializers.SerializerMethodField()

    @extend_schema_field(OpsVehiclePaperSerializer(many=True))
    def get_papers(self, vehicle: RentalVehicle) -> list[dict[str, Any]]:
        rows = _paper_rows(vehicle, timezone.localdate())
        for row in rows:
            paper = row["paper"]
            row["view_url"] = paper_url(paper) if paper else None
            row["content_type"] = paper.content_type if paper else ""
        return [dict(OpsVehiclePaperSerializer(row).data) for row in rows]


class VehicleDecisionSerializer(serializers.Serializer[Any]):
    action = serializers.ChoiceField(choices=("approve", "reject", "ask-for-paper"))
    revision = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(
        max_length=120, required=False, allow_blank=True, default="", help_text="For reject."
    )
    paper_kinds = serializers.ListField(
        child=serializers.ChoiceField(choices=VehiclePaper.Kind.choices),
        required=False,
        default=list,
        help_text="For ask-for-paper.",
    )
    message = serializers.CharField(
        max_length=340, required=False, allow_blank=True, default="", help_text="For the partner."
    )

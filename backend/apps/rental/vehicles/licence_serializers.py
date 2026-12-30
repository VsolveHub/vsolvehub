from typing import Any

from rest_framework import serializers

from apps.rental.vehicles.availability import MAX_RENTAL_DAYS
from apps.rental.vehicles.kinds import VehicleKind
from apps.rental.vehicles.licences import LICENCE_STATES, PROBLEMS
from apps.rental.vehicles.models import DrivingLicence, LicenceClass, LicencePhoto, RentalVehicle
from apps.rental.vehicles.serializers import photos_of


class LicenceQuerySerializer(serializers.Serializer[Any]):
    """The rental the licence is for. With no `vehicle`: the one a licence was last added for."""

    vehicle = serializers.UUIDField(required=False)
    starts_at = serializers.DateTimeField(required=False)
    days = serializers.IntegerField(min_value=1, max_value=MAX_RENTAL_DAYS, required=False)


class LicenceVehicleSerializer(serializers.Serializer[Any]):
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


class LicenceStatusSerializer(serializers.Serializer[Any]):
    state = serializers.ChoiceField(
        choices=LICENCE_STATES,
        help_text="`NOT_VALID`: there is a licence, but it does not cover this rental.",
    )
    problem = serializers.ChoiceField(
        choices=tuple(PROBLEMS), allow_null=True, help_text="Only for `NOT_VALID`."
    )
    message = serializers.CharField(help_text="What to do, for `NOT_VALID`. Else empty.")
    needed_class = serializers.ChoiceField(choices=LicenceClass.choices, allow_null=True)
    minimum_age = serializers.IntegerField(allow_null=True)
    expires_on = serializers.DateField(allow_null=True)
    vehicle = LicenceVehicleSerializer(allow_null=True)
    starts_at = serializers.DateTimeField(allow_null=True)
    days = serializers.IntegerField(allow_null=True)


class LicencePhotoUploadSerializer(serializers.Serializer[Any]):
    """The photo about to be sent, declared first so that what arrives can be compared with it."""

    side = serializers.ChoiceField(choices=LicencePhoto.Side.choices)
    content_type = serializers.CharField(max_length=120, help_text="JPEG or PNG.")
    size_bytes = serializers.IntegerField(min_value=1)
    sha256 = serializers.RegexField(r"^[0-9a-f]{64}$", max_length=64)


class LicencePhotoUploadGrantSerializer(serializers.Serializer[Any]):
    photo_id = serializers.UUIDField()
    upload_url = serializers.CharField(help_text="PUT the photo here.")
    expires_at = serializers.DateTimeField()
    max_bytes = serializers.IntegerField()


class LicenceSubmitSerializer(serializers.Serializer[Any]):
    vehicle_id = serializers.UUIDField()
    starts_at = serializers.DateTimeField()
    days = serializers.IntegerField(min_value=1, max_value=MAX_RENTAL_DAYS)
    front_id = serializers.UUIDField()
    back_id = serializers.UUIDField()
    licence_number = serializers.CharField(max_length=30)
    expires_on = serializers.DateField()
    date_of_birth = serializers.DateField()


# Operations ----------------------------------------------------------------------------------


class OpsLicenceSerializer(serializers.Serializer[Any]):
    """What the customer typed and sent. Needs `photos` in the context: each side's link."""

    customer_name = serializers.CharField(source="customer.full_name")
    licence_number = serializers.CharField()
    expires_on = serializers.DateField()
    date_of_birth = serializers.DateField()
    licence_class = serializers.ChoiceField(
        choices=LicenceClass.choices, help_text="What the vehicle needs."
    )
    front_url = serializers.SerializerMethodField(
        help_text="Works for 10 minutes. Null when storage is down."
    )
    back_url = serializers.SerializerMethodField(help_text="As `front_url`.")

    def _link(self, side: str) -> str | None:
        photos: dict[str, str | None] = self.context["photos"]
        return photos[side]

    def get_front_url(self, _licence: DrivingLicence) -> str | None:
        return self._link(LicencePhoto.Side.FRONT)

    def get_back_url(self, _licence: DrivingLicence) -> str | None:
        return self._link(LicencePhoto.Side.BACK)

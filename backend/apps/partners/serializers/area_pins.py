"""The Partner's own "Add PIN code" contract (1.162.0): see `services.area_pins`."""

from typing import Any

from rest_framework import serializers

from apps.partners.services.area_pins import AreaPinOutcome

from .onboarding import PartnerAreaRequestSerializer


class PartnerAreaPinAreaSerializer(serializers.Serializer[dict[str, Any]]):
    service_area_id = serializers.UUIDField()
    name = serializers.CharField()


class PartnerAreaPinsSerializer(serializers.Serializer[dict[str, Any]]):
    """Where the Partner works, and the PIN codes still waiting on Operations.

    `requests` holds only waiting rows: `WAITING` (no area yet), `AREA_FULL` (the area takes no new
    partners now) and `READY` (an area opened; adding the PIN again adds it).
    """

    areas = PartnerAreaPinAreaSerializer(many=True)
    requests = PartnerAreaRequestSerializer(many=True)
    #: How many PIN codes may wait at a time, the same limit as at registration.
    max_requests = serializers.IntegerField()


class PartnerAreaPinHoursSerializer(serializers.Serializer[dict[str, Any]]):
    weekday = serializers.IntegerField(min_value=0, max_value=6, help_text="Monday is 0.")
    starts_at = serializers.TimeField()
    ends_at = serializers.TimeField()

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["ends_at"] <= attrs["starts_at"]:
            raise serializers.ValidationError("A day must end after it starts.")
        return attrs


class PartnerAreaPinAddSerializer(serializers.Serializer[dict[str, Any]]):
    postal_code = serializers.RegexField(
        r"^[1-9][0-9]{5}$",
        error_messages={"invalid": "Enter a valid six-digit Indian postal code."},
    )
    #: Sent after a `MOVE_NEEDED` answer, when the Partner said they work from this PIN now.
    move_base = serializers.BooleanField(default=False)
    #: Sent after a `HOURS_NEEDED` answer: the week the Partner confirmed. One window a day, so
    #: at most seven.
    weekly_hours = PartnerAreaPinHoursSerializer(many=True, required=False)
    #: The Partner's position when they used "Use my location". Used as the starting point when a
    #: move is confirmed and it lies inside the PIN; never stored otherwise.
    latitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-90, max_value=90, required=False
    )
    longitude = serializers.DecimalField(
        max_digits=9, decimal_places=6, min_value=-180, max_value=180, required=False
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if ("latitude" in attrs) != ("longitude" in attrs):
            raise serializers.ValidationError("Send both coordinates or neither.")
        days = [row["weekday"] for row in attrs.get("weekly_hours", [])]
        if len(days) != len(set(days)):
            raise serializers.ValidationError({"weekly_hours": ["One window a day."]})
        return attrs


class PartnerAreaPinResultSerializer(serializers.Serializer[Any]):
    """What happened to the PIN code.

    `ADDED`, `REQUESTED` and `AREA_FULL` saved something. `ALREADY_YOURS` and `NOT_ALLOWED`
    (Operations switched the area off for this Partner or declined the PIN, or the area offers
    none of their work) save nothing.
    `MOVE_NEEDED` (farther than the travel distance: send again with `move_base`) and
    `HOURS_NEEDED` (no hours to carry over: send again with `weekly_hours`) save nothing either.
    """

    outcome = serializers.ChoiceField(choices=AreaPinOutcome.choices)
    postal_code = serializers.CharField()
    place = serializers.CharField(allow_null=True)
    area_name = serializers.CharField(allow_null=True)
    distance_km = serializers.IntegerField(allow_null=True)
    base_postal_code = serializers.CharField(allow_blank=True)
    leaving_area_names = serializers.ListField(child=serializers.CharField())

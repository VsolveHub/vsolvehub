"""Serializers for native sign-in."""

from rest_framework import serializers

from apps.identity.serializers import (
    AuthenticatedSessionSerializer,
    OtpVerifySerializer,
)
from apps.mobile.models import PushDevice


class MobileOtpVerifySerializer(OtpVerifySerializer):
    """Same OTP body as the web, with a required installation id."""

    device_identifier = serializers.CharField(
        required=True,
        allow_blank=False,
        max_length=128,
        write_only=True,
    )


class MobileAuthenticatedSessionSerializer(AuthenticatedSessionSerializer):
    session_token = serializers.CharField(read_only=True)


class PushDeviceRegisterSerializer(serializers.Serializer[dict[str, object]]):
    expo_push_token = serializers.CharField(max_length=200)
    app = serializers.ChoiceField(choices=("customer", "partner"))
    platform = serializers.ChoiceField(choices=("ios", "android"))
    app_version = serializers.CharField(max_length=32)

    def validate_expo_push_token(self, value: str) -> str:
        if value.startswith(("ExponentPushToken[", "ExpoPushToken[")):
            return value
        raise serializers.ValidationError("Enter a valid Expo push token.")


class PushDeviceSerializer(serializers.ModelSerializer[PushDevice]):
    class Meta:
        model = PushDevice
        fields = ("id", "app", "platform", "app_version", "last_registered_at")
        read_only_fields = fields


class PushDeviceUnregisterSerializer(serializers.Serializer[dict[str, object]]):
    expo_push_token = serializers.CharField(max_length=200)


class AppConfigQuerySerializer(serializers.Serializer[dict[str, object]]):
    app = serializers.ChoiceField(choices=("customer", "partner"))
    platform = serializers.ChoiceField(choices=("ios", "android"))
    version = serializers.CharField(max_length=32)


class AppConfigSerializer(serializers.Serializer[dict[str, object]]):
    minimum_version = serializers.CharField()
    latest_version = serializers.CharField()
    update_required = serializers.BooleanField()
    store_url = serializers.CharField(allow_blank=True)


class JobAlertHealthSerializer(serializers.Serializer[dict[str, object]]):
    """Whether this Partner's phone is set up to ring for job offers.

    `needs_setup` is the one field the app acts on: true before the Partner has ever heard a test
    alert, and true again when the phone stopped ringing for real offers (`missed_in_a_row`
    reaching the limit). Otherwise the app stays quiet and only checks the phone's own settings.
    """

    confirmed_at = serializers.DateTimeField(allow_null=True)
    native_alerts = serializers.BooleanField()
    missed_in_a_row = serializers.IntegerField(min_value=0)
    needs_setup = serializers.BooleanField()


class JobAlertChecksSerializer(serializers.Serializer[dict[str, object]]):
    """The phone's own settings as the app read them. Null where this app build cannot tell."""

    notifications = serializers.BooleanField(allow_null=True, required=False, default=None)
    ring_on_silent = serializers.BooleanField(allow_null=True, required=False, default=None)
    full_screen = serializers.BooleanField(allow_null=True, required=False, default=None)
    battery_unrestricted = serializers.BooleanField(allow_null=True, required=False, default=None)
    alarm_volume = serializers.BooleanField(allow_null=True, required=False, default=None)


class JobAlertSetupRequestSerializer(serializers.Serializer[dict[str, object]]):
    #: The Partner's own answer to "Did your phone ring?" after a test alert.
    heard = serializers.BooleanField()
    checks = JobAlertChecksSerializer(required=False)
    app_version = serializers.CharField(max_length=32, required=False, allow_blank=True)


class JobAlertTestSerializer(serializers.Serializer[dict[str, object]]):
    """Whether the test alert left the server; `failure_code` says why not when it did not."""

    sent = serializers.BooleanField()
    failure_code = serializers.CharField(allow_null=True)


class JobAlertReceiptSerializer(serializers.Serializer[dict[str, object]]):
    offer_id = serializers.UUIDField()
    alerted_at = serializers.DateTimeField()


class JobAlertReceiptsRequestSerializer(serializers.Serializer[dict[str, object]]):
    receipts = serializers.ListField(
        child=JobAlertReceiptSerializer(), allow_empty=True, max_length=100
    )


class JobAlertReceiptsResultSerializer(serializers.Serializer[dict[str, object]]):
    recorded = serializers.IntegerField(min_value=0)

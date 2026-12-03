"""Devices that can receive a push, and one ticket per send."""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class PushDevice(models.Model):
    """One Expo installation bound to the session that registered it."""

    class App(models.TextChoices):
        CUSTOMER = "customer", "Customer"
        PARTNER = "partner", "Partner"

    class Platform(models.TextChoices):
        IOS = "ios", "iOS"
        ANDROID = "android", "Android"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="push_devices",
    )
    session = models.ForeignKey(
        "identity.UserSession",
        on_delete=models.CASCADE,
        related_name="push_devices",
    )
    app = models.CharField(max_length=16, choices=App.choices)
    platform = models.CharField(max_length=16, choices=Platform.choices)
    expo_push_token = models.CharField(max_length=200, unique=True)
    app_version = models.CharField(max_length=32)
    created_at = models.DateTimeField(auto_now_add=True)
    last_registered_at = models.DateTimeField(default=timezone.now)
    disabled_at = models.DateTimeField(null=True, blank=True)
    disabled_reason = models.CharField(max_length=64, blank=True)

    class Meta:
        indexes = [
            models.Index(fields=("user", "disabled_at")),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(expo_push_token__startswith="ExponentPushToken[")  # noqa: S106
                | Q(expo_push_token__startswith="ExpoPushToken["),  # noqa: S106
                name="mobile_push_token_prefix",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.app}:{self.platform}:{self.expo_push_token}"


class PartnerJobAlertSetup(models.Model):
    """A Partner's phone set up to ring for job offers, and proven to with a real test alert.

    Asked once, during registration, and not again on every go-online: the app re-checks the
    phone's settings silently each time and only speaks up when one has changed. This row is the
    server's half of that promise. `confirmed_at` is when the Partner heard a real test alert sent
    through the same push path as a job offer. `native_alerts` turns on once the phone reports
    rings itself (`PartnerOffer.alerted_at`), the app build that can; only then can a run of
    offers with no ring be read as "this phone is not ringing" and the setup asked for again.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="job_alert_setup",
    )
    confirmed_at = models.DateTimeField(null=True, blank=True)
    native_alerts = models.BooleanField(default=False)
    #: When this phone first reported a ring. Offers before it came to a build that could not
    #: report rings, so they are never read as missed.
    native_alerts_since = models.DateTimeField(null=True, blank=True)
    #: The phone's own answers when the Partner last confirmed (notifications allowed, ring on
    #: silent, lock-screen alert, battery saver). Kept so Operations can see why a phone misses.
    checks = models.JSONField(default=dict, blank=True)
    app_version = models.CharField(max_length=32, blank=True)
    last_test_sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"{self.user_id}:{'confirmed' if self.confirmed_at else 'pending'}"


class PushTicket(models.Model):
    """One Expo ticket for one device and one notification intent."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    device = models.ForeignKey(PushDevice, on_delete=models.CASCADE, related_name="tickets")
    intent = models.ForeignKey(
        "notifications.NotificationIntent",
        on_delete=models.PROTECT,
        related_name="push_tickets",
    )
    expo_ticket_id = models.CharField(max_length=64, blank=True)
    ticket_status = models.CharField(max_length=8)
    ticket_error = models.CharField(max_length=64, blank=True)
    receipt_status = models.CharField(max_length=8, blank=True)
    receipt_error = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    receipt_checked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("device", "intent"),
                name="mobile_one_ticket_per_device",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.intent_id}:{self.device_id}:{self.ticket_status}"

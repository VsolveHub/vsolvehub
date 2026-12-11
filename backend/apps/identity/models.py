"""Identity persistence models.

Authentication policy belongs in services. Models enforce durable shape and uniqueness.
"""

import uuid
from typing import Any, ClassVar

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.db import models
from django.utils import timezone

from apps.identity.managers import UserManager
from apps.identity.phone import normalize_phone_number


class AccountScope(models.TextChoices):
    """The two accounts one phone number can hold. Each is created and deleted on its own."""

    CUSTOMER = "CUSTOMER", "Customer"
    PARTNER = "PARTNER", "Partner"


class User(AbstractBaseUser, PermissionsMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone_number = models.CharField(max_length=16, unique=True)
    email = models.EmailField(blank=True)
    full_name = models.CharField(max_length=150, blank=True)
    is_staff = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    date_joined = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    #: Legacy A7 handover PIN store. New bookings use ``RentalBooking.handover_pin_hash``;
    #: this column is retained for backfill/compat and is no longer written on create.
    rental_handover_pin_hash = models.CharField(max_length=255, blank=True, default="")

    objects = UserManager()

    USERNAME_FIELD = "phone_number"
    REQUIRED_FIELDS: ClassVar[list[str]] = []

    class Meta:
        ordering = ("-date_joined",)

    def clean(self) -> None:
        super().clean()
        self.phone_number = normalize_phone_number(self.phone_number)
        if self.email:
            self.email = self.__class__.objects.normalize_email(self.email)

    def save(self, *args: Any, **kwargs: Any) -> None:
        # `clean()` only runs via `full_clean()`, which `update_or_create()` and other raw
        # `save()` callers skip. Normalizing here too means no code path — seed scripts
        # included — can persist a phone number libphonenumber wouldn't accept.
        self.phone_number = normalize_phone_number(self.phone_number)
        if self.email:
            self.email = self.__class__.objects.normalize_email(self.email)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return self.phone_number


class Role(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.SlugField(max_length=50, unique=True)
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    is_system = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("code",)

    def __str__(self) -> str:
        return self.code


class UserRole(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    role = models.ForeignKey(Role, on_delete=models.PROTECT)
    granted_at = models.DateTimeField(auto_now_add=True)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="role_grants_made",
    )
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("user", "role"),
                condition=models.Q(revoked_at__isnull=True),
                name="identity_unique_active_user_role",
            ),
        ]
        indexes = [
            models.Index(fields=("user", "revoked_at")),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.role_id}"


class CustomerProfile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="customer_profile",
    )
    display_name = models.CharField(max_length=100, blank=True)
    #: When the person first used the Customer app. Null on profiles made before this was
    #: recorded.
    opened_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return self.display_name or str(self.user_id)


class OtpChallenge(models.Model):
    class Purpose(models.TextChoices):
        LOGIN = "LOGIN", "Login"
        PHONE_VERIFICATION = "PHONE_VERIFICATION", "Phone verification"

    class DeliveryStatus(models.TextChoices):
        PENDING = "PENDING", "Pending"
        SENT = "SENT", "Sent"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone_number = models.CharField(max_length=16)
    purpose = models.CharField(max_length=32, choices=Purpose.choices)
    code_hash = models.CharField(max_length=255)
    request_ip_hash = models.CharField(max_length=64)
    device_hash = models.CharField(max_length=64, blank=True)
    delivery_status = models.CharField(
        max_length=16,
        choices=DeliveryStatus.choices,
        default=DeliveryStatus.PENDING,
    )
    delivered_at = models.DateTimeField(null=True, blank=True)
    delivery_failure_code = models.CharField(max_length=64, blank=True)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    failed_attempts = models.PositiveSmallIntegerField(default=0)
    max_attempts = models.PositiveSmallIntegerField(default=5)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("phone_number", "purpose", "created_at")),
            models.Index(fields=("request_ip_hash", "created_at")),
            models.Index(fields=("expires_at", "consumed_at")),
        ]

    def __str__(self) -> str:
        return f"{self.phone_number}:{self.purpose}:{self.created_at.isoformat()}"

    @property
    def is_consumed(self) -> bool:
        return self.consumed_at is not None

    @property
    def is_expired(self) -> bool:
        return self.expires_at <= timezone.now()

    @property
    def is_locked(self) -> bool:
        return self.failed_attempts >= self.max_attempts


class Device(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="devices",
    )
    fingerprint_hash = models.CharField(max_length=64)
    label = models.CharField(max_length=100, blank=True)
    last_seen_at = models.DateTimeField(default=timezone.now)
    trusted_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("user", "fingerprint_hash"),
                name="identity_unique_user_device",
            ),
        ]
        indexes = [
            models.Index(fields=("user", "revoked_at")),
        ]

    def __str__(self) -> str:
        return self.label or f"Device {self.id}"


class UserSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="auth_sessions",
    )
    device = models.ForeignKey(
        Device,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="sessions",
    )
    active_role = models.ForeignKey(
        Role,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="active_sessions",
    )
    session_key_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    #: Which apps have used this session. The two websites call one API host, so one browser
    #: session can serve both, and deleting one account must not sign the other out.
    uses_customer = models.BooleanField(default=False)
    uses_partner = models.BooleanField(default=False)
    #: Set when that app's account is being deleted while the session lives on for the other
    #: app. From this moment the session is signed out as far as that app is concerned.
    customer_closes_at = models.DateTimeField(null=True, blank=True)
    partner_closes_at = models.DateTimeField(null=True, blank=True)
    last_seen_at = models.DateTimeField(default=timezone.now)
    stepped_up_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("user", "revoked_at", "expires_at")),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.id}"


class ConsentReceipt(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="consent_receipts",
    )
    purpose = models.SlugField(max_length=100)
    policy_version = models.CharField(max_length=100)
    accepted_at = models.DateTimeField(default=timezone.now)
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    source = models.CharField(max_length=64, default="api")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-accepted_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("user", "purpose", "policy_version"),
                name="identity_unique_consent_receipt_version",
            ),
        ]
        indexes = [models.Index(fields=("user", "purpose", "withdrawn_at"))]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.purpose}:{self.policy_version}"


class CommunicationPreference(models.Model):
    class Channel(models.TextChoices):
        SMS = "SMS", "SMS"
        EMAIL = "EMAIL", "Email"
        PUSH = "PUSH", "Push"
        #: Opt-in, not opt-out: WhatsApp's policy requires the person to have asked. Nothing is
        #: sent on this channel without a row where `is_enabled=True` (`notifications.whatsapp`).
        WHATSAPP = "WHATSAPP", "WhatsApp"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="communication_preferences",
    )
    channel = models.CharField(max_length=16, choices=Channel.choices)
    purpose = models.SlugField(max_length=100)
    is_enabled = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("user", "channel", "purpose"),
                name="identity_unique_communication_preference",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.channel}:{self.purpose}"


class PrivacyRequest(models.Model):
    """A person's request to see (ACCESS) or delete (ERASURE) what the platform holds on them.

    An ERASURE request is an account deletion with a grace period, the pattern Uber and the DPDP
    Rules 2025 (Rule 8: erasure pauses if the person signs in) both follow:

    - ``RECEIVED``: filed. The account is closed (signed out everywhere) and is erased once
      ``scheduled_for`` passes.
    - ``IN_REVIEW``: on hold. Something must be settled first (open work, a dispute, money owed
      either way); ``notes`` says what, in words an operator can relay.
    - ``CANCELLED``: the person signed in again before ``scheduled_for``, or support cancelled it.
    - ``COMPLETED``: the account was erased (``apps.identity.account_deletion``).
    - ``REJECTED``: Operations refused it, with the reason in ``notes``.
    """

    class Kind(models.TextChoices):
        ACCESS = "ACCESS", "Access"
        ERASURE = "ERASURE", "Erasure"

    class Status(models.TextChoices):
        RECEIVED = "RECEIVED", "Received"
        IN_REVIEW = "IN_REVIEW", "In review"
        COMPLETED = "COMPLETED", "Completed"
        REJECTED = "REJECTED", "Rejected"
        CANCELLED = "CANCELLED", "Cancelled"

    #: Still being worked on. Each account has at most one open ERASURE request (constraint below).
    OPEN_STATUSES = (Status.RECEIVED, Status.IN_REVIEW)

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="privacy_requests",
    )
    kind = models.CharField(max_length=16, choices=Kind.choices)
    #: ERASURE only: which account to delete. Blank for ACCESS, and for deletions filed before
    #: the two accounts were separated; those are held if the person has both.
    scope = models.CharField(max_length=8, choices=AccountScope.choices, blank=True, default="")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.RECEIVED)
    requested_at = models.DateTimeField(default=timezone.now)
    #: ERASURE only: when the account is erased unless the person signs in again first.
    scheduled_for = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    #: When the scheduled sweep last tried and could not erase it. The sweep takes the oldest
    #: first, so requests on hold cannot crowd out one that is ready.
    hold_checked_at = models.DateTimeField(null=True, blank=True)
    #: The operator who last decided something about it (hold, release, cancel, erase now).
    #: Empty when the person or the scheduled sweep did.
    handled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="privacy_requests_handled",
    )
    notes = models.CharField(max_length=500, blank=True)

    class Meta:
        ordering = ("-requested_at",)
        indexes = [
            models.Index(fields=("status", "requested_at")),
            models.Index(fields=("kind", "status", "scheduled_for")),
        ]
        constraints = [
            # A second open deletion request for the same account would be a second clock on
            # it; the service returns the open one instead of filing another.
            models.UniqueConstraint(
                fields=("user", "scope"),
                condition=models.Q(kind="ERASURE", status__in=("RECEIVED", "IN_REVIEW")),
                name="identity_one_open_erasure_per_account",
            ),
            # A scheduled deletion without a date would never run and never be noticed.
            models.CheckConstraint(
                condition=~models.Q(kind="ERASURE", status="RECEIVED")
                | models.Q(scheduled_for__isnull=False),
                name="identity_received_erasure_has_schedule",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.kind}:{self.status}"


class BlockedPartnerNumber(models.Model):
    """A number that may not open a new Partner account.

    Written when a Partner who was suspended, declined or offboarded by Operations deletes their
    account, so deleting and signing up again is not a way around that decision. Only a keyed
    hash is kept; the number itself is erased with the account.
    """

    phone_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return self.phone_hash[:12]


class AccessAuditEvent(models.Model):
    class Decision(models.TextChoices):
        ALLOWED = "ALLOWED", "Allowed"
        DENIED = "DENIED", "Denied"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="access_audit_events",
    )
    subject_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="access_events_about",
    )
    action = models.CharField(max_length=120)
    object_type = models.CharField(max_length=100, blank=True)
    object_id = models.UUIDField(null=True, blank=True)
    decision = models.CharField(max_length=16, choices=Decision.choices)
    request_id = models.CharField(max_length=64, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("actor", "created_at")),
            models.Index(fields=("subject_user", "created_at")),
            models.Index(fields=("action", "created_at")),
        ]

    def __str__(self) -> str:
        return f"{self.action}:{self.decision}:{self.id}"

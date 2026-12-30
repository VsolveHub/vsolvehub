"""Tables that exist only for self-drive vehicles. Imported by `apps.rental.models`."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.rental.vehicles.kinds import VehicleKind


class SelfDriveRulesVersion(models.Model):
    """The platform's self-drive rules, in force from `effective_from` until the next version.

    Append-only, like `RentalPlatformFeeVersion`: a change is a new version, never an edit, so
    "which rules applied in March, and who approved them" always has an answer. Only a version
    that has not started may be withdrawn. A booking copies the rules it was made under, so a new
    version never changes a booking already made.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    version = models.PositiveIntegerField(unique=True)
    #: Free time after the return time before the late fee starts.
    grace_minutes = models.PositiveSmallIntegerField()
    #: Filled in for a partner adding a vehicle; they can change it for that vehicle.
    late_fee_per_hour_paise = models.PositiveIntegerField()
    #: Cancelling is free until this many hours before collection. 0: any time before handover.
    free_cancel_hours = models.PositiveSmallIntegerField()
    #: Share of the rent refunded after free cancellation ends. Unused while that is 0 hours.
    late_cancel_refund_percent = models.PositiveSmallIntegerField()
    minimum_age_car = models.PositiveSmallIntegerField()
    minimum_age_two_wheeler = models.PositiveSmallIntegerField()
    #: Time kept free between two bookings of one vehicle, for checking and cleaning.
    booking_gap_minutes = models.PositiveSmallIntegerField()
    #: The deposit is refunded in full if the partner has not inspected by then.
    inspection_hours = models.PositiveSmallIntegerField()
    #: A charge the customer has not answered by then goes to Operations.
    charge_reply_hours = models.PositiveSmallIntegerField()
    effective_from = models.DateTimeField(unique=True)
    approval_reference = models.CharField(max_length=120)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-effective_from",)
        constraints = [
            models.CheckConstraint(
                condition=Q(late_cancel_refund_percent__lte=100),
                name="self_drive_rules_refund_percent_range",
            ),
            models.CheckConstraint(
                condition=Q(minimum_age_car__gte=18, minimum_age_two_wheeler__gte=18),
                name="self_drive_rules_minimum_age_adult",
            ),
            models.CheckConstraint(
                condition=Q(inspection_hours__gte=1, charge_reply_hours__gte=1),
                name="self_drive_rules_deadlines_positive",
            ),
            models.CheckConstraint(
                condition=Q(approval_reference__gt=""),
                name="self_drive_rules_needs_approval",
            ),
        ]

    def __str__(self) -> str:
        return f"v{self.version} from {self.effective_from:%Y-%m-%d %H:%M}"


class RentalVehicle(models.Model):
    """What makes a rental listing a self-drive vehicle.

    **The row is the switch.** A `RentalAsset` with one follows the rules in this package; one
    without is a tool and follows `apps.rental.services`. The title, photos, price, deposit,
    pickup address and listing status stay on the asset, where bookings already read them.
    """

    class Fuel(models.TextChoices):
        PETROL = "PETROL", "Petrol"
        DIESEL = "DIESEL", "Diesel"
        ELECTRIC = "ELECTRIC", "Electric"
        CNG = "CNG", "CNG"
        HYBRID = "HYBRID", "Hybrid"

    class Gearbox(models.TextChoices):
        MANUAL = "MANUAL", "Manual"
        AUTOMATIC = "AUTOMATIC", "Automatic"
        GEARED = "GEARED", "Geared"
        GEARLESS = "GEARLESS", "Gearless"

    class BodyType(models.TextChoices):
        HATCHBACK = "HATCHBACK", "Hatchback"
        SEDAN = "SEDAN", "Sedan"
        SUV = "SUV", "SUV"
        MPV = "MPV", "MPV"

    asset = models.OneToOneField(
        "rental.RentalAsset", primary_key=True, on_delete=models.CASCADE, related_name="vehicle"
    )
    kind = models.CharField(max_length=16, choices=VehicleKind.choices)
    make = models.CharField(max_length=60)
    model = models.CharField(max_length=60)
    year = models.PositiveSmallIntegerField()
    #: Capitals and digits only: "TS09AB1234". Shown only to the owner, Operations and, during
    #: the rental, the customer. Never on a public page.
    registration_number = models.CharField(max_length=15)
    colour = models.CharField(max_length=40)
    fuel = models.CharField(max_length=16, choices=Fuel.choices)
    gearbox = models.CharField(max_length=16, choices=Gearbox.choices)
    #: Cars only.
    body_type = models.CharField(max_length=16, choices=BodyType.choices, blank=True, default="")
    #: Cars only.
    seats = models.PositiveSmallIntegerField(null=True, blank=True)
    #: Bikes and scooters only. Empty for an electric one.
    engine_cc = models.PositiveSmallIntegerField(null=True, blank=True)
    #: Cars only. Keys from `listings.CAR_FEATURES`.
    features = models.JSONField(default=list, blank=True)
    #: Bikes and scooters only.
    helmet_count = models.PositiveSmallIntegerField(default=0)
    helmet_sizes = models.CharField(max_length=40, blank=True, default="")
    #: Empty: unlimited distance.
    km_limit_per_day = models.PositiveIntegerField(null=True, blank=True)
    extra_km_paise = models.PositiveIntegerField(default=0)
    late_fee_per_hour_paise = models.PositiveIntegerField(default=0)
    #: What approval does: put the vehicle on sale, or leave it paused.
    go_live_when_approved = models.BooleanField(default=True)
    #: Goes up when something Operations checks is changed, so a reviewer cannot approve details
    #: other than the ones on their screen.
    revision = models.PositiveIntegerField(default=1)
    submitted_at = models.DateTimeField(null=True, blank=True)
    #: Set when the listing is deleted, which frees its number to be listed again.
    retired_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("registration_number",),
                condition=Q(retired_at__isnull=True),
                name="rental_vehicle_number_listed_once",
            ),
            models.CheckConstraint(
                condition=~Q(registration_number=""), name="rental_vehicle_needs_number"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.make} {self.model}"


class VehiclePaper(models.Model):
    """One uploaded version of one of the four papers a vehicle needs.

    Two-phase upload like `partners.CrewDocument`: the row is written first, the file goes
    straight to private storage, and it is checked against what was declared before anyone
    reviews it. The file is only ever reached through a short signed link.
    """

    class Kind(models.TextChoices):
        REGISTRATION = "REGISTRATION", "Registration certificate"
        INSURANCE = "INSURANCE", "Insurance"
        POLLUTION = "POLLUTION", "Pollution certificate"
        PERMIT = "PERMIT", "Rental permit"

    class Status(models.TextChoices):
        AWAITING_UPLOAD = "AWAITING_UPLOAD", "Awaiting upload"
        PENDING = "PENDING", "Checking"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        SUPERSEDED = "SUPERSEDED", "Superseded"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    vehicle = models.ForeignKey(RentalVehicle, on_delete=models.CASCADE, related_name="papers")
    kind = models.CharField(max_length=16, choices=Kind.choices)
    version = models.PositiveIntegerField()
    object_key = models.CharField(max_length=500, unique=True)
    content_type = models.CharField(max_length=120)
    size_bytes = models.PositiveBigIntegerField()
    sha256 = models.CharField(max_length=64)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.AWAITING_UPLOAD)
    #: The last day the paper is valid.
    expires_on = models.DateField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_reason = models.CharField(max_length=480, blank=True, default="")
    upload_expires_at = models.DateTimeField()
    #: Set once the stored file has been deleted.
    object_deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("kind", "-version")
        constraints = [
            models.UniqueConstraint(
                fields=("vehicle", "kind", "version"), name="rental_vehicle_paper_version_unique"
            ),
            models.CheckConstraint(
                condition=~Q(status__in=("APPROVED", "REJECTED"))
                | Q(reviewed_by__isnull=False, reviewed_at__isnull=False),
                name="rental_vehicle_paper_decision_has_reviewer",
            ),
            models.CheckConstraint(
                condition=~Q(status="APPROVED") | Q(expires_on__isnull=False),
                name="rental_vehicle_paper_approved_has_expiry",
            ),
            models.CheckConstraint(
                condition=~Q(status="REJECTED") | ~Q(review_reason=""),
                name="rental_vehicle_paper_rejection_has_reason",
            ),
        ]
        indexes = [
            models.Index(fields=("status", "expires_on"), name="rental_paper_expiry_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.vehicle_id}:{self.kind}:v{self.version}"


class VehicleBlock(models.Model):
    """A day the partner keeps a vehicle for themselves. No rental may touch it."""

    class Reason(models.TextChoices):
        SERVICING = "SERVICING", "Servicing"
        PERSONAL_USE = "PERSONAL_USE", "Personal use"

    vehicle = models.ForeignKey(RentalVehicle, on_delete=models.CASCADE, related_name="blocks")
    day = models.DateField()
    reason = models.CharField(max_length=16, choices=Reason.choices, default=Reason.SERVICING)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("day",)
        constraints = [
            models.UniqueConstraint(fields=("vehicle", "day"), name="rental_vehicle_block_once"),
        ]

    def __str__(self) -> str:
        return f"{self.vehicle_id}:{self.day}"


class LicenceClass(models.TextChoices):
    """The classes on an Indian driving licence that a self-drive rental can need."""

    LMV = "LMV", "Car"
    MCWG = "MCWG", "Two-wheeler with gear"
    MCWOG = "MCWOG", "Two-wheeler without gear"


class DrivingLicence(models.Model):
    """One driving licence a customer added, with the details they typed.

    Nobody at V Solve Hub approves it. The server checks the typed age, expiry and class, and the
    partner compares the original with it at the handover. Adding another one adds a row, and the
    newest is used for the classes it covers. The number and date of birth are identity data: the
    partner of a paid booking and Operations see them, a log never does, and they are blanked when
    the account is deleted.
    """

    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "In use"
        SUPERSEDED = "SUPERSEDED", "Superseded"
        ERASED = "ERASED", "Erased"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="driving_licences"
    )
    #: What the customer wanted to rent when they added it, to take them back to the same vehicle
    #: and times.
    vehicle = models.ForeignKey(
        RentalVehicle, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    starts_at = models.DateTimeField()
    days = models.PositiveSmallIntegerField()
    #: The class that vehicle needs. The partner checks at the handover that the licence has it.
    licence_class = models.CharField(max_length=8, choices=LicenceClass.choices)
    #: Capitals and digits only.
    licence_number = models.CharField(max_length=20, blank=True, default="")
    #: The last day it is valid.
    expires_on = models.DateField()
    date_of_birth = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACTIVE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("customer", "licence_class"),
                condition=Q(status="ACTIVE"),
                name="rental_licence_one_in_use_per_class",
            ),
            models.CheckConstraint(
                condition=Q(status="ERASED")
                | (~Q(licence_number="") & Q(date_of_birth__isnull=False)),
                name="rental_licence_has_details",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.pk}:{self.status}"


class LicencePhoto(models.Model):
    """The front or back of a licence, in private storage. Uploaded in two steps like a paper."""

    class Side(models.TextChoices):
        FRONT = "FRONT", "Front"
        BACK = "BACK", "Back"

    class Status(models.TextChoices):
        AWAITING_UPLOAD = "AWAITING_UPLOAD", "Awaiting upload"
        STORED = "STORED", "Stored"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    #: Empty until the licence is added.
    licence = models.ForeignKey(
        DrivingLicence, null=True, blank=True, on_delete=models.CASCADE, related_name="photos"
    )
    side = models.CharField(max_length=8, choices=Side.choices)
    object_key = models.CharField(max_length=500, unique=True)
    content_type = models.CharField(max_length=120)
    size_bytes = models.PositiveBigIntegerField()
    sha256 = models.CharField(max_length=64)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.AWAITING_UPLOAD)
    upload_expires_at = models.DateTimeField()
    #: Set once the stored file has been deleted.
    object_deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("licence", "side"), name="rental_licence_photo_once_per_side"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.pk}:{self.side}"


class VehicleBooking(models.Model):
    """What a vehicle rental has besides the `RentalBooking` every rental has.

    The money, dates, delivery and status stay on the booking. Here are the exact times, the
    licence the vehicle was rented on, and the terms as they were when it was booked: the
    partner's prices are copied, and `rules` is the platform's version then (versions never
    change). A later change of either never reaches a rental already made.
    """

    class CancelledBy(models.TextChoices):
        CUSTOMER = "CUSTOMER", "Customer"
        PARTNER = "PARTNER", "Partner"
        OPERATIONS = "OPERATIONS", "Operations"

    booking = models.OneToOneField(
        "rental.RentalBooking",
        primary_key=True,
        on_delete=models.CASCADE,
        related_name="vehicle_rental",
    )
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    #: 24-hour days.
    days = models.PositiveSmallIntegerField()
    #: Empty only until the customer pays: a delivery price can be asked for without one.
    licence = models.ForeignKey(
        DrivingLicence, null=True, blank=True, on_delete=models.PROTECT, related_name="rentals"
    )
    #: Empty until the customer pays. Nothing is charged without it.
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    rules = models.ForeignKey(SelfDriveRulesVersion, on_delete=models.PROTECT, related_name="+")
    daily_rate_paise = models.PositiveIntegerField()
    #: Empty: unlimited distance.
    km_limit_per_day = models.PositiveIntegerField(null=True, blank=True)
    extra_km_paise = models.PositiveIntegerField(default=0)
    late_fee_per_hour_paise = models.PositiveIntegerField(default=0)
    #: Empty unless a person cancelled it.
    cancelled_by = models.CharField(
        max_length=16, choices=CancelledBy.choices, blank=True, default=""
    )
    cancel_reason = models.CharField(max_length=240, blank=True, default="")
    #: The partner compared the original licence with the one added and with the person.
    licence_checked_at = models.DateTimeField(null=True, blank=True)
    #: The partner said they do not match. Operations clears it; until then nothing is handed over
    #: and the licence pays for nothing else.
    licence_mismatch_at = models.DateTimeField(null=True, blank=True)
    #: Wrong collection codes in a row. A four-digit code must not be guessable.
    code_failures = models.PositiveSmallIntegerField(default=0)
    code_locked_until = models.DateTimeField(null=True, blank=True)
    handed_over_at = models.DateTimeField(null=True, blank=True)
    #: The customer says they brought it back. The partner's inspection time starts here.
    return_reported_at = models.DateTimeField(null=True, blank=True)
    #: The partner recorded it as received.
    returned_at = models.DateTimeField(null=True, blank=True)
    charges_sent_at = models.DateTimeField(null=True, blank=True)
    reply_due_at = models.DateTimeField(null=True, blank=True)
    #: The deposit is decided and nothing about the charges can change.
    settled_at = models.DateTimeField(null=True, blank=True)
    #: What the charges came to above the deposit.
    balance_paise = models.PositiveIntegerField(default=0)
    balance_paid_at = models.DateTimeField(null=True, blank=True)
    #: Payments started for the balance, so each new one has its own key.
    balance_tries = models.PositiveSmallIntegerField(default=0)
    balance_attempt = models.ForeignKey(
        "commerce.PaymentAttempt", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(ends_at__gt=models.F("starts_at"), days__gte=1),
                name="rental_vehicle_booking_ends_after_start",
            ),
        ]
        indexes = [models.Index(fields=("starts_at",), name="rental_vehicle_booking_start")]

    def __str__(self) -> str:
        return f"{self.pk}:{self.starts_at:%Y-%m-%d %H:%M}"


class ConditionRecord(models.Model):
    """The vehicle as the partner recorded it, and the customer's answer.

    Never edited once sent. When the customer reports a difference the partner sends another
    `revision`, so what each side said, and when, is always there to compare. The newest one
    counts. `RETURN` records are compared with the confirmed `HANDOVER` one.
    """

    class Stage(models.TextChoices):
        HANDOVER = "HANDOVER", "Handover"
        RETURN = "RETURN", "Return"

    class Answer(models.TextChoices):
        WAITING = "WAITING", "Waiting"
        CONFIRMED = "CONFIRMED", "Confirmed"
        DIFFERENT = "DIFFERENT", "Different"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rental = models.ForeignKey(VehicleBooking, on_delete=models.CASCADE, related_name="conditions")
    stage = models.CharField(max_length=16, choices=Stage.choices)
    revision = models.PositiveSmallIntegerField()
    odometer_km = models.PositiveIntegerField()
    #: How full the tank is, or the battery of an electric vehicle.
    fuel_percent = models.PositiveSmallIntegerField()
    marks = models.CharField(max_length=480, blank=True, default="")
    #: Keys from `handover.ITEMS`.
    items = models.JSONField(default=list, blank=True)
    recorded_at = models.DateTimeField(auto_now_add=True)
    answer = models.CharField(max_length=16, choices=Answer.choices, default=Answer.WAITING)
    #: What the customer says is different.
    difference = models.CharField(max_length=480, blank=True, default="")
    answered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("stage", "-revision")
        constraints = [
            models.UniqueConstraint(
                fields=("rental", "stage", "revision"), name="rental_condition_revision_once"
            ),
            models.CheckConstraint(
                condition=Q(fuel_percent__lte=100), name="rental_condition_fuel_percent_range"
            ),
            models.CheckConstraint(
                condition=Q(answer="WAITING") | Q(answered_at__isnull=False),
                name="rental_condition_answer_has_time",
            ),
            models.CheckConstraint(
                condition=~Q(answer="DIFFERENT") | ~Q(difference=""),
                name="rental_condition_difference_has_text",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.rental_id}:{self.stage}:{self.revision}"


class RentalCharge(models.Model):
    """Money the partner asks for after a return, or that the readings work out to.

    The customer accepts or disputes each one. Operations may approve any amount up to what was
    asked, never more.
    """

    class Kind(models.TextChoices):
        EXTRA_KM = "EXTRA_KM", "Extra distance"
        FUEL = "FUEL", "Fuel short"
        DAMAGE = "DAMAGE", "Damage"
        CLEANING = "CLEANING", "Cleaning"
        MISSING_ITEM = "MISSING_ITEM", "Missing item"
        #: Worked out from the return time, never typed.
        LATE_FEE = "LATE_FEE", "Late return"

    class Status(models.TextChoices):
        WAITING = "WAITING", "Waiting for the customer"
        ACCEPTED = "ACCEPTED", "Accepted"
        DISPUTED = "DISPUTED", "Disputed"
        DECIDED = "DECIDED", "Decided"

    class DisputeReason(models.TextChoices):
        ALREADY_PRESENT = "ALREADY_PRESENT", "Already present"
        TOO_HIGH = "TOO_HIGH", "Amount too high"
        INCORRECT = "INCORRECT", "Incorrect charge"
        #: The reply time passed. Operations decides.
        NO_REPLY = "NO_REPLY", "No reply"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rental = models.ForeignKey(VehicleBooking, on_delete=models.CASCADE, related_name="charges")
    kind = models.CharField(max_length=16, choices=Kind.choices)
    amount_paise = models.PositiveIntegerField()
    note = models.CharField(max_length=480, blank=True, default="")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.WAITING)
    dispute_reason = models.CharField(
        max_length=16, choices=DisputeReason.choices, blank=True, default=""
    )
    dispute_note = models.CharField(max_length=480, blank=True, default="")
    #: Set once accepted or decided.
    approved_paise = models.PositiveIntegerField(null=True, blank=True)
    decision_note = models.CharField(max_length=480, blank=True, default="")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("created_at", "kind")
        constraints = [
            models.UniqueConstraint(fields=("rental", "kind"), name="rental_charge_kind_once"),
            models.CheckConstraint(
                condition=Q(amount_paise__gt=0), name="rental_charge_amount_positive"
            ),
            models.CheckConstraint(
                condition=Q(approved_paise__isnull=True)
                | Q(approved_paise__lte=models.F("amount_paise")),
                name="rental_charge_approved_within_asked",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.rental_id}:{self.kind}"


class RentalExtension(models.Model):
    """More days on a vehicle that is out: asked for, agreed by the partner, then paid for.

    The time is held for the customer while the payment is open. The return time itself changes
    only when the money arrives.
    """

    class Status(models.TextChoices):
        REQUESTED = "REQUESTED", "Waiting for the partner"
        APPROVED = "APPROVED", "Waiting for payment"
        DECLINED = "DECLINED", "Declined"
        #: Not answered or not paid in time, or the vehicle came back first.
        EXPIRED = "EXPIRED", "Expired"
        PAID = "PAID", "Paid"

    OPEN = (Status.REQUESTED, Status.APPROVED)

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rental = models.ForeignKey(VehicleBooking, on_delete=models.CASCADE, related_name="extensions")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.REQUESTED)
    days = models.PositiveSmallIntegerField()
    ends_at = models.DateTimeField(help_text="The return time once paid.")
    rent_paise = models.PositiveIntegerField()
    fee_paise = models.PositiveIntegerField(default=0)
    #: The partner must answer by then; once agreed, the customer must pay by then.
    expires_at = models.DateTimeField()
    #: Payments started, so each new one has its own key.
    tries = models.PositiveSmallIntegerField(default=0)
    payment_attempt = models.ForeignKey(
        "commerce.PaymentAttempt", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("rental",),
                condition=Q(status__in=("REQUESTED", "APPROVED")),
                name="rental_extension_one_open",
            ),
            models.CheckConstraint(
                condition=Q(days__gte=1), name="rental_extension_at_least_a_day"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.rental_id}:+{self.days}"

    @property
    def total_paise(self) -> int:
        return self.rent_paise + self.fee_paise


class RentalIncident(models.Model):
    """Something that went wrong on the road, or a vehicle that did not come back."""

    class Kind(models.TextChoices):
        ACCIDENT = "ACCIDENT", "Accident"
        BREAKDOWN = "BREAKDOWN", "Breakdown"
        TYRE_BATTERY = "TYRE_BATTERY", "Flat tyre or battery"
        LOST_KEY = "LOST_KEY", "Lost key"
        #: Reported by the partner, when a vehicle is late.
        NOT_RETURNED = "NOT_RETURNED", "Not returned"

    class Status(models.TextChoices):
        OPEN = "OPEN", "New"
        TAKEN = "TAKEN", "Taken"
        RESOLVED = "RESOLVED", "Resolved"

    class Resolution(models.TextChoices):
        REPAIRED = "REPAIRED", "Repaired on the spot"
        TOWED = "TOWED", "Towed to a garage"
        REPLACED = "REPLACED", "Replacement vehicle given"
        RETURNED = "RETURNED", "Vehicle returned"
        FALSE_ALARM = "FALSE_ALARM", "False alarm"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rental = models.ForeignKey(VehicleBooking, on_delete=models.CASCADE, related_name="incidents")
    kind = models.CharField(max_length=16, choices=Kind.choices)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    description = models.CharField(max_length=960, blank=True, default="")
    #: The police report of an accident, when there is one.
    report_number = models.CharField(max_length=60, blank=True, default="")
    place = models.CharField(max_length=240, blank=True, default="")
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    #: The partner said they are arranging help.
    partner_helping_at = models.DateTimeField(null=True, blank=True)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    resolution = models.CharField(max_length=16, choices=Resolution.choices, blank=True, default="")
    closing_note = models.CharField(max_length=480, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("rental", "kind"),
                condition=Q(status__in=("OPEN", "TAKEN")),
                name="rental_incident_one_open_of_a_kind",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.rental_id}:{self.kind}"


class RentalIncidentEntry(models.Model):
    """One line of a case's activity."""

    incident = models.ForeignKey(RentalIncident, on_delete=models.CASCADE, related_name="entries")
    text = models.CharField(max_length=480)
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "pk")

    def __str__(self) -> str:
        return f"{self.incident_id}:{self.pk}"


class ConditionPhoto(models.Model):
    """A photo of the vehicle at the handover or return, in private storage.

    Uploaded in two steps like a paper. A revised record keeps the photos that did not change, so
    one photo can be in more than one record.
    """

    class Angle(models.TextChoices):
        FRONT = "FRONT", "Front"
        REAR = "REAR", "Rear"
        LEFT = "LEFT", "Left"
        RIGHT = "RIGHT", "Right"
        INTERIOR = "INTERIOR", "Interior"
        DASHBOARD = "DASHBOARD", "Dashboard"
        #: Whatever the customer adds.
        OTHER = "OTHER", "Other"

    class TakenBy(models.TextChoices):
        PARTNER = "PARTNER", "Partner"
        CUSTOMER = "CUSTOMER", "Customer"

    class Status(models.TextChoices):
        AWAITING_UPLOAD = "AWAITING_UPLOAD", "Awaiting upload"
        STORED = "STORED", "Stored"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rental = models.ForeignKey(VehicleBooking, on_delete=models.CASCADE, related_name="+")
    #: None until the record, or the customer's answer, is sent.
    records = models.ManyToManyField(ConditionRecord, related_name="photos", blank=True)
    #: Set on a photo sent as proof for, or against, a charge.
    charges = models.ManyToManyField(RentalCharge, related_name="evidence", blank=True)
    #: Set on a photo sent with a breakdown or accident report.
    incidents = models.ManyToManyField(RentalIncident, related_name="photos", blank=True)
    taken_by = models.CharField(max_length=16, choices=TakenBy.choices)
    angle = models.CharField(max_length=16, choices=Angle.choices)
    object_key = models.CharField(max_length=500, unique=True)
    content_type = models.CharField(max_length=120)
    size_bytes = models.PositiveBigIntegerField()
    sha256 = models.CharField(max_length=64)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.AWAITING_UPLOAD)
    upload_expires_at = models.DateTimeField()
    #: Set once the stored file has been deleted.
    object_deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at",)

    def __str__(self) -> str:
        return f"{self.pk}:{self.angle}"


class RentalFine(models.Model):
    """A traffic fine or toll that reached the partner after the vehicle was back.

    The customer pays it, or disputes it and Operations decides. Operations may approve any
    amount up to what was asked, never more.
    """

    class Kind(models.TextChoices):
        TRAFFIC = "TRAFFIC", "Traffic fine"
        TOLL = "TOLL", "FASTag toll"

    class Status(models.TextChoices):
        WAITING = "WAITING", "Waiting for the customer"
        DISPUTED = "DISPUTED", "Disputed"
        APPROVED = "APPROVED", "Approved, not paid"
        DISMISSED = "DISMISSED", "Dismissed"
        PAID = "PAID", "Paid"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rental = models.ForeignKey(VehicleBooking, on_delete=models.CASCADE, related_name="fines")
    kind = models.CharField(max_length=16, choices=Kind.choices)
    occurred_at = models.DateTimeField()
    place = models.CharField(max_length=160)
    amount_paise = models.PositiveIntegerField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.WAITING)
    dispute_reason = models.CharField(max_length=16, blank=True, default="")
    dispute_note = models.CharField(max_length=480, blank=True, default="")
    #: Set by Operations' decision, or by the payment.
    approved_paise = models.PositiveIntegerField(null=True, blank=True)
    decision_note = models.CharField(max_length=480, blank=True, default="")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    #: The notice, and any photo the customer adds to a dispute.
    photos = models.ManyToManyField("rental.ConditionPhoto", blank=True, related_name="fines")
    tries = models.PositiveSmallIntegerField(default=0)
    payment_attempt = models.ForeignKey(
        "commerce.PaymentAttempt", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("rental", "kind", "occurred_at", "amount_paise"),
                name="rental_fine_once",
            ),
            models.CheckConstraint(
                condition=Q(amount_paise__gt=0), name="rental_fine_amount_positive"
            ),
            models.CheckConstraint(
                condition=Q(approved_paise__isnull=True)
                | Q(approved_paise__lte=models.F("amount_paise")),
                name="rental_fine_approved_within_asked",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.rental_id}:{self.kind}"


class RentalReview(models.Model):
    """One side's rating of a completed rental.

    The customer scores the vehicle and the partner; the partner scores the customer.
    """

    class Side(models.TextChoices):
        CUSTOMER = "CUSTOMER", "Customer"
        PARTNER = "PARTNER", "Partner"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rental = models.ForeignKey(VehicleBooking, on_delete=models.CASCADE, related_name="reviews")
    vehicle = models.ForeignKey(
        "rental.RentalVehicle", on_delete=models.CASCADE, related_name="reviews"
    )
    by = models.CharField(max_length=16, choices=Side.choices)
    vehicle_score = models.PositiveSmallIntegerField(null=True, blank=True)
    partner_score = models.PositiveSmallIntegerField(null=True, blank=True)
    customer_score = models.PositiveSmallIntegerField(null=True, blank=True)
    tags = models.JSONField(default=list, blank=True)
    comment = models.CharField(max_length=480, blank=True, default="")
    reply = models.CharField(max_length=480, blank=True, default="")
    replied_at = models.DateTimeField(null=True, blank=True)
    hidden_at = models.DateTimeField(null=True, blank=True)
    hidden_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    hidden_reason = models.CharField(max_length=240, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("rental", "by"), name="rental_review_once_a_side"),
            models.CheckConstraint(
                condition=Q(
                    by="CUSTOMER",
                    vehicle_score__range=(1, 5),
                    partner_score__range=(1, 5),
                    customer_score__isnull=True,
                )
                | Q(
                    by="PARTNER",
                    customer_score__range=(1, 5),
                    vehicle_score__isnull=True,
                    partner_score__isnull=True,
                ),
                name="rental_review_scores_match_side",
            ),
        ]
        indexes = [models.Index(fields=("vehicle", "by"), name="rental_review_vehicle_idx")]

    def __str__(self) -> str:
        return f"{self.rental_id}:{self.by}"

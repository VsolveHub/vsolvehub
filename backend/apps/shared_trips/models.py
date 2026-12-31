"""Shared outstation rides: car owners offer spare seats on trips they are already making.

Separate from `apps.rides`, whose captains are dispatched like taxis. Here a driver posts a ride
with their own stops, meeting points, times and prices, and passengers reserve seats on the part
they need. Money is always integer paise. Every status change writes a `SharedTransition`.
"""

import uuid
from typing import Any

from django.conf import settings
from django.contrib.postgres.constraints import ExclusionConstraint
from django.contrib.postgres.fields import DateTimeRangeField, RangeOperators
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Func, Q
from django.utils import timezone

__all__ = [
    "ENDED_RIDE_STATUSES",
    "LIVE_BOOKING_STATUSES",
    "MAX_CAR_SEATS",
    "MAX_PIN_TRIES",
    "MOVING_RIDE_STATUSES",
    "PAID_BOOKING_STATUSES",
    "SEAT_HOLDING_STATUSES",
    "BookingSide",
    "BookingStatus",
    "DisputeStatus",
    "RideStatus",
    "RiderIdCheck",
    "RiderIdPhoto",
    "SharedAlert",
    "SharedBlock",
    "SharedBooking",
    "SharedCar",
    "SharedChange",
    "SharedDispute",
    "SharedMessage",
    "SharedPassenger",
    "SharedRating",
    "SharedReport",
    "SharedRide",
    "SharedRoute",
    "SharedRouteStop",
    "SharedSavedRoute",
    "SharedSos",
    "SharedStop",
    "SharedSuspension",
    "SharedTransition",
    "SharedTripRules",
    "StopUse",
]

#: Passenger seats a private car may offer. Bigger vehicles need a commercial permit.
MAX_CAR_SEATS = 6
#: The most wrong boarding PINs Operations may allow.
MAX_PIN_TRIES = 10

_LATITUDE = (MinValueValidator(-90), MaxValueValidator(90))
_LONGITUDE = (MinValueValidator(-180), MaxValueValidator(180))


class _AppendOnly(models.Model):
    class Meta:
        abstract = True

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self._state.adding:
            raise ValueError(f"{type(self).__name__} rows are append-only.")
        super().save(*args, **kwargs)

    def delete(self, *args: Any, **kwargs: Any) -> tuple[int, dict[str, int]]:
        del args, kwargs
        raise ValueError(f"{type(self).__name__} rows are append-only.")


# --- What Operations sets ---------------------------------------------------------------------


class SharedTripRules(models.Model):
    """Fees, fares, time limits and refunds. Saving a change makes a new version.

    A ride and a booking keep the version they were made under, so a change never alters a price
    or a refund someone has already been shown. Until Operations saves the first version, shared
    rides are closed: no price is ever assumed.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    version = models.PositiveIntegerField(unique=True)
    is_active = models.BooleanField(default=True)

    #: Paid by the passenger once per booking, on top of the fare.
    platform_fee_paise = models.PositiveIntegerField()
    #: The suggested price per seat per km, and how far above it a driver may go.
    fare_per_km_paise = models.PositiveIntegerField()
    max_over_percent = models.PositiveSmallIntegerField()

    #: Refund steps: all of the fare before `full_refund_hours`, `partial_refund_percent` until
    #: `no_refund_hours` before pickup, then nothing.
    full_refund_hours = models.PositiveSmallIntegerField()
    no_refund_hours = models.PositiveSmallIntegerField()
    partial_refund_percent = models.PositiveSmallIntegerField()

    reply_minutes = models.PositiveSmallIntegerField()
    payment_minutes = models.PositiveSmallIntegerField()
    wait_minutes = models.PositiveSmallIntegerField()
    #: Wrong boarding PINs before support has to unlock it.
    pin_tries = models.PositiveSmallIntegerField()
    max_delay_minutes = models.PositiveSmallIntegerField()
    book_ahead_days = models.PositiveSmallIntegerField()

    note = models.CharField(max_length=240, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-version",)
        constraints = [
            models.UniqueConstraint(
                fields=("is_active",), condition=Q(is_active=True), name="shared_one_active_rules"
            ),
            models.CheckConstraint(
                condition=Q(fare_per_km_paise__gte=1)
                & Q(max_over_percent__lte=100)
                & Q(partial_refund_percent__lte=100)
                & Q(full_refund_hours__gt=F("no_refund_hours"))
                & Q(reply_minutes__gte=1)
                & Q(payment_minutes__gte=1)
                & Q(pin_tries__gte=1, pin_tries__lte=MAX_PIN_TRIES)
                & Q(book_ahead_days__gte=1, book_ahead_days__lte=90),
                name="shared_rules_make_sense",
            ),
        ]

    def __str__(self) -> str:
        return f"v{self.version}"


class SharedRoute(models.Model):
    """A route Operations suggests: it shows as popular, and its towns are offered as stops."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    road_name = models.CharField(max_length=40, blank=True)
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("created_at",)

    def __str__(self) -> str:
        return self.road_name or str(self.id)


class SharedRouteStop(models.Model):
    """One town on a suggested route, in order. The first and last are its ends."""

    route = models.ForeignKey(SharedRoute, on_delete=models.CASCADE, related_name="stops")
    position = models.PositiveSmallIntegerField()
    town = models.CharField(max_length=80)
    meeting_point = models.CharField(max_length=160)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LATITUDE)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LONGITUDE)
    #: Road km from the first town, for showing only. Prices use the real route.
    km_from_start = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ("position",)
        constraints = [
            models.UniqueConstraint(fields=("route", "position"), name="shared_route_stop_order"),
        ]

    def __str__(self) -> str:
        return self.town


# --- People -----------------------------------------------------------------------------------


class SharedCar(models.Model):
    """The car a `SHARED_DRIVER` partner shares seats in, and what they agreed to."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    partner = models.OneToOneField(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="shared_car"
    )
    make_model = models.CharField(max_length=80)
    colour = models.CharField(max_length=40)
    #: Stored upper-case with no spaces, so two spellings cannot be two cars.
    registration_number = models.CharField(max_length=16, unique=True)
    #: Without the driver's seat.
    passenger_seats = models.PositiveSmallIntegerField()
    has_ac = models.BooleanField(default=True)
    #: "This is my own trip, not a taxi service."
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    #: Operations checked that the driver is a woman, so she may offer women-only rides.
    woman_verified_at = models.DateTimeField(null=True, blank=True)
    woman_verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    #: She asked to offer women-only rides, for the reviewer.
    wants_women_only = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(passenger_seats__gte=1, passenger_seats__lte=MAX_CAR_SEATS),
                name="shared_car_seats_in_range",
            ),
            models.CheckConstraint(
                condition=~Q(registration_number=""), name="shared_car_registration_present"
            ),
            models.CheckConstraint(
                condition=Q(woman_verified_at__isnull=True, woman_verified_by__isnull=True)
                | Q(woman_verified_at__isnull=False, woman_verified_by__isnull=False),
                name="shared_car_woman_check_is_named",
            ),
        ]

    def __str__(self) -> str:
        return self.registration_number


class RiderIdCheck(models.Model):
    """A customer's one-time identity check, before their first shared booking."""

    class Status(models.TextChoices):
        PENDING = "PENDING", "Checking"
        APPROVED = "APPROVED", "Verified"
        REJECTED = "REJECTED", "Needs a new photo"
        ERASED = "ERASED", "Erased"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="shared_id_checks"
    )
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    review_reason = models.CharField(max_length=240, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("user",),
                condition=Q(status__in=("PENDING", "APPROVED")),
                name="shared_one_live_id_check",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.status}"


class RiderIdPhoto(models.Model):
    """The ID's front, or the selfie, in private storage. Uploaded in two steps like a paper."""

    class Side(models.TextChoices):
        ID_FRONT = "ID_FRONT", "Government ID"
        SELFIE = "SELFIE", "Selfie"

    class Status(models.TextChoices):
        AWAITING_UPLOAD = "AWAITING_UPLOAD", "Awaiting upload"
        STORED = "STORED", "Stored"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    check_row = models.ForeignKey(
        RiderIdCheck, null=True, blank=True, on_delete=models.CASCADE, related_name="photos"
    )
    side = models.CharField(max_length=8, choices=Side.choices)
    object_key = models.CharField(max_length=500, unique=True)
    content_type = models.CharField(max_length=120)
    size_bytes = models.PositiveBigIntegerField()
    sha256 = models.CharField(max_length=64)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.AWAITING_UPLOAD)
    upload_expires_at = models.DateTimeField()
    object_deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("check_row", "side"), name="shared_id_photo_per_side"),
        ]

    def __str__(self) -> str:
        return f"{self.pk}:{self.side}"


class SharedBlock(models.Model):
    """Two people who never see each other's rides or requests again."""

    blocker = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="shared_blocks_made"
    )
    blocked = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="shared_blocks_received"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("blocker", "blocked"), name="shared_block_once"),
            models.CheckConstraint(
                condition=~Q(blocker=F("blocked")), name="shared_block_is_someone_else"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.blocker_id}->{self.blocked_id}"


class SharedSuspension(models.Model):
    """Operations stopped someone using shared rides, as a driver and as a passenger."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="shared_suspensions"
    )
    #: Set when the person deletes their account, so signing up again doesn't undo the block.
    phone_hash = models.CharField(max_length=64, blank=True)
    reason = models.CharField(max_length=240)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    lifted_at = models.DateTimeField(null=True, blank=True)
    lift_reason = models.CharField(max_length=240, blank=True)
    lifted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("user",), condition=Q(lifted_at__isnull=True), name="shared_suspended_once"
            ),
            models.CheckConstraint(
                condition=Q(lifted_at__isnull=True, lifted_by__isnull=True)
                | Q(lifted_at__isnull=False, lifted_by__isnull=False),
                name="shared_suspension_lift_is_named",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}"


# --- Rides ------------------------------------------------------------------------------------


class RideStatus(models.TextChoices):
    OPEN = "OPEN", "Posted"
    HEADING = "HEADING", "Going to the first pickup"
    AT_STOP = "AT_STOP", "At a stop"
    ON_ROAD = "ON_ROAD", "On the road"
    COMPLETED = "COMPLETED", "Completed"
    CANCELLED = "CANCELLED", "Cancelled"


#: The driver has set off: live map, safety tools and calls are on.
MOVING_RIDE_STATUSES = (RideStatus.HEADING, RideStatus.AT_STOP, RideStatus.ON_ROAD)
ENDED_RIDE_STATUSES = (RideStatus.COMPLETED, RideStatus.CANCELLED)


class StopUse(models.TextChoices):
    BOTH = "BOTH", "Pickup and drop-off"
    PICKUP = "PICKUP", "Pickup only"
    DROP = "DROP", "Drop-off only"


class _TsTzRange(Func):
    function = "TSTZRANGE"
    output_field = DateTimeRangeField()


class SharedRide(models.Model):
    """One trip a car owner posted."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    #: What people say on the phone: SR and digits.
    code = models.CharField(max_length=12, unique=True)
    driver = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="shared_rides"
    )
    rules = models.ForeignKey(SharedTripRules, on_delete=models.PROTECT, related_name="rides")
    status = models.CharField(max_length=10, choices=RideStatus.choices, default=RideStatus.OPEN)

    #: The car as it was when posted.
    car_name = models.CharField(max_length=80)
    car_colour = models.CharField(max_length=40)
    car_registration = models.CharField(max_length=16)
    car_seats = models.PositiveSmallIntegerField()
    has_ac = models.BooleanField()

    departs_at = models.DateTimeField()
    arrives_at = models.DateTimeField()
    seats_offered = models.PositiveSmallIntegerField()
    #: How passengers find the car at the first pickup.
    meeting_note = models.CharField(max_length=240, blank=True)

    instant = models.BooleanField(default=True)
    women_only = models.BooleanField(default=False)
    smoking = models.BooleanField(default=False)
    large_bags = models.BooleanField(default=True)
    pets = models.BooleanField(default=False)

    distance_m = models.PositiveIntegerField()
    duration_s = models.PositiveIntegerField()
    route_polyline = models.TextField()

    #: The stop the car is at, or left last. 0 is the first pickup.
    current_stop = models.PositiveSmallIntegerField(default=0)
    #: The driver's last known place while the ride is moving. Cleared when it ends.
    last_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    last_longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    last_heading = models.FloatField(null=True, blank=True)
    last_position_at = models.DateTimeField(null=True, blank=True)

    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancel_reason = models.CharField(max_length=240, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("departs_at",)
        constraints = [
            # A driver cannot be on two rides at once.
            ExclusionConstraint(
                name="shared_driver_rides_no_overlap",
                expressions=(
                    ("driver", RangeOperators.EQUAL),
                    (_TsTzRange("departs_at", "arrives_at"), RangeOperators.OVERLAPS),
                ),
                condition=~Q(status__in=(RideStatus.CANCELLED, RideStatus.COMPLETED)),
            ),
            models.CheckConstraint(
                condition=Q(arrives_at__gt=F("departs_at")), name="shared_ride_ends_after_start"
            ),
            models.CheckConstraint(
                condition=Q(seats_offered__gte=1, seats_offered__lte=F("car_seats"))
                & Q(car_seats__lte=MAX_CAR_SEATS),
                name="shared_ride_seats_fit_car",
            ),
            models.CheckConstraint(
                condition=~Q(status=RideStatus.CANCELLED)
                | (Q(cancelled_at__isnull=False) & ~Q(cancel_reason="")),
                name="shared_ride_cancel_says_why",
            ),
        ]
        indexes = [
            models.Index(fields=("status", "departs_at"), name="shared_ride_status_time"),
            models.Index(fields=("driver", "-departs_at"), name="shared_ride_driver_time"),
        ]

    def __str__(self) -> str:
        return f"{self.code}:{self.status}"


class SharedStop(models.Model):
    """A place on the ride: the start, the driver's own stops, and the end, in order."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ride = models.ForeignKey(SharedRide, on_delete=models.CASCADE, related_name="stops")
    #: Empty once the driver removes a stop that an ended booking still names.
    position = models.PositiveSmallIntegerField(null=True, blank=True)
    town = models.CharField(max_length=80)
    meeting_point = models.CharField(max_length=160)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LATITUDE)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LONGITUDE)
    use = models.CharField(max_length=6, choices=StopUse.choices, default=StopUse.BOTH)
    planned_at = models.DateTimeField()
    #: Per seat, from the start. The price of a part is the difference between its two stops.
    price_paise = models.PositiveIntegerField()
    distance_m = models.PositiveIntegerField(help_text="Road metres from the start.")
    arrived_at = models.DateTimeField(null=True, blank=True)
    #: How far the driver's phone was from the meeting point when they tapped "arrived".
    arrived_distance_m = models.PositiveIntegerField(null=True, blank=True)
    left_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("ride", "position")
        constraints = [
            models.UniqueConstraint(
                fields=("ride", "position"),
                name="shared_stop_order",
                deferrable=models.Deferrable.DEFERRED,
            ),
            models.CheckConstraint(
                condition=Q(position=0, price_paise=0) | Q(position__gt=0, price_paise__gt=0),
                name="shared_stop_price_from_start",
            ),
        ]
        indexes = [
            models.Index(fields=("planned_at", "latitude", "longitude"), name="shared_stop_search"),
        ]

    def __str__(self) -> str:
        return f"{self.position}:{self.town}"


# --- Bookings ---------------------------------------------------------------------------------


class BookingStatus(models.TextChoices):
    REQUESTED = "REQUESTED", "Waiting for the driver"
    TO_PAY = "TO_PAY", "Waiting for payment"
    BOOKED = "BOOKED", "Booked"
    ON_BOARD = "ON_BOARD", "On board"
    DROPPED = "DROPPED", "Dropped off"
    NO_SHOW = "NO_SHOW", "Did not come"
    CANCELLED = "CANCELLED", "Cancelled"
    WITHDRAWN = "WITHDRAWN", "Withdrawn by the passenger"
    DECLINED = "DECLINED", "Declined by the driver"
    EXPIRED = "EXPIRED", "No reply in time"
    RELEASED = "RELEASED", "Not paid in time"
    #: Paid after the hold ended, when the seats were already gone. Refunded in full.
    SOLD_OUT = "SOLD_OUT", "Seats sold"


#: Seats these bookings use count as taken on every part of the route they cover.
SEAT_HOLDING_STATUSES = (
    BookingStatus.TO_PAY,
    BookingStatus.BOOKED,
    BookingStatus.ON_BOARD,
    BookingStatus.DROPPED,
    BookingStatus.NO_SHOW,
)
LIVE_BOOKING_STATUSES = (
    BookingStatus.REQUESTED,
    BookingStatus.TO_PAY,
    BookingStatus.BOOKED,
    BookingStatus.ON_BOARD,
)
#: Paid, and the fare is earned when the ride completes.
PAID_BOOKING_STATUSES = (
    BookingStatus.BOOKED,
    BookingStatus.ON_BOARD,
    BookingStatus.DROPPED,
    BookingStatus.NO_SHOW,
)


class BookingSide(models.TextChoices):
    RIDER = "RIDER", "Passenger"
    DRIVER = "DRIVER", "Driver"
    OPERATIONS = "OPERATIONS", "Operations"
    SYSTEM = "SYSTEM", "System"


class SharedBooking(models.Model):
    """Seats one customer reserved between two stops of a ride."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    #: What people say on the phone: OS and digits.
    code = models.CharField(max_length=12, unique=True)
    ride = models.ForeignKey(SharedRide, on_delete=models.PROTECT, related_name="bookings")
    rider = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="shared_bookings"
    )
    rules = models.ForeignKey(SharedTripRules, on_delete=models.PROTECT, related_name="+")
    from_stop = models.ForeignKey(SharedStop, on_delete=models.PROTECT, related_name="+")
    to_stop = models.ForeignKey(SharedStop, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=10, choices=BookingStatus.choices)

    #: Seats still wanted. Cancelling some lowers it; `seats_at_start` keeps the first number.
    seats = models.PositiveSmallIntegerField()
    seats_at_start = models.PositiveSmallIntegerField()
    seat_price_paise = models.PositiveIntegerField()
    platform_fee_paise = models.PositiveIntegerField()
    tax_paise = models.PositiveIntegerField(default=0)
    #: Fare kept from seats cancelled late. It goes to the driver when the ride completes.
    kept_fare_paise = models.PositiveIntegerField(default=0)

    #: The traveller's own number when someone else booked for them.
    traveller_phone = models.CharField(max_length=16, blank=True)
    reply_by = models.DateTimeField(null=True, blank=True)
    pay_by = models.DateTimeField(null=True, blank=True)
    payment_attempt = models.ForeignKey(
        "commerce.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="shared_bookings",
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    decline_reason = models.CharField(max_length=120, blank=True)

    pin_attempts = models.PositiveSmallIntegerField(default=0)
    #: How many of the group came.
    boarded_seats = models.PositiveSmallIntegerField(null=True, blank=True)
    boarded_at = models.DateTimeField(null=True, blank=True)
    dropped_at = models.DateTimeField(null=True, blank=True)
    no_show_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.CharField(max_length=10, choices=BookingSide.choices, blank=True)
    cancel_reason = models.CharField(max_length=240, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("ride", "rider"),
                condition=Q(status__in=LIVE_BOOKING_STATUSES),
                name="shared_one_live_booking_per_ride",
            ),
            models.UniqueConstraint(
                fields=("payment_attempt",),
                condition=Q(payment_attempt__isnull=False),
                name="shared_attempt_pays_one_booking",
            ),
            models.CheckConstraint(
                condition=Q(seats_at_start__gte=1, seats_at_start__lte=MAX_CAR_SEATS)
                & Q(seats__lte=F("seats_at_start"))
                & (Q(seats__gte=1) | Q(status=BookingStatus.CANCELLED)),
                name="shared_booking_seats_in_range",
            ),
            models.CheckConstraint(
                condition=~Q(status=BookingStatus.REQUESTED) | Q(reply_by__isnull=False),
                name="shared_request_has_reply_time",
            ),
            models.CheckConstraint(
                condition=~Q(status=BookingStatus.TO_PAY) | Q(pay_by__isnull=False),
                name="shared_hold_has_pay_time",
            ),
            models.CheckConstraint(
                condition=~Q(status__in=PAID_BOOKING_STATUSES) | Q(paid_at__isnull=False),
                name="shared_booked_is_paid",
            ),
            models.CheckConstraint(
                condition=~Q(status=BookingStatus.CANCELLED)
                | (Q(cancelled_at__isnull=False) & ~Q(cancelled_by="")),
                name="shared_booking_cancel_is_named",
            ),
            models.CheckConstraint(
                condition=Q(pin_attempts__lte=MAX_PIN_TRIES), name="shared_pin_attempts_in_range"
            ),
            models.CheckConstraint(
                condition=Q(boarded_seats__isnull=True)
                | Q(boarded_seats__gte=1, boarded_seats__lte=F("seats")),
                name="shared_boarded_within_seats",
            ),
        ]
        indexes = [
            models.Index(fields=("rider", "-created_at"), name="shared_booking_rider_recent"),
            models.Index(fields=("status", "reply_by"), name="shared_booking_reply_due"),
            models.Index(fields=("status", "pay_by"), name="shared_booking_pay_due"),
        ]

    def __str__(self) -> str:
        return f"{self.code}:{self.status}"

    @property
    def fare_paise(self) -> int:
        """The fare for the seats first reserved."""
        return int(self.seat_price_paise * self.seats_at_start)

    @property
    def total_paise(self) -> int:
        """What the booking was charged for: the fare, the platform fee and any tax."""
        return int(self.fare_paise + self.platform_fee_paise + self.tax_paise)


class SharedPassenger(models.Model):
    """One person on a booking. Each has a seat, children too."""

    class Luggage(models.TextChoices):
        NONE = "NONE", "No bag"
        CABIN = "CABIN", "Cabin bag"
        LARGE = "LARGE", "Large bag"

    booking = models.ForeignKey(SharedBooking, on_delete=models.CASCADE, related_name="passengers")
    position = models.PositiveSmallIntegerField()
    name = models.CharField(max_length=80)
    is_child = models.BooleanField(default=False)
    luggage = models.CharField(max_length=6, choices=Luggage.choices, default=Luggage.CABIN)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("position",)
        constraints = [
            models.UniqueConstraint(fields=("booking", "position"), name="shared_passenger_order"),
            models.CheckConstraint(condition=~Q(name=""), name="shared_passenger_named"),
        ]

    def __str__(self) -> str:
        return f"{self.booking_id}:{self.position}"


class SharedTransition(_AppendOnly):
    """Append-only history of a ride and its bookings: what changed, who did it and why."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ride = models.ForeignKey(SharedRide, on_delete=models.PROTECT, related_name="transitions")
    #: Empty for a change to the ride itself.
    booking = models.ForeignKey(
        SharedBooking, null=True, blank=True, on_delete=models.PROTECT, related_name="transitions"
    )
    from_status = models.CharField(max_length=10, blank=True)
    to_status = models.CharField(max_length=10)
    #: A plain sentence for the Operations history, with no phone numbers or addresses.
    event = models.CharField(max_length=160)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    side = models.CharField(max_length=10, choices=BookingSide.choices)
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("at",)
        constraints = [
            models.CheckConstraint(
                condition=Q(side=BookingSide.SYSTEM) | Q(actor__isnull=False),
                name="shared_transition_actor_is_named",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.ride_id}:{self.to_status}"


class SharedChange(models.Model):
    """The driver changed a booked passenger's pickup. They accept it, or cancel for free."""

    class Status(models.TextChoices):
        WAITING = "WAITING", "Waiting for the passenger"
        ACCEPTED = "ACCEPTED", "Accepted"
        CANCELLED = "CANCELLED", "Booking cancelled"
        REPLACED = "REPLACED", "A newer change replaced it"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    booking = models.ForeignKey(SharedBooking, on_delete=models.CASCADE, related_name="changes")
    old_pickup_at = models.DateTimeField()
    new_pickup_at = models.DateTimeField()
    old_meeting_point = models.CharField(max_length=160)
    new_meeting_point = models.CharField(max_length=160)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.WAITING)
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("booking",), condition=Q(status="WAITING"), name="shared_one_waiting_change"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.booking_id}:{self.status}"


# --- Around a trip ----------------------------------------------------------------------------


class SharedMessage(models.Model):
    """Chat between a booking's passenger and the driver."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    booking = models.ForeignKey(SharedBooking, on_delete=models.PROTECT, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    body = models.CharField(max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = [
            models.CheckConstraint(condition=~Q(body=""), name="shared_message_not_empty"),
        ]

    def __str__(self) -> str:
        return f"{self.booking_id}:{self.created_at}"


class SharedRating(models.Model):
    """One side's stars for the other, once per booking."""

    booking = models.ForeignKey(SharedBooking, on_delete=models.PROTECT, related_name="ratings")
    side = models.CharField(max_length=10, choices=BookingSide.choices)
    stars = models.PositiveSmallIntegerField()
    comment = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("booking", "side"), name="shared_rate_once"),
            models.CheckConstraint(
                condition=Q(stars__gte=1, stars__lte=5), name="shared_rating_one_to_five"
            ),
            models.CheckConstraint(
                condition=Q(side__in=("RIDER", "DRIVER")), name="shared_rating_by_a_traveller"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.booking_id}:{self.stars}"


class _RoutePair(models.Model):
    from_town = models.CharField(max_length=80)
    from_latitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LATITUDE)
    from_longitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LONGITUDE)
    to_town = models.CharField(max_length=80)
    to_latitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LATITUDE)
    to_longitude = models.DecimalField(max_digits=9, decimal_places=6, validators=_LONGITUDE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        abstract = True


class SharedSavedRoute(_RoutePair):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="shared_saved_routes"
    )

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("user", "from_town", "to_town"), name="shared_save_route_once"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.from_town}-{self.to_town}"


class SharedAlert(_RoutePair):
    """Tell me when someone posts a ride on this route that day."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="shared_alerts"
    )
    travel_on = models.DateField()
    seats = models.PositiveSmallIntegerField(default=1)
    women_only = models.BooleanField(default=False)

    class Meta:
        ordering = ("travel_on", "-created_at")
        constraints = [
            models.UniqueConstraint(
                fields=("user", "from_town", "to_town", "travel_on"), name="shared_alert_once"
            ),
            models.CheckConstraint(
                condition=Q(seats__gte=1, seats__lte=MAX_CAR_SEATS), name="shared_alert_seats"
            ),
        ]
        indexes = [models.Index(fields=("travel_on",), name="shared_alert_day")]

    def __str__(self) -> str:
        return f"{self.from_town}-{self.to_town}:{self.travel_on}"


class SharedSos(models.Model):
    """An SOS raised on a shared ride, until Operations resolves it."""

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        RESOLVED = "RESOLVED", "Resolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ride = models.ForeignKey(SharedRide, on_delete=models.PROTECT, related_name="sos_events")
    #: Empty when the driver raised it.
    booking = models.ForeignKey(
        SharedBooking, null=True, blank=True, on_delete=models.PROTECT, related_name="sos_events"
    )
    raised_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    resolution_note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=Q(status="OPEN", resolved_at__isnull=True, resolved_by__isnull=True)
                | Q(status="RESOLVED", resolved_at__isnull=False, resolved_by__isnull=False),
                name="shared_sos_resolution_is_named",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.ride_id}:{self.status}"


class SharedReport(models.Model):
    """A passenger or driver told us about the other."""

    class Kind(models.TextChoices):
        SAFETY = "SAFETY", "Safety concern"
        BEHAVIOUR = "BEHAVIOUR", "Behaviour"
        DIFFERENT_PERSON = "DIFFERENT_PERSON", "Different driver or car"
        MISSED_PICKUP = "MISSED_PICKUP", "Missed pickup"
        PAYMENT = "PAYMENT", "Payment issue"
        OTHER = "OTHER", "Other"

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        CLOSED = "CLOSED", "No action"
        WARNED = "WARNED", "Warned"
        BLOCKED = "BLOCKED", "Person blocked"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=12, unique=True)
    booking = models.ForeignKey(SharedBooking, on_delete=models.PROTECT, related_name="reports")
    reported_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="shared_reports_made"
    )
    about = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="shared_reports_received"
    )
    by_side = models.CharField(max_length=10, choices=BookingSide.choices)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    details = models.CharField(max_length=1000)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.OPEN)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=Q(status="OPEN", decided_at__isnull=True)
                | (~Q(status="OPEN") & Q(decided_at__isnull=False, decided_by__isnull=False)),
                name="shared_report_decision_is_named",
            ),
        ]

    def __str__(self) -> str:
        return self.code


class DisputeStatus(models.TextChoices):
    OPEN = "OPEN", "Open"
    REFUNDED = "REFUNDED", "Refunded"
    KEPT = "KEPT", "Charge kept"


class SharedDispute(models.Model):
    """A passenger says a charge is wrong. The driver's money for that booking waits."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=12, unique=True)
    booking = models.OneToOneField(SharedBooking, on_delete=models.PROTECT, related_name="dispute")
    kind = models.CharField(max_length=16, choices=SharedReport.Kind.choices)
    details = models.CharField(max_length=1000)
    status = models.CharField(
        max_length=8, choices=DisputeStatus.choices, default=DisputeStatus.OPEN
    )
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=Q(status="OPEN", decided_at__isnull=True)
                | (
                    ~Q(status="OPEN")
                    & Q(decided_at__isnull=False, decided_by__isnull=False)
                    & ~Q(decision_note="")
                ),
                name="shared_dispute_decision_is_named",
            ),
        ]

    def __str__(self) -> str:
        return self.code

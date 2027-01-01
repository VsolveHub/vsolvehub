"""VSolve Rides V1: bike, auto and cab rides.

Money is integer paise, calculated on the server. Every invariant that matters is also a database
constraint, so a bug in a service cannot write an impossible row.
"""

import operator
import uuid
from collections.abc import Iterable
from functools import reduce
from typing import Any

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

__all__ = [
    "CARD_FIELDS_BY_KIND",
    "KIND_VEHICLE_TYPES",
    "OPEN_RIDE_STATES",
    "PARCEL_LIMIT_FIELDS",
    "RATE_FIELDS",
    "RENTAL_HOURS",
    "RENTAL_PACKAGE_FIELDS",
    "TAXI_RATE_FIELDS",
    "TRACKED_RIDE_STATES",
    "ActorKind",
    "CaptainDailyFee",
    "CaptainDutySession",
    "CaptainFeeSlab",
    "CaptainPass",
    "CaptainPassPlan",
    "CaptainVehicle",
    "FareQuote",
    "ParcelDetails",
    "RateCardCopy",
    "Ride",
    "RideKind",
    "RideOffer",
    "RideRateCard",
    "RideRating",
    "RideSosEvent",
    "RideState",
    "RideTrackPoint",
    "RideTransition",
    "VehicleType",
    "normalise_registration_number",
]


def normalise_registration_number(value: str) -> str:
    """Upper-case with no spaces, so two spellings of one plate are one plate."""
    return "".join(value.split()).upper()


class VehicleType(models.TextChoices):
    BIKE = "BIKE", "Bike"
    AUTO = "AUTO", "Auto"
    CAB = "CAB", "Cab"
    #: Taxi (ADR-0016, D2, D4): what each type means is checked by Operations at approval.
    EV_CAB = "EV_CAB", "EV Cab"
    PREMIUM = "PREMIUM", "Premium"
    SUV = "SUV", "SUV"
    INNOVA = "INNOVA", "Innova"
    TEMPO = "TEMPO", "Tempo Traveller"


class RideKind(models.TextChoices):
    """A ride, a Pick up & Drop parcel (ADR-0015), or a Taxi rental or outstation (ADR-0016)."""

    RIDE = "RIDE", "Ride"
    PARCEL = "PARCEL", "Pick up & Drop"
    RENTAL = "RENTAL", "Rental"
    OUTSTATION = "OUTSTATION", "Outstation"


#: Which vehicle types each kind offers (Taxi brief D3). A rate card check constraint enforces it.
KIND_VEHICLE_TYPES: dict[str, tuple[str, ...]] = {
    RideKind.RIDE: (
        VehicleType.BIKE,
        VehicleType.AUTO,
        VehicleType.CAB,
        VehicleType.EV_CAB,
        VehicleType.PREMIUM,
        VehicleType.SUV,
        VehicleType.INNOVA,
    ),
    RideKind.PARCEL: (VehicleType.BIKE, VehicleType.AUTO),
    RideKind.RENTAL: (
        VehicleType.CAB,
        VehicleType.EV_CAB,
        VehicleType.PREMIUM,
        VehicleType.SUV,
        VehicleType.INNOVA,
        VehicleType.TEMPO,
    ),
    RideKind.OUTSTATION: (
        VehicleType.CAB,
        VehicleType.PREMIUM,
        VehicleType.SUV,
        VehicleType.INNOVA,
        VehicleType.TEMPO,
    ),
}

#: Rental packages in hours (D10). Also `RIDES_RENTAL_HOURS`; a constraint cannot read settings.
RENTAL_HOURS = (2, 4, 8)


class CaptainVehicle(models.Model):
    """The one vehicle a ride captain drives. A captain is a partner on the `RIDE_CAPTAIN` track."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    partner = models.OneToOneField(
        "partners.PartnerProfile",
        on_delete=models.PROTECT,
        related_name="ride_vehicle",
    )
    vehicle_type = models.CharField(max_length=8, choices=VehicleType.choices)
    #: Stored upper-case with no spaces, so two spellings cannot be two vehicles.
    registration_number = models.CharField(max_length=16, unique=True)
    make_model = models.CharField(max_length=120)
    colour = models.CharField(max_length=40)
    #: "Take parcel orders". Only Bike and Auto captains may change it; a cab is never offered one.
    takes_parcels = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=~Q(registration_number=""),
                name="rides_vehicle_registration_present",
            ),
        ]

    def __str__(self) -> str:
        return self.registration_number

    def save(self, *args: Any, **kwargs: Any) -> None:
        self.registration_number = normalise_registration_number(self.registration_number)
        super().save(*args, **kwargs)


#: A rate card's price fields: what Operations sets and what a new version copies.
RATE_FIELDS = (
    "base_fare_paise",
    "included_distance_m",
    "per_km_paise",
    "per_minute_paise",
    "minimum_fare_paise",
    "free_waiting_minutes",
    "waiting_per_minute_paise",
)


#: What a Pick up & Drop card adds to the prices: the limits shown to customers (D5).
PARCEL_LIMIT_FIELDS = ("max_parcel_weight_grams", "parcel_size_label")

#: What a rental or outstation card adds to the prices (Taxi brief §4.1).
TAXI_RATE_FIELDS = (
    "rental_2h_paise",
    "rental_4h_paise",
    "rental_8h_paise",
    "round_trip_per_km_paise",
    "round_trip_min_km_per_day",
)

#: A rental card's package prices: at least one is set; an empty one is not offered (D10).
RENTAL_PACKAGE_FIELDS = ("rental_2h_paise", "rental_4h_paise", "rental_8h_paise")

#: The price fields a card of each kind is made of (Taxi brief §4.1). The others stay 0 or empty.
CARD_FIELDS_BY_KIND: dict[str, tuple[str, ...]] = {
    RideKind.RIDE: RATE_FIELDS,
    RideKind.PARCEL: (*RATE_FIELDS, *PARCEL_LIMIT_FIELDS),
    RideKind.RENTAL: (
        "per_km_paise",
        "per_minute_paise",
        "free_waiting_minutes",
        "waiting_per_minute_paise",
        *RENTAL_PACKAGE_FIELDS,
    ),
    RideKind.OUTSTATION: (
        "per_km_paise",
        "minimum_fare_paise",
        "free_waiting_minutes",
        "waiting_per_minute_paise",
        "round_trip_per_km_paise",
        "round_trip_min_km_per_day",
    ),
}


def _any_of(conditions: Iterable[Q]) -> Q:
    """One `Q` that holds when any of `conditions` does."""
    return reduce(operator.or_, conditions)


_NO_RENTAL = Q(
    rental_2h_paise__isnull=True, rental_4h_paise__isnull=True, rental_8h_paise__isnull=True
)
_NO_ROUND_TRIP = Q(round_trip_per_km_paise__isnull=True, round_trip_min_km_per_day__isnull=True)

#: The drop is empty for a rental (no destination, D10) and set for every other kind.
_DROP_MATCHES_KIND = Q(
    kind=RideKind.RENTAL, drop_latitude__isnull=True, drop_longitude__isnull=True, drop_label=""
) | (~Q(kind=RideKind.RENTAL) & Q(drop_latitude__isnull=False, drop_longitude__isnull=False))
#: Rental hours on a rental only, and one of the packages (D10).
_RENTAL_HOURS_MATCH_KIND = Q(
    kind=RideKind.RENTAL, rental_hours__isnull=False, rental_hours__in=RENTAL_HOURS
) | (~Q(kind=RideKind.RENTAL) & Q(rental_hours__isnull=True))
#: A round trip is an outstation trip with a return time (D12, D14); nothing else has one.
_ROUND_TRIP_HAS_RETURN = Q(round_trip=True, kind=RideKind.OUTSTATION, return_at__isnull=False) | Q(
    round_trip=False, return_at__isnull=True
)


class RideRateCard(models.Model):
    """Operations' price list for one vehicle type and kind in one service area.

    A vehicle type is bookable in an area only while it has an active card of that kind: that is
    the only on/off switch, for rides and for Pick up & Drop alike. An edit is a new row with the
    next `version`, and the old row is deactivated, so a quote keeps the exact numbers it was
    priced on. A parcel card also carries the limits shown to customers.

    Every money value is integer paise. Positive integer fields make "never negative" a database
    rule, not just a serializer rule.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    service_area = models.ForeignKey(
        "locations.ServiceArea",
        on_delete=models.PROTECT,
        related_name="ride_rate_cards",
    )
    vehicle_type = models.CharField(max_length=8, choices=VehicleType.choices)
    kind = models.CharField(max_length=12, choices=RideKind.choices, default=RideKind.RIDE)
    #: Parcel cards only (null on a ride card): the heaviest item this vehicle takes, in grams,
    #: and a label such as "40 x 30 x 20 cm".
    max_parcel_weight_grams = models.PositiveIntegerField(null=True, blank=True)
    parcel_size_label = models.CharField(max_length=40, blank=True)

    base_fare_paise = models.PositiveBigIntegerField()
    #: Distance the base fare already covers, in metres. `per_km_paise` applies beyond it.
    included_distance_m = models.PositiveIntegerField()
    per_km_paise = models.PositiveBigIntegerField()
    per_minute_paise = models.PositiveBigIntegerField()
    minimum_fare_paise = models.PositiveBigIntegerField()
    free_waiting_minutes = models.PositiveSmallIntegerField()
    waiting_per_minute_paise = models.PositiveBigIntegerField()
    #: Rental cards only (Taxi brief §4.1): the price of each package; empty = not offered. On a
    #: rental card `per_km_paise` and `per_minute_paise` are the extra-km and extra-minute rates.
    rental_2h_paise = models.PositiveBigIntegerField(null=True, blank=True)
    rental_4h_paise = models.PositiveBigIntegerField(null=True, blank=True)
    rental_8h_paise = models.PositiveBigIntegerField(null=True, blank=True)
    #: Outstation cards only: the round-trip rate and the km billed at least per day (D13). On an
    #: outstation card `per_km_paise` is the one-way rate and `minimum_fare_paise` its minimum.
    round_trip_per_km_paise = models.PositiveBigIntegerField(null=True, blank=True)
    round_trip_min_km_per_day = models.PositiveSmallIntegerField(null=True, blank=True)

    is_active = models.BooleanField(default=True)
    #: Starts at 1 and goes up by one per edit, per (area, vehicle type, kind).
    version = models.PositiveIntegerField(default=1)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="ride_rate_cards_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("service_area", "kind", "vehicle_type", "-version")
        constraints = [
            # The on/off switch: at most one live price per area, vehicle type and kind.
            models.UniqueConstraint(
                fields=("service_area", "vehicle_type", "kind"),
                condition=Q(is_active=True),
                name="rides_one_active_rate_card_per_area_vehicle",
            ),
            models.UniqueConstraint(
                fields=("service_area", "vehicle_type", "kind", "version"),
                name="rides_unique_rate_card_version",
            ),
            models.CheckConstraint(
                condition=Q(version__gte=1),
                name="rides_rate_card_version_from_one",
            ),
            # Each kind offers only its own vehicle types (Taxi D3; parcels Bike and Auto).
            models.CheckConstraint(
                condition=_any_of(
                    Q(kind=kind, vehicle_type__in=vehicle_types)
                    for kind, vehicle_types in KIND_VEHICLE_TYPES.items()
                ),
                name="rides_card_vehicle_allowed_for_kind",
            ),
            # A parcel card states its limits; no other card has any.
            models.CheckConstraint(
                condition=(
                    Q(
                        kind=RideKind.PARCEL,
                        max_parcel_weight_grams__isnull=False,
                        max_parcel_weight_grams__gt=0,
                    )
                    & ~Q(parcel_size_label="")
                )
                | (
                    ~Q(kind=RideKind.PARCEL)
                    & Q(max_parcel_weight_grams__isnull=True, parcel_size_label="")
                ),
                name="rides_parcel_card_has_limits",
            ),
            # The price fields each kind uses (Taxi brief §4.1).
            models.CheckConstraint(
                condition=(
                    Q(kind__in=(RideKind.RIDE, RideKind.PARCEL)) & _NO_RENTAL & _NO_ROUND_TRIP
                )
                | (
                    Q(
                        kind=RideKind.RENTAL,
                        base_fare_paise=0,
                        included_distance_m=0,
                        minimum_fare_paise=0,
                    )
                    & (
                        Q(rental_2h_paise__isnull=False)
                        | Q(rental_4h_paise__isnull=False)
                        | Q(rental_8h_paise__isnull=False)
                    )
                    & _NO_ROUND_TRIP
                )
                | (
                    Q(
                        kind=RideKind.OUTSTATION,
                        base_fare_paise=0,
                        included_distance_m=0,
                        per_minute_paise=0,
                        round_trip_per_km_paise__isnull=False,
                        round_trip_min_km_per_day__isnull=False,
                    )
                    & _NO_RENTAL
                ),
                name="rides_rate_card_fields_match_kind",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.service_area_id}:{self.vehicle_type}:v{self.version}"


class RateCardCopy(models.Model):
    """One confirmed "copy rate cards" run by Operations: who, when, from which area, to which.

    A preview writes nothing. A confirmed run always leaves a row, even when every card already
    existed, so a repeat is on record too.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    source_area = models.ForeignKey(
        "locations.ServiceArea", on_delete=models.PROTECT, related_name="+"
    )
    #: The target areas' ids, as the request listed them.
    target_area_ids = models.JSONField()
    created_count = models.PositiveIntegerField()
    skipped_count = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"copy from {self.source_area_id}: {self.created_count} created"


class FareQuote(models.Model):
    """One upfront price for one vehicle type on one route, shown to a rider.

    It keeps its own copy of the route and the rate-card version, so a later price change never
    alters a fare the rider has already seen. It lives for `RIDES_QUOTE_TTL_SECONDS` and books at
    most one ride: `consumed_at` is set when it does.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rider = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="ride_quotes",
    )
    service_area = models.ForeignKey(
        "locations.ServiceArea",
        on_delete=models.PROTECT,
        related_name="ride_quotes",
    )
    vehicle_type = models.CharField(max_length=8, choices=VehicleType.choices)
    kind = models.CharField(max_length=12, choices=RideKind.choices, default=RideKind.RIDE)
    rate_card = models.ForeignKey(RideRateCard, on_delete=models.PROTECT, related_name="quotes")
    rate_card_version = models.PositiveIntegerField()

    pickup_latitude = models.DecimalField(max_digits=9, decimal_places=6)
    pickup_longitude = models.DecimalField(max_digits=9, decimal_places=6)
    pickup_label = models.CharField(max_length=255)
    #: Empty only for a rental, which has no destination (D10).
    drop_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    drop_longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    drop_label = models.CharField(max_length=255, blank=True)
    #: Booked for later (D6); empty = now.
    pickup_at = models.DateTimeField(null=True, blank=True)
    #: Rentals only: 2, 4 or 8 (D10).
    rental_hours = models.PositiveSmallIntegerField(null=True, blank=True)
    #: Outstation only: a round trip, with its return time (D12, D14).
    round_trip = models.BooleanField(default=False)
    return_at = models.DateTimeField(null=True, blank=True)
    #: Outstation only: places the rider wants to stop at on the way out, in order, at most
    #: `RIDES_OUTSTATION_MAX_STOPS`. Each is `{latitude, longitude, address}`, coordinates as text.
    stops = models.JSONField(default=list, blank=True)
    #: Outstation only: what the road's tolls usually come to, one way, when the routing provider
    #: knows. Empty = not known, and the app shows no amount. Never part of the fare.
    toll_paise = models.PositiveBigIntegerField(null=True, blank=True)

    distance_m = models.PositiveIntegerField()
    duration_s = models.PositiveIntegerField()
    route_polyline = models.TextField()
    fare_paise = models.PositiveBigIntegerField()

    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=Q(rate_card_version__gte=1),
                name="rides_quote_rate_card_version_from_one",
            ),
            models.CheckConstraint(
                condition=Q(expires_at__gt=models.F("created_at")),
                name="rides_quote_expires_after_creation",
            ),
            models.CheckConstraint(
                condition=Q(pickup_latitude__gte=-90, pickup_latitude__lte=90)
                & Q(pickup_longitude__gte=-180, pickup_longitude__lte=180)
                & (Q(drop_latitude__isnull=True) | Q(drop_latitude__gte=-90, drop_latitude__lte=90))
                & (
                    Q(drop_longitude__isnull=True)
                    | Q(drop_longitude__gte=-180, drop_longitude__lte=180)
                ),
                name="rides_quote_coordinates_in_range",
            ),
            models.CheckConstraint(
                condition=_DROP_MATCHES_KIND, name="rides_quote_drop_matches_kind"
            ),
            models.CheckConstraint(
                condition=_RENTAL_HOURS_MATCH_KIND, name="rides_quote_rental_hours_match_kind"
            ),
            models.CheckConstraint(
                condition=_ROUND_TRIP_HAS_RETURN, name="rides_quote_round_trip_has_return"
            ),
            models.CheckConstraint(
                condition=Q(kind=RideKind.OUTSTATION) | Q(stops=[], toll_paise__isnull=True),
                name="rides_quote_stops_on_outstation_only",
            ),
        ]
        indexes = [models.Index(fields=("rider", "-created_at"), name="rides_quote_rider_recent")]

    def __str__(self) -> str:
        return f"{self.vehicle_type}:{self.fare_paise}p"


# --- Captain supply ---------------------------------------------------------------------------


class CaptainPassPlan(models.Model):
    """A pass Operations sells to captains. A captain needs an active pass to go on duty."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.SlugField(max_length=80, unique=True)
    name = models.CharField(max_length=120)
    price_paise = models.PositiveBigIntegerField()
    duration_hours = models.PositiveSmallIntegerField()
    #: Empty means every vehicle type (Taxi brief A4).
    vehicle_type = models.CharField(
        max_length=8, choices=VehicleType.choices, null=True, blank=True
    )
    #: Empty means no trip limit. A pass on this plan ends after the trip that reaches it.
    max_trips = models.PositiveSmallIntegerField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("price_paise", "code")
        constraints = [
            models.CheckConstraint(
                condition=Q(duration_hours__gte=1), name="rides_pass_plan_lasts_an_hour_or_more"
            ),
            models.CheckConstraint(
                condition=Q(max_trips__isnull=True) | Q(max_trips__gte=1),
                name="rides_pass_plan_max_trips_one_or_more",
            ),
        ]

    def __str__(self) -> str:
        return self.code


class CaptainPass(models.Model):
    """A pass one captain bought. Copies `StaySubscription`: paid through commerce, then active."""

    class Status(models.TextChoices):
        PENDING_ACTIVATION = "PENDING_ACTIVATION", "Pending activation"
        #: Paid while another pass was running; starts the moment that one ends.
        QUEUED = "QUEUED", "Queued"
        ACTIVE = "ACTIVE", "Active"
        EXPIRED = "EXPIRED", "Expired"
        CANCELLED = "CANCELLED", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    partner = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="ride_passes"
    )
    plan = models.ForeignKey(CaptainPassPlan, on_delete=models.PROTECT, related_name="passes")
    #: The plan's trip limit when bought; null for no limit. Copied so an edit to the plan never
    #: changes a pass already sold, as its price and dates never change either.
    max_trips = models.PositiveSmallIntegerField(null=True, blank=True)
    #: Null for a ₹0 plan, which needs no payment.
    payment_attempt = models.OneToOneField(
        "commerce.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="ride_captain_pass",
    )
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.PENDING_ACTIVATION
    )
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("partner",),
                condition=Q(status="ACTIVE"),
                name="rides_one_active_pass_per_captain",
            ),
            models.UniqueConstraint(
                fields=("partner",),
                condition=Q(status="QUEUED"),
                name="rides_one_queued_pass_per_captain",
            ),
            # An active pass always knows exactly when it ends.
            models.CheckConstraint(
                condition=~Q(status="ACTIVE")
                | Q(starts_at__isnull=False, ends_at__gt=F("starts_at")),
                name="rides_active_pass_has_a_window",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.partner_id}:{self.plan_id}:{self.status}"


class CaptainFeeSlab(models.Model):
    """What a captain pays for a day that earned at least `from_paise`, set by Operations.

    The slab with the highest `from_paise` the day reached applies, so slabs never overlap.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    vehicle_type = models.CharField(max_length=8, choices=VehicleType.choices)
    from_paise = models.PositiveBigIntegerField()
    fee_paise = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("vehicle_type", "from_paise")
        constraints = [
            models.UniqueConstraint(
                fields=("vehicle_type", "from_paise"), name="rides_one_fee_slab_per_start"
            ),
            # Razorpay cannot collect less than ₹1.
            models.CheckConstraint(
                condition=Q(fee_paise=0) | Q(fee_paise__gte=100),
                name="rides_fee_slab_free_or_a_rupee_or_more",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.vehicle_type}:{self.from_paise}p:{self.fee_paise}p"


class CaptainDailyFee(models.Model):
    """One captain's finished day: what it earned and the fee for it, fixed once written.

    Due while `fee_paise` is above zero and `paid_at` is null. A day with no fee is kept too, so
    a later change to the slabs never charges it.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    partner = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="ride_daily_fees"
    )
    #: The day in India time.
    day = models.DateField()
    vehicle_type = models.CharField(max_length=8, choices=VehicleType.choices)
    earned_paise = models.PositiveBigIntegerField()
    fee_paise = models.PositiveBigIntegerField()
    #: The latest payment started for this day. One payment can cover several days.
    payment_attempt = models.ForeignKey(
        "commerce.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="ride_daily_fees",
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-day", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("partner", "day"), name="rides_one_daily_fee_per_captain_day"
            ),
            models.CheckConstraint(
                condition=Q(paid_at__isnull=True)
                | Q(payment_attempt__isnull=False, fee_paise__gt=0),
                name="rides_paid_daily_fee_has_a_payment",
            ),
        ]
        indexes = [
            models.Index(
                fields=("partner",),
                condition=Q(fee_paise__gt=0, paid_at__isnull=True),
                name="rides_daily_fee_due",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.partner_id}:{self.day}:{self.fee_paise}p"


class CaptainDutySession(models.Model):
    """One stretch of a captain being on duty. Open while `ended_at` is null."""

    class EndReason(models.TextChoices):
        CAPTAIN_OFF = "CAPTAIN_OFF", "Captain went off duty"
        LOCATION_STALE = "LOCATION_STALE", "Location stopped arriving"
        PASS_EXPIRED = "PASS_EXPIRED", "Pass expired"
        FEE_DUE = "FEE_DUE", "Daily fee due"
        SUSPENDED = "SUSPENDED", "Captain suspended"
        OPERATIONS = "OPERATIONS", "Operations"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    partner = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="ride_duty_sessions"
    )
    started_at = models.DateTimeField(default=timezone.now)
    ended_at = models.DateTimeField(null=True, blank=True)
    end_reason = models.CharField(max_length=16, choices=EndReason.choices, blank=True)

    class Meta:
        ordering = ("-started_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("partner",),
                condition=Q(ended_at__isnull=True),
                name="rides_one_open_duty_session_per_captain",
            ),
            # Open with no reason, or closed after it started and with a reason.
            models.CheckConstraint(
                condition=Q(ended_at__isnull=True, end_reason="")
                | (Q(ended_at__gte=F("started_at")) & ~Q(end_reason="")),
                name="rides_duty_session_end_is_consistent",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.partner_id}:{self.started_at:%Y-%m-%d %H:%M}"


# --- Rides ------------------------------------------------------------------------------------


class RideState(models.TextChoices):
    #: Taxi (D7): booked for later, no search yet. Not open and not tracked.
    BOOKED = "BOOKED", "Booked"
    SEARCHING = "SEARCHING", "Searching"
    CAPTAIN_ASSIGNED = "CAPTAIN_ASSIGNED", "Captain assigned"
    CAPTAIN_ARRIVED = "CAPTAIN_ARRIVED", "Captain arrived"
    IN_TRIP = "IN_TRIP", "In trip"
    COMPLETED = "COMPLETED", "Completed"
    NO_CAPTAIN_FOUND = "NO_CAPTAIN_FOUND", "No captain found"
    CANCELLED = "CANCELLED", "Cancelled"
    #: Parcels only: the receiver was not there, so the item is going back to the pickup.
    RETURNING = "RETURNING", "Returning"
    #: Parcels only: handed back at the pickup.
    RETURNED = "RETURNED", "Returned"


#: States in which the ride still needs someone: the rider or captain cannot start another one.
OPEN_RIDE_STATES = (
    RideState.SEARCHING,
    RideState.CAPTAIN_ASSIGNED,
    RideState.CAPTAIN_ARRIVED,
    RideState.IN_TRIP,
    RideState.RETURNING,
)

#: States in which the captain's GPS is recorded as the ride's track and shown on the rider's map:
#: from the moment they are assigned until the trip ends, including a parcel coming back.
TRACKED_RIDE_STATES = (
    RideState.CAPTAIN_ASSIGNED,
    RideState.CAPTAIN_ARRIVED,
    RideState.IN_TRIP,
    RideState.RETURNING,
)

#: States that must name the captain doing the ride.
_CAPTAIN_STATES = (
    RideState.CAPTAIN_ASSIGNED,
    RideState.CAPTAIN_ARRIVED,
    RideState.IN_TRIP,
    RideState.COMPLETED,
    RideState.RETURNING,
    RideState.RETURNED,
)

#: States that have a fixed `final_fare_paise`. A parcel fixes it at pickup, so it is already
#: set when a return starts.
_FINAL_FARE_STATES = (RideState.COMPLETED, RideState.RETURNING, RideState.RETURNED)


class ActorKind(models.TextChoices):
    RIDER = "RIDER", "Rider"
    CAPTAIN = "CAPTAIN", "Captain"
    OPERATIONS = "OPERATIONS", "Operations"
    SYSTEM = "SYSTEM", "System"


class RoundTripStage(models.TextChoices):
    """The parts of an outstation round trip, in order."""

    OUTBOUND = "OUTBOUND", "On the way out"
    REACHED = "REACHED", "Reached the destination"
    WAITING = "WAITING", "Waiting for the rider"
    RETURNING = "RETURNING", "On the way back"


class Ride(models.Model):
    """A booked ride, from searching for a captain to payment.

    The pickup, drop and fare are copied from the quote, so the ride stands on its own. The OTP is
    never stored: it is derived from the ride id with `RIDES_OTP_SECRET`.
    """

    class PaymentMethod(models.TextChoices):
        CASH_OR_UPI = "CASH_OR_UPI", "Cash or UPI to the captain"

    class PaymentStatus(models.TextChoices):
        DUE = "DUE", "Due"
        COLLECTED = "COLLECTED", "Collected"
        #: Parcels only: the captain could not collect it. Operations follows up.
        UNPAID = "UNPAID", "Not paid"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rider = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="rides"
    )
    kind = models.CharField(max_length=12, choices=RideKind.choices, default=RideKind.RIDE)
    #: One-to-one: a quote books at most one ride.
    quote = models.OneToOneField(FareQuote, on_delete=models.PROTECT, related_name="ride")
    service_area = models.ForeignKey(
        "locations.ServiceArea", on_delete=models.PROTECT, related_name="rides"
    )
    vehicle_type = models.CharField(max_length=8, choices=VehicleType.choices)

    pickup_latitude = models.DecimalField(max_digits=9, decimal_places=6)
    pickup_longitude = models.DecimalField(max_digits=9, decimal_places=6)
    pickup_label = models.CharField(max_length=255)
    #: Empty only for a rental, which has no destination (D10).
    drop_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    drop_longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    drop_label = models.CharField(max_length=255, blank=True)
    #: Booked for later (D6); empty = now.
    pickup_at = models.DateTimeField(null=True, blank=True)
    #: Rentals only: 2, 4 or 8 (D10).
    rental_hours = models.PositiveSmallIntegerField(null=True, blank=True)
    #: Outstation only: a round trip, with its return time (D12, D14).
    round_trip = models.BooleanField(default=False)
    return_at = models.DateTimeField(null=True, blank=True)

    state = models.CharField(max_length=20, choices=RideState.choices, default=RideState.SEARCHING)
    captain = models.ForeignKey(
        "partners.PartnerProfile",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="rides_as_captain",
    )

    fare_paise = models.PositiveBigIntegerField()
    waiting_paise = models.PositiveBigIntegerField(default=0)
    #: Set when the trip completes (a parcel: at pickup): `fare_paise + waiting_paise`, plus the
    #: parcel's return leg once a return starts.
    final_fare_paise = models.PositiveBigIntegerField(null=True, blank=True)
    #: Rentals only, set at End trip (D11): use beyond the package and what it costs.
    extra_km = models.PositiveIntegerField(null=True, blank=True)
    extra_minutes = models.PositiveIntegerField(null=True, blank=True)
    extras_paise = models.PositiveBigIntegerField(null=True, blank=True)
    payment_method = models.CharField(
        max_length=16, choices=PaymentMethod.choices, default=PaymentMethod.CASH_OR_UPI
    )
    payment_status = models.CharField(
        max_length=12, choices=PaymentStatus.choices, default=PaymentStatus.DUE
    )
    otp_attempts = models.PositiveSmallIntegerField(default=0)
    dispatch_round = models.PositiveSmallIntegerField(default=0)

    #: `created_at` is when the ride started searching; one timestamp per later state.
    created_at = models.DateTimeField(auto_now_add=True)
    captain_assigned_at = models.DateTimeField(null=True, blank=True)
    captain_arrived_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    #: Outstation round trips only: reached the destination, waiting there, and heading back.
    #: The ride stays `IN_TRIP` throughout; `round_trip_stage` reads them.
    destination_reached_at = models.DateTimeField(null=True, blank=True)
    return_wait_at = models.DateTimeField(null=True, blank=True)
    return_started_at = models.DateTimeField(null=True, blank=True)
    payment_collected_at = models.DateTimeField(null=True, blank=True)
    no_captain_found_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.CharField(max_length=12, choices=ActorKind.choices, blank=True)
    cancel_reason = models.CharField(max_length=64, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("rider",),
                condition=Q(state__in=OPEN_RIDE_STATES),
                name="rides_one_open_ride_per_rider",
            ),
            models.UniqueConstraint(
                fields=("captain",),
                condition=Q(state__in=OPEN_RIDE_STATES, captain__isnull=False),
                name="rides_one_open_ride_per_captain",
            ),
            models.CheckConstraint(
                condition=~Q(state__in=_CAPTAIN_STATES) | Q(captain__isnull=False),
                name="rides_assigned_ride_has_a_captain",
            ),
            models.CheckConstraint(
                condition=Q(final_fare_paise__isnull=True)
                | Q(final_fare_paise__gte=F("fare_paise") + F("waiting_paise")),
                name="rides_final_fare_covers_fare_plus_waiting",
            ),
            models.CheckConstraint(
                condition=~Q(state__in=_FINAL_FARE_STATES) | Q(final_fare_paise__isnull=False),
                name="rides_finished_ride_has_a_final_fare",
            ),
            # Only a parcel can be returned.
            models.CheckConstraint(
                condition=Q(kind=RideKind.PARCEL)
                | ~Q(state__in=(RideState.RETURNING, RideState.RETURNED)),
                name="rides_only_a_parcel_returns",
            ),
            models.CheckConstraint(
                condition=~Q(state=RideState.CANCELLED)
                | (~Q(cancelled_by="") & ~Q(cancel_reason="") & Q(cancelled_at__isnull=False)),
                name="rides_cancelled_ride_says_who_and_why",
            ),
            models.CheckConstraint(
                condition=Q(otp_attempts__lte=5), name="rides_otp_attempts_at_most_five"
            ),
            models.CheckConstraint(
                condition=_DROP_MATCHES_KIND, name="rides_ride_drop_matches_kind"
            ),
            models.CheckConstraint(
                condition=_RENTAL_HOURS_MATCH_KIND, name="rides_ride_rental_hours_match_kind"
            ),
            models.CheckConstraint(
                condition=_ROUND_TRIP_HAS_RETURN, name="rides_ride_round_trip_has_return"
            ),
            # A booked ride knows when to pick up (D7).
            models.CheckConstraint(
                condition=~Q(state=RideState.BOOKED) | Q(pickup_at__isnull=False),
                name="rides_booked_ride_has_a_pickup_time",
            ),
            # The stages of a round trip happen in order, and only a round trip has them.
            models.CheckConstraint(
                condition=Q(
                    destination_reached_at__isnull=True,
                    return_wait_at__isnull=True,
                    return_started_at__isnull=True,
                )
                | (
                    Q(round_trip=True, destination_reached_at__isnull=False)
                    & (
                        Q(return_wait_at__isnull=True)
                        | Q(return_wait_at__gte=F("destination_reached_at"))
                    )
                    & (
                        Q(return_started_at__isnull=True)
                        | Q(return_started_at__gte=F("destination_reached_at"))
                    )
                ),
                name="rides_round_trip_stages_in_order",
            ),
            # Rental extras exist on rentals only (D11).
            models.CheckConstraint(
                condition=Q(kind=RideKind.RENTAL)
                | Q(extra_km__isnull=True, extra_minutes__isnull=True, extras_paise__isnull=True),
                name="rides_only_a_rental_has_extras",
            ),
        ]
        indexes = [
            models.Index(fields=("state", "-created_at"), name="rides_ride_state_recent"),
            models.Index(fields=("rider", "-created_at"), name="rides_ride_rider_recent"),
            # Finds the trips of a finished day when its fees are worked out.
            models.Index(fields=("completed_at",), name="rides_ride_completed_at"),
        ]

    def __str__(self) -> str:
        return f"{self.id}:{self.state}"

    @property
    def round_trip_stage(self) -> str | None:
        """Where a round trip in progress has got to. None for any other ride."""
        if not self.round_trip or self.state != RideState.IN_TRIP:
            return None
        if self.return_started_at is not None:
            return RoundTripStage.RETURNING
        if self.return_wait_at is not None:
            return RoundTripStage.WAITING
        if self.destination_reached_at is not None:
            return RoundTripStage.REACHED
        return RoundTripStage.OUTBOUND


class ParcelDetails(models.Model):
    """What a Pick up & Drop parcel adds to its ride: both ends, who pays, the PIN and the return.

    The names and phones here are shown to the captain only while the parcel is open (D20). The
    delivery PIN is never stored: it is derived from the ride id, like the pickup code.
    """

    class Mode(models.TextChoices):
        SEND = "SEND", "I'm sending"
        RECEIVE = "RECEIVE", "I'm receiving"

    class Payer(models.TextChoices):
        SENDER = "SENDER", "Sender"
        RECEIVER = "RECEIVER", "Receiver"

    class MeetAt(models.TextChoices):
        CURB = "CURB", "Meet at curb"
        DOOR = "DOOR", "Meet at door"

    ride = models.OneToOneField(
        Ride, primary_key=True, on_delete=models.PROTECT, related_name="parcel"
    )
    mode = models.CharField(max_length=8, choices=Mode.choices)
    payer = models.CharField(max_length=8, choices=Payer.choices)
    pin_required = models.BooleanField()

    pickup_name = models.CharField(max_length=80)
    #: A 10-digit Indian mobile number, without +91.
    pickup_phone = models.CharField(max_length=10)
    pickup_building = models.CharField(max_length=120, blank=True)
    pickup_unit = models.CharField(max_length=60, blank=True)
    pickup_meet_at = models.CharField(max_length=8, choices=MeetAt.choices)
    pickup_instructions = models.CharField(max_length=120, blank=True)

    drop_name = models.CharField(max_length=80)
    drop_phone = models.CharField(max_length=10)
    drop_building = models.CharField(max_length=120, blank=True)
    drop_unit = models.CharField(max_length=60, blank=True)
    drop_meet_at = models.CharField(max_length=8, choices=MeetAt.choices)
    drop_instructions = models.CharField(max_length=120, blank=True)

    #: One timestamp per step; `Ride` keeps the shared ones.
    arrived_at_drop_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    receiver_unavailable_at = models.DateTimeField(null=True, blank=True)
    returned_at = models.DateTimeField(null=True, blank=True)

    #: Null until a return starts; then the return leg's price and whether it has been paid.
    return_fare_paise = models.PositiveBigIntegerField(null=True, blank=True)
    return_payment_status = models.CharField(
        max_length=12, choices=Ride.PaymentStatus.choices, null=True, blank=True
    )
    pin_attempts = models.PositiveSmallIntegerField(default=0)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=~Q(pickup_name="")
                & ~Q(pickup_phone="")
                & ~Q(drop_name="")
                & ~Q(drop_phone=""),
                name="rides_parcel_both_ends_named",
            ),
            models.CheckConstraint(
                condition=Q(return_fare_paise__isnull=True, return_payment_status__isnull=True)
                | Q(return_fare_paise__isnull=False, return_payment_status__isnull=False),
                name="rides_parcel_return_fare_and_status_together",
            ),
            models.CheckConstraint(
                condition=Q(pin_attempts__lte=5), name="rides_parcel_pin_attempts_at_most_five"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.ride_id}:{self.mode}"


class RideTransition(models.Model):
    """Append-only history: every state change, with who made it and why."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ride = models.ForeignKey(Ride, on_delete=models.PROTECT, related_name="transitions")
    #: Blank for the ride's first row, when it is created.
    from_state = models.CharField(max_length=20, choices=RideState.choices, blank=True)
    to_state = models.CharField(max_length=20, choices=RideState.choices)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="ride_transitions",
    )
    actor_kind = models.CharField(max_length=12, choices=ActorKind.choices)
    reason = models.CharField(max_length=255, blank=True)
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("ride", "at")
        constraints = [
            # Only the system acts without a user.
            models.CheckConstraint(
                condition=Q(actor_kind=ActorKind.SYSTEM) | Q(actor__isnull=False),
                name="rides_transition_actor_is_named",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.ride_id}:{self.from_state or '-'}->{self.to_state}"

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self._state.adding:
            raise ValueError("Ride transitions are append-only.")
        super().save(*args, **kwargs)

    def delete(self, *args: Any, **kwargs: Any) -> tuple[int, dict[str, int]]:
        del args, kwargs
        raise ValueError("Ride transitions are append-only.")


class RideOffer(models.Model):
    """A ride offered to one captain in one dispatch round, with a server deadline."""

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        ACCEPTED = "ACCEPTED", "Accepted"
        DECLINED = "DECLINED", "Declined"
        EXPIRED = "EXPIRED", "Expired"
        WITHDRAWN = "WITHDRAWN", "Withdrawn"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ride = models.ForeignKey(Ride, on_delete=models.PROTECT, related_name="offers")
    captain = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="ride_offers"
    )
    round = models.PositiveSmallIntegerField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    pickup_distance_m = models.PositiveIntegerField()
    offered_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("ride", "round", "offered_at")
        constraints = [
            models.UniqueConstraint(fields=("ride", "captain"), name="rides_one_offer_per_captain"),
            models.UniqueConstraint(
                fields=("ride",),
                condition=Q(status="ACCEPTED"),
                name="rides_one_accepted_offer_per_ride",
            ),
            models.CheckConstraint(condition=Q(round__gte=1), name="rides_offer_round_from_one"),
            models.CheckConstraint(
                condition=Q(expires_at__gt=F("offered_at")), name="rides_offer_expires_after_offer"
            ),
        ]
        indexes = [
            models.Index(fields=("captain", "status"), name="rides_offer_captain_status"),
        ]

    def __str__(self) -> str:
        return f"{self.ride_id}:{self.captain_id}:{self.status}"


class RideTrackPoint(models.Model):
    """The captain's position during a ride, from assignment to the end of the trip.

    A beat task deletes points older than 90 days.
    """

    id = models.BigAutoField(primary_key=True)
    ride = models.ForeignKey(Ride, on_delete=models.CASCADE, related_name="track_points")
    latitude = models.DecimalField(max_digits=9, decimal_places=6)
    longitude = models.DecimalField(max_digits=9, decimal_places=6)
    accuracy_m = models.PositiveIntegerField()
    captured_at = models.DateTimeField()

    class Meta:
        ordering = ("ride", "captured_at")
        constraints = [
            models.CheckConstraint(
                condition=Q(latitude__gte=-90, latitude__lte=90)
                & Q(longitude__gte=-180, longitude__lte=180),
                name="rides_track_point_in_range",
            ),
            models.CheckConstraint(
                condition=Q(accuracy_m__gt=0), name="rides_track_point_accuracy_positive"
            ),
        ]
        indexes = [models.Index(fields=("ride", "captured_at"), name="rides_track_ride_time")]

    def __str__(self) -> str:
        return f"{self.ride_id}@{self.captured_at:%H:%M:%S}"


class RideRating(models.Model):
    """Stars one side gave the other after a ride."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ride = models.ForeignKey(Ride, on_delete=models.PROTECT, related_name="ratings")
    rater_kind = models.CharField(
        max_length=12,
        choices=[(ActorKind.RIDER, "Rider"), (ActorKind.CAPTAIN, "Captain")],
    )
    stars = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("ride", "rater_kind"), name="rides_one_rating_per_side"
            ),
            models.CheckConstraint(
                condition=Q(stars__gte=1, stars__lte=5), name="rides_rating_one_to_five_stars"
            ),
            models.CheckConstraint(
                condition=Q(rater_kind__in=(ActorKind.RIDER, ActorKind.CAPTAIN)),
                name="rides_rating_by_rider_or_captain",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.ride_id}:{self.rater_kind}:{self.stars}"


class RideSosEvent(models.Model):
    """An SOS raised during a ride, until Operations resolves it."""

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        RESOLVED = "RESOLVED", "Resolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ride = models.ForeignKey(Ride, on_delete=models.PROTECT, related_name="sos_events")
    raised_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="ride_sos_raised"
    )
    #: Where the phone was, if it knew. An SOS is never refused for lack of a location.
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="ride_sos_resolved",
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
                name="rides_sos_resolution_is_consistent",
            ),
            models.CheckConstraint(
                condition=Q(latitude__isnull=True, longitude__isnull=True)
                | Q(latitude__gte=-90, latitude__lte=90, longitude__gte=-180, longitude__lte=180),
                name="rides_sos_location_in_range",
            ),
        ]
        indexes = [models.Index(fields=("status", "-created_at"), name="rides_sos_status_recent")]

    def __str__(self) -> str:
        return f"{self.ride_id}:{self.status}"

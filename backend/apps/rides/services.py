"""Rides commands: every state change is authorised and audited here, never in a view."""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.db import IntegrityError, models, transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.payments import initiate_standalone_payment_attempt
from apps.identity.account_status import account_is_closing
from apps.locations.geocoding import GeocodedAddress, GeocodingError, reverse_geocode
from apps.locations.models import ServiceArea, ServiceAreaPostalCode
from apps.locations.pauses import paused_area_slugs
from apps.locations.services import check_serviceability
from apps.partners.models import PartnerApplication, PartnerProfile
from apps.rides import location, selectors
from apps.rides.exceptions import (
    AreaNotServedError,
    BookAheadNotAllowedError,
    CaptainNotApprovedError,
    FeeDueError,
    InvalidPickupTimeError,
    InvalidReturnTimeError,
    LocationStaleError,
    LocationUnavailableError,
    NoFeeDueError,
    NotOnDutyError,
    OutstationTooShortError,
    PassAlreadyActiveError,
    PassPurchasePendingError,
    PlanNotForVehicleError,
    RateCardExistsError,
    RateCardInactiveError,
    RegistrationAlreadyUsedError,
    RentalPackageUnavailableError,
    RoutingUnavailableApiError,
    VehicleLockedError,
    VehicleNotAllowedForKindError,
    VehicleNotEligibleError,
)
from apps.rides.fares import (
    outstation_days,
    outstation_fare_paise,
    rental_fare_paise,
    rental_included_km,
    trip_fare_paise,
)
from apps.rides.models import (
    CARD_FIELDS_BY_KIND,
    KIND_VEHICLE_TYPES,
    OPEN_RIDE_STATES,
    PARCEL_LIMIT_FIELDS,
    RATE_FIELDS,
    TAXI_RATE_FIELDS,
    TRACKED_RIDE_STATES,
    CaptainDailyFee,
    CaptainDutySession,
    CaptainFeeSlab,
    CaptainPass,
    CaptainPassPlan,
    CaptainVehicle,
    FareQuote,
    RateCardCopy,
    Ride,
    RideKind,
    RideRateCard,
    RideState,
    RideTrackPoint,
    VehicleType,
    normalise_registration_number,
)
from apps.rides.routing import RoutingUnavailableError, get_route

__all__ = [
    "NOTHING_AVAILABLE",
    "VEHICLE_EDITABLE_STATUSES",
    "Availability",
    "LocationPing",
    "TripPoint",
    "availability",
    "buy_pass",
    "complete_fee_payment",
    "complete_pass_payment",
    "create_quotes",
    "create_rate_card",
    "expire_passes",
    "pay_fees",
    "record_location",
    "save_captain_vehicle",
    "set_parcel_preference",
    "settle_daily_fees",
    "start_duty",
    "stop_duty",
    "sweep_stale_captains",
    "update_rate_card",
]

logger = logging.getLogger(__name__)

#: A captain can change the vehicle only while the application is still theirs to edit. Once it is
#: submitted the reviewer is looking at documents for that vehicle, and an approved captain who
#: could swap it would bypass the review. Operations changes it after that.
VEHICLE_EDITABLE_STATUSES = (
    PartnerApplication.Status.DRAFT,
    PartnerApplication.Status.CHANGES_REQUIRED,
)


def _plate_taken_by_another(*, partner: PartnerProfile, registration_number: str) -> bool:
    return (
        CaptainVehicle.objects.filter(registration_number=registration_number)
        .exclude(partner=partner)
        .exists()
    )


def save_captain_vehicle(
    *,
    partner: PartnerProfile,
    vehicle_type: str,
    registration_number: str,
    make_model: str,
    colour: str,
) -> CaptainVehicle:
    """Create or replace the partner's vehicle. Repeating the same call changes nothing."""
    application = PartnerApplication.objects.filter(
        partner=partner, track=PartnerApplication.Track.RIDE_CAPTAIN
    ).first()
    if application is None or application.status not in VEHICLE_EDITABLE_STATUSES:
        raise CaptainNotApprovedError

    plate = normalise_registration_number(registration_number)
    # A friendly early answer. The unique constraint below is what actually decides a race.
    if _plate_taken_by_another(partner=partner, registration_number=plate):
        raise RegistrationAlreadyUsedError

    try:
        with transaction.atomic():
            vehicle, created = CaptainVehicle.objects.update_or_create(
                partner=partner,
                defaults={
                    "vehicle_type": vehicle_type,
                    "registration_number": plate,
                    "make_model": make_model,
                    "colour": colour,
                },
            )
    except IntegrityError as exc:
        # Only a plate lost in a race is a duplicate. Anything else is a real fault, so it surfaces.
        if _plate_taken_by_another(partner=partner, registration_number=plate):
            raise RegistrationAlreadyUsedError from exc
        raise

    logger.info(
        "ride_captain_vehicle_saved",
        # Not "created": that name is reserved on LogRecord and logging raises KeyError for it.
        extra={
            "partner_id": str(partner.id),
            "vehicle_type": vehicle_type,
            "vehicle_created": created,
        },
    )
    return vehicle


# --- Fare quotes ------------------------------------------------------------------------------


#: Operations may correct a captain's vehicle type until the application is approved (D4).
OPERATIONS_VEHICLE_EDITABLE_STATUSES = (
    PartnerApplication.Status.DRAFT,
    PartnerApplication.Status.SUBMITTED,
    PartnerApplication.Status.UNDER_REVIEW,
    PartnerApplication.Status.CHANGES_REQUIRED,
)


@transaction.atomic
def operations_set_vehicle_type(
    *, operator: Any, partner_id: Any, vehicle_type: str
) -> CaptainVehicle:
    """Operations changes a captain's vehicle type during the review, never after approval."""
    vehicle = CaptainVehicle.objects.select_for_update().filter(partner_id=partner_id).first()
    if vehicle is None:
        raise NotFound("We couldn't find this captain's vehicle.")
    application = PartnerApplication.objects.filter(
        partner_id=partner_id, track=PartnerApplication.Track.RIDE_CAPTAIN
    ).first()
    if application is None or application.status not in OPERATIONS_VEHICLE_EDITABLE_STATUSES:
        raise VehicleLockedError
    old = vehicle.vehicle_type
    if old != vehicle_type:
        vehicle.vehicle_type = vehicle_type
        vehicle.save(update_fields=("vehicle_type", "updated_at"))
    logger.info(
        "ride_captain_vehicle_type_set",
        extra={
            "partner_id": str(partner_id),
            "operator_id": str(getattr(operator, "pk", "")),
            "old_vehicle_type": old,
            "new_vehicle_type": vehicle_type,
        },
    )
    return vehicle


def set_parcel_preference(*, partner: PartnerProfile, takes_parcels: bool) -> CaptainVehicle:
    """The "Take parcel orders" switch (D17). Bike and Auto captains only.

    Repeating the same value changes nothing. A captain with no vehicle yet is refused the same
    way as a cab: there is nothing to take parcels with.
    """
    vehicle = CaptainVehicle.objects.filter(partner=partner).first()
    if vehicle is None or vehicle.vehicle_type == VehicleType.CAB:
        raise VehicleNotEligibleError
    if vehicle.takes_parcels != takes_parcels:
        vehicle.takes_parcels = takes_parcels
        vehicle.save(update_fields=("takes_parcels", "updated_at"))
        logger.info(
            "captain_parcel_preference_set",
            extra={"partner_id": str(partner.pk), "takes_parcels": takes_parcels},
        )
    return vehicle


#: The order the rider sees: cheapest kind of vehicle first (Taxi brief starting prices).
_VEHICLE_ORDER = {
    vehicle: position
    for position, vehicle in enumerate(
        (
            VehicleType.BIKE,
            VehicleType.AUTO,
            VehicleType.CAB,
            VehicleType.EV_CAB,
            VehicleType.PREMIUM,
            VehicleType.SUV,
            VehicleType.INNOVA,
            VehicleType.TEMPO,
        )
    )
}


@dataclass(frozen=True, slots=True)
class TripPoint:
    latitude: Decimal
    longitude: Decimal
    label: str

    @property
    def point(self) -> tuple[Decimal, Decimal]:
        return (self.latitude, self.longitude)


def _pickup_address(pickup: TripPoint) -> GeocodedAddress:
    try:
        address = reverse_geocode(latitude=pickup.latitude, longitude=pickup.longitude)
    except GeocodingError as exc:
        # We cannot tell where the rider is, so we cannot price the trip honestly.
        raise RoutingUnavailableApiError from exc
    if not address.postal_code:
        raise AreaNotServedError
    return address


def _pickup_area(address: GeocodedAddress, *, kind: str) -> ServiceArea:
    """The service area the pickup is in, found from its postal code.

    Only the pickup has to be served: the drop can be anywhere a road goes. An outstation trip
    may start anywhere in a city we serve, not only in the served postal codes.
    """
    decision = check_serviceability(postal_code=address.postal_code)
    if decision.is_serviceable and decision.service_area is not None:
        return decision.service_area
    # A paused area stays paused: only a postal code nobody serves is looked up by its city.
    if kind == RideKind.OUTSTATION and decision.reason_code == "OUTSIDE_SERVICE_AREA":
        area = _outstation_city_area(address)
        if area is not None:
            return area
    raise AreaNotServedError


def _outstation_city_area(address: GeocodedAddress) -> ServiceArea | None:
    """An open area with outstation prices in the pickup's city, the first by name.

    The first two digits of a postal code are its postal circle: they tell apart two cities that
    share a name.
    """
    city = address.city.strip()
    paused_slugs, everything_paused = paused_area_slugs()
    if not city or everything_paused:
        return None
    return (
        ServiceArea.objects.filter(
            models.Exists(
                ServiceAreaPostalCode.objects.filter(
                    service_area=models.OuterRef("pk"),
                    postal_code__is_active=True,
                    postal_code__city__iexact=city,
                    postal_code__code__startswith=address.postal_code[:2],
                )
            ),
            models.Exists(
                RideRateCard.objects.filter(
                    service_area=models.OuterRef("pk"), kind=RideKind.OUTSTATION, is_active=True
                )
            ),
            is_active=True,
        )
        .exclude(slug__in=paused_slugs)
        .order_by("name", "id")
        .first()
    )


@dataclass(frozen=True, slots=True)
class Availability:
    #: Ride vehicle types bookable here, cheapest first.
    vehicle_types: list[str]
    #: The active parcel cards here (they carry the limits), cheapest vehicle first.
    parcel_cards: list[RideRateCard]
    #: The active rental cards here (they carry the package prices), cheapest vehicle first.
    rental_cards: list[RideRateCard]
    #: Outstation vehicle types bookable here, cheapest first.
    outstation_types: list[str]


#: What someone Rides is not open to sees (`apps.rides.access`): nothing, anywhere.
NOTHING_AVAILABLE = Availability(
    vehicle_types=[], parcel_cards=[], rental_cards=[], outstation_types=[]
)


def availability(*, latitude: Decimal, longitude: Decimal) -> Availability:
    """What can be booked from here: rides, Pick up & Drop, rentals and outstation trips.

    Drives the Rides and Pick up & Drop entries on the customer Home screen (D21) and the Ride
    screen's tabs (Taxi D19), so "not served here" is an empty answer, not an error. A geocoder
    failure still raises: the app hides the entries then.
    """
    try:
        address = _pickup_address(TripPoint(latitude, longitude, ""))
    except AreaNotServedError:
        return NOTHING_AVAILABLE
    try:
        cards = _active_cards(_pickup_area(address, kind=RideKind.RIDE))
    except AreaNotServedError:
        cards = []
    try:
        outstation = _active_cards(
            _pickup_area(address, kind=RideKind.OUTSTATION), kind=RideKind.OUTSTATION
        )
    except AreaNotServedError:
        outstation = []
    return Availability(
        vehicle_types=[c.vehicle_type for c in cards if c.kind == RideKind.RIDE],
        parcel_cards=[c for c in cards if c.kind == RideKind.PARCEL],
        rental_cards=[c for c in cards if c.kind == RideKind.RENTAL],
        outstation_types=[c.vehicle_type for c in outstation],
    )


def _active_cards(area: ServiceArea, *, kind: str | None = None) -> list[RideRateCard]:
    """The area's active rate cards, cheapest vehicle first (`_VEHICLE_ORDER`)."""
    cards = RideRateCard.objects.filter(service_area=area, is_active=True)
    if kind is not None:
        cards = cards.filter(kind=kind)
    return sorted(cards, key=lambda card: _VEHICLE_ORDER[VehicleType(card.vehicle_type)])


def _check_return_time(return_at: datetime, *, leave: datetime) -> None:
    """D14: a round trip comes back after it leaves, at most `RIDES_OUTSTATION_MAX_TRIP_DAYS`
    after it."""
    latest = leave + timedelta(days=int(settings.RIDES_OUTSTATION_MAX_TRIP_DAYS))
    if not leave < return_at <= latest:
        raise InvalidReturnTimeError


def _check_pickup_time(pickup_at: datetime, *, now: datetime) -> None:
    """D6: from the booking lead time to the furthest day ahead, on a 15-minute step."""
    earliest = now + timedelta(minutes=int(settings.RIDES_BOOKED_LEAD_MINUTES))
    latest = now + timedelta(days=int(settings.RIDES_BOOK_AHEAD_MAX_DAYS))
    step_s = int(settings.RIDES_BOOK_AHEAD_STEP_MINUTES) * 60
    # Whole steps since the epoch: India's +05:30 offset is itself a multiple of 15 minutes.
    on_a_step = pickup_at.microsecond == 0 and int(pickup_at.timestamp()) % step_s == 0
    if not (earliest <= pickup_at <= latest and on_a_step):
        raise InvalidPickupTimeError


def create_quotes(
    *,
    rider: Any,
    pickup: TripPoint,
    drop: TripPoint | None,
    kind: str = RideKind.RIDE,
    rental_hours: int | None = None,
    round_trip: bool = False,
    return_at: datetime | None = None,
    pickup_at: datetime | None = None,
    stops: Sequence[TripPoint] = (),
) -> list[FareQuote]:
    """One quote per bookable vehicle type, priced on the server.

    A vehicle type is bookable only while its area has an active rate card of this kind. A ride,
    parcel or outstation trip is priced from the road route; if any route cannot be had, no quote
    is made, since a partial list would hide a vehicle the rider could have booked. A rental has no
    drop and no route: it is priced as a package (D10).
    """
    area = _pickup_area(_pickup_address(pickup), kind=kind)
    cards = _active_cards(area, kind=kind)
    if not cards:
        raise AreaNotServedError

    now = timezone.now()
    if pickup_at is not None:
        if kind == RideKind.PARCEL:
            raise BookAheadNotAllowedError
        _check_pickup_time(pickup_at, now=now)
    trip: dict[str, Any] = {
        "rider": rider,
        "service_area": area,
        "kind": kind,
        "pickup_latitude": pickup.latitude,
        "pickup_longitude": pickup.longitude,
        "pickup_label": pickup.label,
        "rental_hours": rental_hours,
        "round_trip": round_trip,
        "return_at": return_at,
        "pickup_at": pickup_at,
        "expires_at": now + timedelta(seconds=settings.RIDES_QUOTE_TTL_SECONDS),
    }
    if kind == RideKind.RENTAL:
        if rental_hours is None:
            raise ValueError("A rental quote needs rental_hours")
        quotes = _rental_quotes(cards, hours=rental_hours, trip=trip)
    else:
        if drop is None:
            raise ValueError(f"A {kind} quote needs a drop")
        days = 1
        if round_trip:
            if return_at is None:
                raise ValueError("A round trip needs return_at")
            leave = pickup_at or now
            _check_return_time(return_at, leave=leave)
            days = outstation_days(leave, return_at)
        quotes = [
            _routed_quote(card, pickup=pickup, drop=drop, days=days, trip=trip, stops=stops)
            for card in cards
        ]

    created = FareQuote.objects.bulk_create(quotes)
    # No coordinates or labels in the log: they are the rider's exact whereabouts.
    logger.info(
        "ride_quotes_created",
        extra={
            "rider_id": str(rider.pk),
            "service_area_id": str(area.id),
            "kind": kind,
            "quote_count": len(created),
        },
    )
    return created


def _rental_quotes(
    cards: list[RideRateCard], *, hours: int, trip: dict[str, Any]
) -> list[FareQuote]:
    """A quote per card that offers the package: its price, and the km and hours it includes."""
    quotes: list[FareQuote] = []
    for card in cards:
        price = rental_fare_paise(card, hours)
        if price is None:
            continue
        quotes.append(
            FareQuote(
                **trip,
                vehicle_type=card.vehicle_type,
                rate_card=card,
                rate_card_version=card.version,
                drop_latitude=None,
                drop_longitude=None,
                drop_label="",
                distance_m=rental_included_km(hours) * 1000,
                duration_s=hours * 3600,
                route_polyline="",
                fare_paise=price,
            )
        )
    if not quotes:
        raise RentalPackageUnavailableError
    return quotes


def _routed_quote(
    card: RideRateCard,
    *,
    pickup: TripPoint,
    drop: TripPoint,
    days: int,
    trip: dict[str, Any],
    stops: Sequence[TripPoint] = (),
) -> FareQuote:
    """A ride, parcel or outstation quote from the road route.

    The route is cached per pickup, drop and travel mode, so the car types share one call.
    """
    try:
        route = get_route(
            pickup=pickup.point,
            drop=drop.point,
            vehicle_type=card.vehicle_type,
            via=[stop.point for stop in stops],
            tolls=card.kind == RideKind.OUTSTATION,
        )
    except RoutingUnavailableError as exc:
        raise RoutingUnavailableApiError from exc
    if card.kind == RideKind.OUTSTATION:
        if route.distance_m < int(settings.RIDES_OUTSTATION_MIN_KM) * 1000:
            raise OutstationTooShortError
        fare = outstation_fare_paise(
            card, road_metres=route.distance_m, round_trip=trip["round_trip"], days=days
        )
    else:
        fare = trip_fare_paise(card, distance_m=route.distance_m, duration_s=route.duration_s)
    return FareQuote(
        **trip,
        vehicle_type=card.vehicle_type,
        rate_card=card,
        rate_card_version=card.version,
        drop_latitude=drop.latitude,
        drop_longitude=drop.longitude,
        drop_label=drop.label,
        stops=[
            {
                "latitude": str(stop.latitude),
                "longitude": str(stop.longitude),
                "address": stop.label,
            }
            for stop in stops
        ],
        toll_paise=route.toll_paise,
        distance_m=route.distance_m,
        duration_s=route.duration_s,
        route_polyline=route.encoded_polyline,
        fare_paise=fare,
    )


# --- Daily Pass (brief §5.8; the Stay subscription pattern) -----------------------------------

#: A pending pass whose payment can still succeed. A retry returns it instead of charging again.
_LIVE_PAYMENT_STATUSES = (
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.AUTHORIZED,
)


def _purchase_window() -> timedelta:
    """A pending purchase older than this stops blocking a new one (brief §5.8, Revision 2)."""
    return timedelta(minutes=int(settings.RIDES_PASS_PURCHASE_WINDOW_MINUTES))


def _lock_partner(partner: PartnerProfile) -> None:
    """Serialise a captain's pass and duty commands, so two taps cannot both pass a check."""
    PartnerProfile.objects.select_for_update().filter(pk=partner.pk).first()


def _expire_lapsed_passes(*, partner_id: Any, now: Any) -> None:
    CaptainPass.objects.filter(
        partner_id=partner_id, status=CaptainPass.Status.ACTIVE, ends_at__lte=now
    ).update(status=CaptainPass.Status.EXPIRED, updated_at=now)


def _activate(captain_pass: CaptainPass, *, starts_at: Any) -> None:
    captain_pass.status = CaptainPass.Status.ACTIVE
    captain_pass.starts_at = starts_at
    captain_pass.ends_at = starts_at + timedelta(hours=captain_pass.plan.duration_hours)
    captain_pass.save(update_fields=("status", "starts_at", "ends_at", "updated_at"))


@transaction.atomic
def buy_pass(
    *, partner: PartnerProfile, plan: CaptainPassPlan, idempotency_key: str
) -> CaptainPass:
    """Start buying a pass. A ₹0 plan is active at once; a paid plan waits for its payment.

    Refused while the captain has an active pass. Only one purchase is in flight at a time:
    buying the same plan again returns the pending purchase, and any other plan is refused until
    that payment settles or is 30 minutes old.
    """
    _lock_partner(partner)
    # A pass is only worth buying to drive: never take money from a partner who cannot.
    if (
        account_is_closing(partner.user_id)
        or not PartnerApplication.objects.filter(
            partner=partner,
            track=PartnerApplication.Track.RIDE_CAPTAIN,
            status=PartnerApplication.Status.APPROVED,
        ).exists()
    ):
        raise CaptainNotApprovedError(
            "You can buy a pass once your captain application is approved."
        )
    # Checked at purchase only: an approved captain's vehicle never changes (it is editable in
    # VEHICLE_EDITABLE_STATUSES alone, and an approved application never goes back to them).
    if plan.vehicle_type is not None and plan.vehicle_type != selectors.captain_vehicle_type(
        partner
    ):
        raise PlanNotForVehicleError
    now = timezone.now()
    _expire_lapsed_passes(partner_id=partner.id, now=now)
    # A queued pass is a paid pass waiting its turn. One in line is the most we can hold, so a
    # second paid one would be captured with nowhere to go.
    if (
        selectors.active_pass(partner, now=now) is not None
        or selectors.queued_pass(partner) is not None
    ):
        raise PassAlreadyActiveError

    in_flight = CaptainPass.objects.filter(
        partner=partner,
        status=CaptainPass.Status.PENDING_ACTIVATION,
        payment_attempt__status__in=_LIVE_PAYMENT_STATUSES,
        created_at__gt=now - _purchase_window(),
    )
    same_plan = in_flight.filter(plan=plan).first()
    if same_plan is not None:
        return same_plan
    if in_flight.exists():
        raise PassPurchasePendingError

    if plan.price_paise == 0:
        captain_pass = CaptainPass.objects.create(
            partner=partner, plan=plan, max_trips=plan.max_trips
        )
        _activate(captain_pass, starts_at=now)
        logger.info(
            "ride_pass_activated",
            extra={"partner_id": str(partner.id), "plan": plan.code, "paid": False},
        )
        return captain_pass

    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.RIDE_CAPTAIN_PASS,
        amount_paise=plan.price_paise,
        idempotency_key=f"ride-pass:{partner.id}:{idempotency_key}",
    )
    return CaptainPass.objects.create(
        partner=partner, plan=plan, max_trips=plan.max_trips, payment_attempt=attempt
    )


@transaction.atomic
def complete_pass_payment(*, payment_attempt_id: Any) -> bool:
    """Commerce calls this when a pass payment is captured. Running it twice changes nothing.

    False when the payment bought no pass, and Commerce sends the money back.

    A paid pass never shortens one that is running: if the captain already has an active pass
    (a free one taken while this payment was slow), the new one is QUEUED and starts the moment
    the active one ends.
    """
    captain_pass = (
        CaptainPass.objects.select_for_update()
        .select_related("plan")
        .filter(payment_attempt_id=payment_attempt_id)
        .first()
    )
    if captain_pass is None or captain_pass.status != CaptainPass.Status.PENDING_ACTIVATION:
        return False
    PartnerProfile.objects.select_for_update().filter(pk=captain_pass.partner_id).first()
    now = timezone.now()
    _expire_lapsed_passes(partner_id=captain_pass.partner_id, now=now)
    log = {"partner_id": str(captain_pass.partner_id), "plan": captain_pass.plan.code}

    holding = CaptainPass.objects.filter(
        partner_id=captain_pass.partner_id,
        status__in=(CaptainPass.Status.ACTIVE, CaptainPass.Status.QUEUED),
    ).values_list("status", flat=True)
    if CaptainPass.Status.QUEUED in holding:
        # Two late payments for one captain: only one pass can wait in line, so this one is
        # refunded and Operations is told.
        logger.error("ride_pass_payment_returned", extra=log)
        return False
    if CaptainPass.Status.ACTIVE in holding:
        captain_pass.status = CaptainPass.Status.QUEUED
        captain_pass.save(update_fields=("status", "updated_at"))
        logger.info("ride_pass_queued", extra=log)
        return True
    _activate(captain_pass, starts_at=now)
    logger.info("ride_pass_activated", extra={**log, "paid": True})
    return True


@transaction.atomic
def expire_passes() -> int:
    """Run every minute. Ends lapsed passes and starts queued ones.

    A queued pass starts exactly when the one before it ended, so no paid time is lost even if
    this task runs late. Passes are no longer sold: this only runs out the ones captains hold.
    """
    now = timezone.now()
    lapsed = CaptainPass.objects.select_for_update().filter(
        status=CaptainPass.Status.ACTIVE, ends_at__lte=now
    )
    ended_at = dict(lapsed.values_list("partner_id", "ends_at"))
    expired = lapsed.update(status=CaptainPass.Status.EXPIRED, updated_at=now)

    still_active = CaptainPass.objects.filter(
        partner_id=models.OuterRef("partner_id"), status=CaptainPass.Status.ACTIVE
    )
    waiting = (
        CaptainPass.objects.select_for_update()
        .select_related("plan")
        .filter(status=CaptainPass.Status.QUEUED)
        .exclude(models.Exists(still_active))
    )
    started = 0
    for queued in waiting:
        _activate(queued, starts_at=ended_at.get(queued.partner_id, now))
        started += 1

    if expired or started:
        logger.info(
            "ride_passes_expired", extra={"passes_expired": expired, "queued_started": started}
        )
    return expired


# --- Daily fee --------------------------------------------------------------------------------

#: A trip finished just before midnight may still be committing, so a day settles a little after.
_DAY_SETTLES_AFTER = timedelta(minutes=1)


def _day_bounds(day: date) -> tuple[datetime, datetime]:
    """Local midnight to the next one, in India time."""
    start = timezone.make_aware(datetime.combine(day, time.min))
    return start, start + timedelta(days=1)


def _fee_for(*, vehicle_type: str, earned_paise: int) -> int:
    """The fee of the highest slab these earnings reach; 0 when they reach none."""
    if earned_paise <= 0:
        return 0
    fee = (
        CaptainFeeSlab.objects.filter(vehicle_type=vehicle_type, from_paise__lte=earned_paise)
        .order_by("-from_paise")
        .values_list("fee_paise", flat=True)
        .first()
    )
    return fee or 0


def _settle_day(day: date) -> int:
    """Fix the fee of every captain who finished a trip on `day` and has none yet."""
    start, end = _day_bounds(day)
    settled = CaptainDailyFee.objects.filter(partner_id=models.OuterRef("captain_id"), day=day)
    # Two queries, not one OR across tables, so each can use its index.
    trips = [
        *Ride.objects.filter(
            state=RideState.COMPLETED, completed_at__gte=start, completed_at__lt=end
        )
        .exclude(models.Exists(settled))
        .select_related("captain"),
        *Ride.objects.filter(
            state=RideState.RETURNED,
            parcel__returned_at__gte=start,
            parcel__returned_at__lt=end,
        )
        .exclude(models.Exists(settled))
        .select_related("captain"),
    ]
    # A trip always has its captain's own vehicle type.
    vehicles = {ride.captain: ride.vehicle_type for ride in trips if ride.captain is not None}
    created = 0
    for partner, vehicle_type in vehicles.items():
        # shortcut: parcel money marked received after the day settles is never charged; settle
        # those trips again if captains start marking them late to avoid the fee.
        earned = selectors.ride_earnings_between(partner, since=start, until=end)["earned"]
        had_pass = CaptainPass.objects.filter(
            partner=partner,
            status__in=(CaptainPass.Status.ACTIVE, CaptainPass.Status.EXPIRED),
            starts_at__lt=end,
            ends_at__gt=start,
        ).exists()
        _, is_new = CaptainDailyFee.objects.get_or_create(
            partner=partner,
            day=day,
            defaults={
                "vehicle_type": vehicle_type,
                "earned_paise": earned,
                "fee_paise": 0
                if had_pass
                else _fee_for(vehicle_type=vehicle_type, earned_paise=earned),
            },
        )
        created += is_new
    return created


def settle_daily_fees() -> int:
    """Run every minute. Fixes the fees of finished days, then ends duty for captains who owe.

    Running it twice changes nothing: a day is settled once. A captain on an open ride stays on
    duty until the ride ends; the next run after that takes them off.
    """
    now = timezone.now()
    today = timezone.localdate(now - _DAY_SETTLES_AFTER)
    settled = sum(
        _settle_day(today - timedelta(days=ago))
        for ago in range(1, int(settings.RIDES_FEE_LOOKBACK_DAYS) + 1)
    )
    on_a_ride = Ride.objects.filter(
        captain_id=models.OuterRef("partner_id"), state__in=OPEN_RIDE_STATES
    )
    owes = selectors.due_fees().filter(partner_id=models.OuterRef("partner_id"))
    with transaction.atomic():
        ended = _end_duty(
            CaptainDutySession.objects.filter(models.Exists(owes), ended_at__isnull=True).exclude(
                models.Exists(on_a_ride)
            ),
            reason=CaptainDutySession.EndReason.FEE_DUE,
            now=now,
        )
    if settled or ended:
        logger.info("ride_daily_fees_settled", extra={"days_settled": settled, "duty_ended": ended})
    return settled


@transaction.atomic
def pay_fees(*, partner: PartnerProfile, idempotency_key: str) -> PaymentAttempt:
    """Start one payment for every fee this captain owes.

    Tapping again while that payment can still succeed returns it, as long as it is for exactly
    the days owed now. If another day fell due meanwhile a new payment covers them all, and the
    earlier one is refunded if it is captured after all.
    """
    _lock_partner(partner)
    fees = list(
        selectors.due_fees()
        .filter(partner=partner)
        .select_related("payment_attempt")
        .order_by("day")
    )
    if not fees:
        raise NoFeeDueError
    total_paise = sum(fee.fee_paise for fee in fees)
    last = fees[0].payment_attempt
    if (
        last is not None
        and all(fee.payment_attempt_id == last.id for fee in fees)
        and last.status in _LIVE_PAYMENT_STATUSES
        and last.created_at > timezone.now() - _purchase_window()
    ):
        return last
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.RIDE_DAILY_FEE,
        amount_paise=total_paise,
        idempotency_key=f"ride-fee:{partner.id}:{idempotency_key}",
    )
    CaptainDailyFee.objects.filter(id__in=[fee.id for fee in fees]).update(
        payment_attempt=attempt, updated_at=timezone.now()
    )
    return attempt


@transaction.atomic
def complete_fee_payment(*, payment_attempt_id: Any) -> bool:
    """Commerce calls this when a fee payment is captured. Running it twice changes nothing.

    False when the payment covers no fee (a newer payment replaced it), and Commerce sends the
    money back.
    """
    fees = CaptainDailyFee.objects.filter(payment_attempt_id=payment_attempt_id)
    partner_id = fees.values_list("partner_id", flat=True).first()
    if partner_id is None:
        return False
    # The same lock `pay_fees` takes, so a new payment cannot replace this one meanwhile.
    PartnerProfile.objects.select_for_update().filter(pk=partner_id).first()
    now = timezone.now()
    paid = fees.filter(paid_at__isnull=True).update(paid_at=now, updated_at=now)
    if paid:
        logger.info("ride_daily_fees_paid", extra={"partner_id": str(partner_id), "days": paid})
    return fees.exists()


# --- Duty -------------------------------------------------------------------------------------


def _end_duty(sessions: Any, *, reason: str, now: Any) -> int:
    """Close these open sessions, then take those captains off the live map once committed.

    The map is only a cache: if Redis is down the cleanup is logged and skipped, and the
    captain's position expires there on its own within 30 seconds.
    """
    partner_ids = list(sessions.values_list("partner_id", flat=True))
    if not partner_ids:
        return 0
    closed = CaptainDutySession.objects.filter(
        partner_id__in=partner_ids, ended_at__isnull=True
    ).update(ended_at=now, end_reason=reason)

    def clear_map() -> None:
        for partner_id in partner_ids:
            try:
                location.forget(partner_id)
            except location.LocationStoreError:
                logger.warning("ride_location_forget_failed", extra={"partner_id": str(partner_id)})

    transaction.on_commit(clear_map)
    return int(closed)


_NOT_APPROVED_MESSAGES = {
    "suspended": "Your captain account is suspended. Contact support.",
    "not_approved": "You can go on duty once your captain application is approved.",
    "vehicle_missing": "Add your vehicle details before going on duty.",
}


def require_can_drive(partner: PartnerProfile) -> None:
    """Approved, not suspended, with a vehicle and no daily fee due; else the honest refusal."""
    for reason in selectors.captain_status(partner).blocked_reasons:
        if reason == "fee_due":
            raise FeeDueError
        raise CaptainNotApprovedError(_NOT_APPROVED_MESSAGES[reason])


@transaction.atomic
def start_duty(*, partner: PartnerProfile) -> CaptainDutySession:
    """Go on duty, if every gate passes. Already on duty: the open session is returned."""
    _lock_partner(partner)
    existing = selectors.open_duty_session(partner)
    if existing is not None:
        return existing

    require_can_drive(partner)

    session = CaptainDutySession.objects.create(partner=partner)
    logger.info("ride_duty_started", extra={"partner_id": str(partner.id)})
    return session


@transaction.atomic
def stop_duty(*, partner: PartnerProfile) -> None:
    """Go off duty. Allowed during a ride: the ride goes on, only new requests stop."""
    _lock_partner(partner)
    closed = _end_duty(
        CaptainDutySession.objects.filter(partner=partner, ended_at__isnull=True),
        reason=CaptainDutySession.EndReason.CAPTAIN_OFF,
        now=timezone.now(),
    )
    if closed:
        logger.info("ride_duty_stopped", extra={"partner_id": str(partner.id)})


# --- Live location (brief §5.6) ---------------------------------------------------------------

#: A ping this far in the future means a wrong phone clock (too old: RIDES_PING_MAX_AGE_SECONDS).
PING_MAX_AHEAD = timedelta(seconds=5)

#: Ride states in which each ping also becomes a point on the ride's GPS trail.


@dataclass(frozen=True, slots=True)
class LocationPing:
    latitude: Decimal
    longitude: Decimal
    accuracy_m: int
    heading: float | None
    captured_at: Any


def record_location(*, partner: PartnerProfile, ping: LocationPing) -> None:
    """Take one GPS ping from a captain on duty.

    The captain is listed for matching only while they could take a ride now: approved, with a
    vehicle and an active pass, and not on a ride. Where they stand does not matter: matching is
    by distance from the pickup. During a ride the ping is written to the ride's track instead.
    """
    now = timezone.now()
    if ping.captured_at < now - timedelta(seconds=int(settings.RIDES_PING_MAX_AGE_SECONDS)):
        raise LocationStaleError
    if ping.captured_at > now + PING_MAX_AHEAD:
        raise LocationStaleError("Your phone's clock looks wrong. Set it to automatic time.")
    ride = Ride.objects.filter(captain=partner, state__in=OPEN_RIDE_STATES).first()
    # A ride in progress keeps its captain tracked even off duty: the pickup check and the
    # rider's map need the position. Off duty with no ride, the phone should stop sending.
    if ride is None and selectors.open_duty_session(partner) is None:
        raise NotOnDutyError
    listed_in: str | None = None
    if ride is not None and ride.state in TRACKED_RIDE_STATES:
        RideTrackPoint.objects.create(
            ride=ride,
            latitude=ping.latitude,
            longitude=ping.longitude,
            accuracy_m=ping.accuracy_m,
            captured_at=ping.captured_at,
        )
    try:
        if ride is None and not selectors.captain_status(partner).blocked_reasons:
            vehicle = CaptainVehicle.objects.get(partner=partner)
            listed_in = location.geo_key(vehicle.vehicle_type)
        location.record_position(
            partner_id=partner.id,
            latitude=float(ping.latitude),
            longitude=float(ping.longitude),
            accuracy_m=ping.accuracy_m,
            heading=ping.heading,
            captured_at=ping.captured_at.isoformat(),
            listed_in=listed_in,
        )
    except location.LocationStoreError as exc:
        raise LocationUnavailableError from exc


def sweep_stale_captains() -> int:
    """Run every minute. Ends duty after 2 minutes without a ping, and tidies the live map.

    If Redis cannot be read, nobody is taken off duty: a missing ping record would then mean
    "Redis is down", not "the phone went quiet".
    """
    try:
        location.sweep_stale_members()
        cutoff = timezone.now() - timedelta(seconds=location.STALE_AFTER_SECONDS)
        on_a_ride = Ride.objects.filter(
            captain_id=models.OuterRef("partner_id"), state__in=OPEN_RIDE_STATES
        )
        # A captain on a ride stays on duty until it ends, as with an expired pass (brief §5.8).
        candidates = list(
            CaptainDutySession.objects.filter(ended_at__isnull=True, started_at__lte=cutoff)
            .exclude(models.Exists(on_a_ride))
            .values_list("partner_id", flat=True)
        )
        recent = location.have_recent_pings(candidates)
        silent = [pid for pid, pinged in zip(candidates, recent, strict=True) if not pinged]
    except location.LocationStoreError:
        logger.warning("ride_location_sweep_skipped")
        return 0
    with transaction.atomic():
        ended = _end_duty(
            CaptainDutySession.objects.filter(partner_id__in=silent, ended_at__isnull=True),
            reason=CaptainDutySession.EndReason.LOCATION_STALE,
            now=timezone.now(),
        )
    if ended:
        logger.info("ride_duty_ended_stale", extra={"duty_ended": ended})
    return ended


# --- Operations: rate cards and pass plans ----------------------------------------------------


@transaction.atomic
def create_rate_card(
    *,
    created_by: Any,
    service_area: ServiceArea,
    vehicle_type: str,
    rates: dict[str, Any],
    kind: str = RideKind.RIDE,
) -> RideRateCard:
    """A first (or renewed) price for a vehicle and kind in an area. Refused while one is active.

    `rates` holds the prices and, for a Pick up & Drop card, its limits. Each kind offers only its
    own vehicle types (Taxi brief D3).
    """
    if vehicle_type not in KIND_VEHICLE_TYPES[kind]:
        raise VehicleNotAllowedForKindError
    same = RideRateCard.objects.filter(
        service_area=service_area, vehicle_type=vehicle_type, kind=kind
    )
    if same.filter(is_active=True).exists():
        raise RateCardExistsError
    last = same.order_by("-version").first()
    try:
        with transaction.atomic():
            card = RideRateCard.objects.create(
                service_area=service_area,
                vehicle_type=vehicle_type,
                kind=kind,
                version=(last.version + 1) if last else 1,
                created_by=created_by,
                **rates,
            )
    except IntegrityError as exc:
        # Two people created the same card at once; the database let exactly one through.
        raise RateCardExistsError from exc
    logger.info("ride_rate_card_created", extra=_card_log(card, created_by))
    return card


@transaction.atomic
def update_rate_card(
    *, card: RideRateCard, updated_by: Any, rates: dict[str, Any], deactivate: bool
) -> RideRateCard:
    """Edit the active card. A price edit is a new version; old quotes keep the old one.

    `deactivate` switches that vehicle off in that area (the only on/off switch). A card keeps its
    kind and, unless changed, its parcel limits and its rental and round-trip prices.
    """
    card = RideRateCard.objects.select_for_update().get(pk=card.pk)
    if not card.is_active:
        raise RateCardInactiveError
    if card.kind != RideKind.PARCEL and any(name in rates for name in PARCEL_LIMIT_FIELDS):
        raise ValidationError({"parcel_size_label": "Only a Pick up & Drop card has limits."})
    foreign = [name for name in rates if name not in CARD_FIELDS_BY_KIND[card.kind]]
    if foreign:
        raise ValidationError(dict.fromkeys(foreign, "This kind of card doesn't use this."))
    card.is_active = False
    card.save(update_fields=("is_active", "updated_at"))
    if deactivate:
        logger.info("ride_rate_card_deactivated", extra=_card_log(card, updated_by))
        return card

    kept = (*RATE_FIELDS, *PARCEL_LIMIT_FIELDS, *TAXI_RATE_FIELDS)
    fields = {name: getattr(card, name) for name in kept}
    fields.update(rates)
    new_card = RideRateCard.objects.create(
        service_area_id=card.service_area_id,
        vehicle_type=card.vehicle_type,
        kind=card.kind,
        version=card.version + 1,
        created_by=updated_by,
        **fields,
    )
    logger.info("ride_rate_card_versioned", extra=_card_log(new_card, updated_by))
    return new_card


@dataclass(frozen=True, slots=True)
class CardCopyItem:
    """One card of the source area, as it stands in one target area."""

    service_area: ServiceArea
    vehicle_type: str
    kind: str
    #: `will_create` (preview), `created`, or `exists`: an active card there is never overwritten.
    outcome: str


def copy_rate_cards(
    *,
    actor: Any,
    source_area: ServiceArea,
    target_areas: list[ServiceArea],
    confirm: bool,
) -> list[CardCopyItem]:
    """Copy the source area's active rate cards to each target area (Rides v2 D9).

    Without `confirm` nothing is written: it answers what would happen. With it, every card the
    target does not already have an active one for is created (a new card, version continuing
    that area's own count), and the run is recorded. Safe to repeat: a second run finds every card
    already there and creates nothing.
    """
    if any(area.pk == source_area.pk for area in target_areas):
        raise ValidationError({"target_area_ids": "Choose areas other than the one you copy from."})
    sources = list(
        RideRateCard.objects.filter(service_area=source_area, is_active=True).order_by(
            "kind", "vehicle_type"
        )
    )
    if not sources:
        raise ValidationError({"source_area_id": "This area has no active rate cards to copy."})
    taken = set(
        RideRateCard.objects.filter(service_area__in=target_areas, is_active=True).values_list(
            "service_area_id", "vehicle_type", "kind"
        )
    )
    price_fields = (*RATE_FIELDS, *PARCEL_LIMIT_FIELDS, *TAXI_RATE_FIELDS)
    items: list[CardCopyItem] = []
    with transaction.atomic():
        for area in target_areas:
            for card in sources:
                if (area.pk, card.vehicle_type, card.kind) in taken:
                    outcome = "exists"
                elif not confirm:
                    outcome = "will_create"
                else:
                    try:
                        create_rate_card(
                            created_by=actor,
                            service_area=area,
                            vehicle_type=card.vehicle_type,
                            kind=card.kind,
                            rates={name: getattr(card, name) for name in price_fields},
                        )
                        outcome = "created"
                    except RateCardExistsError:
                        # Someone else added it a moment ago: theirs stays.
                        outcome = "exists"
                items.append(CardCopyItem(area, card.vehicle_type, card.kind, outcome))
        if confirm:
            made = sum(item.outcome == "created" for item in items)
            RateCardCopy.objects.create(
                actor=actor,
                source_area=source_area,
                target_area_ids=[str(area.pk) for area in target_areas],
                created_count=made,
                skipped_count=len(items) - made,
            )
            logger.info(
                "ride_rate_cards_copied",
                extra={
                    "source_area_id": str(source_area.pk),
                    "target_area_ids": ",".join(str(area.pk) for area in target_areas),
                    "cards_created": str(made),
                    "actor_id": str(getattr(actor, "pk", "")),
                },
            )
    return items


def _card_log(card: RideRateCard, user: Any) -> dict[str, str]:
    return {
        "rate_card_id": str(card.id),
        "service_area_id": str(card.service_area_id),
        "vehicle_type": card.vehicle_type,
        "version": str(card.version),
        "actor_id": str(getattr(user, "pk", "")),
    }

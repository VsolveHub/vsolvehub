"""Floor-first inventory and the shared room/unit/bed booking journey."""

from datetime import datetime, time, timedelta
from typing import Any

from django.db import models, transaction
from django.utils import timezone

from apps.partners.models import PartnerProfile
from apps.stay.models import (
    Property,
    Room,
    StayModerationEvent,
    StayReservation,
    StaySpace,
    Unit,
    UnitReservation,
)
from apps.stay.payment_policy import stay_payments_enabled
from apps.stay.services import (
    StayStateError,
    _add_months,
    _require_active_a9,
    _require_stay_capability,
    add_room,
    add_unit_media,
    create_unit,
    initiate_reservation_payment,
)

PERIODS = ("HOUR", "DAY", "NIGHT", "WEEK", "MONTH")
MAX_LENGTH = 90
MAX_AMOUNT_PAISE = 2147483647
ACTIVE = ("AWAITING_APPROVAL", "HELD", "PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN")


@transaction.atomic
def configure(*, prop: Property, host: Any, data: dict[str, Any]) -> Property:
    _require_stay_capability(host)
    prop = Property.objects.select_for_update().get(id=prop.id, host=host)
    if data.get("enabled") and (
        not prop.rooms.exists() or prop.rooms.filter(spaces__isnull=True).exists()
    ):
        raise StayStateError(
            "Configure bookable inventory for every room before enabling bookings."
        )
    enabling = data.get("enabled") and not policy(prop).get("enabled")
    prop.structured_fields = {**prop.structured_fields, "stay_platform": {**policy(prop), **data}}
    prop.save(update_fields=("structured_fields", "updated_at"))
    if enabling and prop.moderation_status == "APPROVED" and host.paid_stays_trusted_at is None:
        prop.moderation_status = "PENDING"
        prop.save(update_fields=("moderation_status", "updated_at"))
        StayModerationEvent.objects.create(
            property=prop,
            actor=host.user,
            action="SUBMITTED",
            reason="Online booking enabled; paid-stay verification required",
        )
    return prop


@transaction.atomic
def add_inventory(*, prop: Property, host: Any, data: dict[str, Any]) -> Property:
    _require_stay_capability(host)
    prop = Property.objects.select_for_update().get(id=prop.id, host=host)
    floor = data["floor"]
    if floor not in prop.managed_floors:
        raise StayStateError("Add this floor before adding its rooms.", code="floor_required")
    room = Room.objects.filter(property=prop, number__iexact=data["number"]).first()
    if room is not None:
        if room.spaces.exists():
            raise StayStateError("This room already has bookable inventory.", code="room_duplicate")
        room.floor = floor
        room.save(update_fields=("floor", "updated_at"))
        for url in data["image_urls"]:
            if not room.unit.media.filter(url=url).exists():
                add_unit_media(unit=room.unit, host=host, url=url)
    elif existing := _room_type(prop, data):
        room = add_room(unit=existing, host=host, number=data["number"], floor=floor)
        for url in data["image_urls"]:
            if not existing.media.filter(url=url).exists():
                add_unit_media(unit=existing, host=host, url=url)
    else:
        if not data["image_urls"]:
            raise StayStateError(
                "Add at least one room photo for a new room type.", code="photo_required"
            )
        unit = create_unit(
            prop=prop,
            host=host,
            name=data["room_type"],
            nightly_rate_paise=next(iter(data["rates"].values())),
            max_guests=data["capacity"],
            sharing_count=data["beds"] if data["kind"] == "BED" else 1,
            room_numbers=[data["number"]],
            room_floors=[floor],
            image_urls=data["image_urls"],
            attributes={"furnishing": data["furnishing"]},
        )
        room = unit.rooms.get()
    count = data["beds"] if data["kind"] == "BED" else 1
    StaySpace.objects.bulk_create(
        [
            StaySpace(
                room=room,
                label=f"Bed {index + 1}" if data["kind"] == "BED" else data["number"],
                kind=data["kind"],
                capacity=1 if data["kind"] == "BED" else data["capacity"],
                rates=data["rates"],
            )
            for index in range(count)
        ]
    )
    options = policy(prop)
    if "display_period" not in options:
        options["display_period"] = next(iter(data["rates"]))
        prop.structured_fields = {**prop.structured_fields, "stay_platform": options}
        prop.save(update_fields=("structured_fields", "updated_at"))
    return prop


def _room_type(prop: Property, data: dict[str, Any]) -> Unit | None:
    """The type another room joins. Guests see one card per type, so names do not repeat."""
    unit = Unit.objects.filter(
        property=prop, room_type__isnull=True, name__iexact=data["room_type"].strip()
    ).first()
    if unit is None:
        return None
    same_size = (
        unit.sharing_count == data["beds"]
        if data["kind"] == "BED"
        else unit.max_guests == data["capacity"]
    )
    if not same_size or unit.attributes.get("furnishing") not in (None, data["furnishing"]):
        raise StayStateError(
            "This room type already has a different size or furnishing. Use another type name.",
            code="room_type_mismatch",
        )
    return unit


def policy(prop: Property) -> dict[str, Any]:
    value = prop.structured_fields.get("stay_platform")
    return value if isinstance(value, dict) else {}


@transaction.atomic
def update_space(*, space: StaySpace, host: Any, rates: dict[str, int]) -> StaySpace:
    _require_stay_capability(host)
    prop = Property.objects.select_for_update().get(id=space.room.property_id, host=host)
    space = StaySpace.objects.select_for_update().get(id=space.id)
    space.rates = rates
    space.save(update_fields=("rates",))
    period = policy(prop).get("display_period")
    if period not in PERIODS:
        period = _require_active_a9(prop.variant_id).price_period
    offered = [
        item.rates.get(period)
        for item in StaySpace.objects.filter(room__unit_id=space.room.unit_id, is_active=True)
    ]
    valid_rates = [rate for rate in offered if isinstance(rate, int) and rate > 0]
    if valid_rates:
        Unit.objects.filter(id=space.room.unit_id).update(
            nightly_rate_paise=min(valid_rates), updated_at=timezone.now()
        )
    return space


def available_properties(rows: Any, data: dict[str, Any]) -> Any:
    """Filter before pagination using physical inventory and timestamp overlap."""
    start = data["starts_at"]
    end = booking_window(start, data["period"], data["length"])
    occupied = StayReservation.objects.filter(
        space_id=models.OuterRef("pk"), status__in=ACTIVE, starts_at__lt=end, ends_at__gt=start
    ).exclude(status="AWAITING_APPROVAL", created_at__lt=timezone.now() - timedelta(hours=24))
    spaces = StaySpace.objects.filter(
        room__property_id=models.OuterRef("pk"),
        is_active=True,
        room__status=Room.Status.AVAILABLE,
        capacity__gte=data["guest_count"],
        rates__has_key=data["period"],
    ).exclude(models.Exists(occupied))
    return rows.filter(structured_fields__stay_platform__enabled=True).filter(models.Exists(spaces))


def booking_window(start: datetime, period: str, length: int) -> datetime:
    start = timezone.localtime(start)
    if period == "MONTH":
        return start.replace(
            year=_add_months(start.date(), length).year,
            month=_add_months(start.date(), length).month,
            day=_add_months(start.date(), length).day,
        )
    return (
        start + timedelta(hours=length)
        if period == "HOUR"
        else start + timedelta(days=length * (7 if period == "WEEK" else 1))
    )


def quote(*, prop: Property, space: StaySpace, data: dict[str, Any]) -> dict[str, Any]:
    options = policy(prop)
    if prop.public_state != "PUBLISHED" or not options.get("enabled"):
        raise StayStateError("This property is not open for bookings.")
    _require_stay_capability(prop.host)
    _require_active_a9(prop.variant_id)
    if (
        space.room.property_id != prop.id
        or not space.is_active
        or space.room.status != Room.Status.AVAILABLE
    ):
        raise StayStateError("Choose an available room or bed.", code="room_unavailable")
    start, period, length = timezone.localtime(data["starts_at"]), data["period"], data["length"]
    if period not in PERIODS or not isinstance(length, int) or not 1 <= length <= MAX_LENGTH:
        raise StayStateError("Choose a valid duration.")
    if start < timezone.now():
        raise StayStateError("Choose a future arrival time.")
    if length < options.get("minimum_length", 1):
        raise StayStateError(
            "The selected duration is below the minimum stay.", code="min_stay_not_met"
        )
    end = booking_window(start, period, length)
    if (prop.available_from and start.date() < prop.available_from) or (
        prop.available_until and end.date() > prop.available_until
    ):
        raise StayStateError(
            "These dates are outside the property's availability.", code="dates_unavailable"
        )
    rate = space.rates.get(period)
    if not isinstance(rate, int) or rate < 1:
        raise StayStateError("This duration is not offered.")
    if data.get("guest_count", 1) > space.capacity:
        raise StayStateError(
            "The selected room or bed cannot fit these guests.", code="too_many_guests"
        )
    overlapping = StayReservation.objects.filter(
        space=space, status__in=ACTIVE, starts_at__lt=end, ends_at__gt=start
    ).exclude(status="AWAITING_APPROVAL", created_at__lt=timezone.now() - timedelta(hours=24))
    if overlapping.exists():
        raise StayStateError(
            "This room or bed has already been booked for these dates.", code="dates_unavailable"
        )
    # Old reservations have no physical allocation. Conservatively block their room type.
    if (
        UnitReservation.objects.filter(
            unit=space.room.unit,
            status__in=("HELD", "CONFIRMED"),
            check_in__lt=end.date() + timedelta(days=1),
            check_out__gt=start.date(),
        )
        .exclude(stay_reservation__space__isnull=False)
        .exists()
    ):
        raise StayStateError("These dates already have a reservation.", code="dates_unavailable")
    rent = rate * length
    deposit = int(options.get("deposit_paise", 0))
    percent = int(options.get("advance_percent", 100))
    advance = (rent * percent + 99) // 100
    if rent + deposit > MAX_AMOUNT_PAISE:
        raise StayStateError("This booking exceeds the supported payment amount.")
    return {
        "starts_at": start,
        "ends_at": end,
        "period": period,
        "length": length,
        "rent_paise": rent,
        "deposit_paise": deposit,
        "due_now_paise": advance + deposit,
        "balance_paise": rent - advance,
        "approval": options.get("approval", "INSTANT"),
        "payment_enabled": stay_payments_enabled(),
        "payment_mode": "SANDBOX" if stay_payments_enabled() else "CLOSED",
    }


@transaction.atomic
def reserve(
    *, customer: Any, prop: Property, space: StaySpace, data: dict[str, Any]
) -> StayReservation:
    # One property lock also serializes different beds and legacy inventory changes.
    prop = Property.objects.select_for_update().get(id=prop.id)
    stale = StayReservation.objects.filter(
        property=prop,
        status="AWAITING_APPROVAL",
        created_at__lt=timezone.now() - timedelta(hours=24),
    )
    UnitReservation.objects.filter(stay_reservation__in=stale).update(status="RELEASED")
    stale.update(
        status="CANCELLED",
        cancelled_at=timezone.now(),
        cancellation_reason="Owner approval expired",
    )
    existing = StayReservation.objects.filter(request_key=data["request_key"]).first()
    if existing:
        if (
            existing.customer_id != customer.id
            or existing.space_id != space.id
            or existing.starts_at != data["starts_at"]
            or existing.stay_length != data["length"]
            or existing.price_period != data["period"]
            or existing.guest_count != data["guest_count"]
        ):
            raise StayStateError("This request key belongs to another booking.")
        return existing
    Unit.objects.select_for_update().get(id=space.room.unit_id)
    space = StaySpace.objects.select_for_update().select_related("room__unit").get(id=space.id)
    priced = quote(prop=prop, space=space, data=data)
    if not stay_payments_enabled():
        raise StayStateError(
            "Online booking is awaiting payment setup.", code="stay_paid_reservations_closed"
        )
    awaiting = priced["approval"] == "OWNER"
    hold = UnitReservation.objects.create(
        unit=space.room.unit,
        check_in=priced["starts_at"].date(),
        check_out=priced["ends_at"].date()
        + timedelta(days=int(priced["ends_at"].time() != time.min)),
    )
    reservation = StayReservation.objects.create(
        property=prop,
        unit=space.room.unit,
        unit_reservation=hold,
        customer=customer,
        space=space,
        starts_at=priced["starts_at"],
        ends_at=priced["ends_at"],
        check_in=hold.check_in,
        check_out=max(priced["ends_at"].date(), hold.check_in + timedelta(days=1)),
        nights=max((priced["ends_at"] - priced["starts_at"]).days, 1),
        total_paise=priced["rent_paise"],
        due_now_paise=priced["due_now_paise"],
        deposit_paise=priced["deposit_paise"],
        price_period=data["period"],
        stay_length=data["length"],
        guest_count=data["guest_count"],
        guest_name=data["guest_name"],
        guest_phone=data["guest_phone"],
        request_key=data["request_key"],
        status="AWAITING_APPROVAL" if awaiting else "HELD",
    )
    if not awaiting:
        initiate_reservation_payment(reservation.id)
        reservation.refresh_from_db()
    return reservation


@transaction.atomic
def approve(*, reservation: StayReservation, host: PartnerProfile, accept: bool) -> StayReservation:
    _require_stay_capability(host)
    reservation = StayReservation.objects.select_for_update().get(
        id=reservation.id, property__host=host
    )
    if reservation.status != "AWAITING_APPROVAL":
        raise StayStateError("This booking is no longer awaiting approval.")
    if accept and (
        reservation.created_at < timezone.now() - timedelta(hours=24)
        or (reservation.starts_at and reservation.starts_at <= timezone.now())
    ):
        raise StayStateError("This approval request has expired. Ask the guest to book again.")
    if accept and not stay_payments_enabled():
        raise StayStateError("Online payments are not configured.")
    reservation.status = "HELD" if accept else "CANCELLED"
    reservation.save(update_fields=("status", "updated_at"))
    if accept:
        initiate_reservation_payment(reservation.id)
    else:
        reservation.cancelled_at = timezone.now()
        reservation.cancellation_reason = "Owner declined the request"
        reservation.save(update_fields=("cancelled_at", "cancellation_reason", "updated_at"))
        reservation.unit_reservation.status = "RELEASED"
        reservation.unit_reservation.save(update_fields=("status", "updated_at"))
    reservation.refresh_from_db()
    return reservation

"""Property floors and configuration metadata. Prices stay on bookable Units."""

from typing import Any
from uuid import UUID

from django.db import models, transaction
from django.db.models.expressions import RawSQL

from apps.stay.floors import standard_floor
from apps.stay.models import Property, Room, StayReservation, StaySpace, Unit

MAX_MANAGED_FLOORS = 100
MAX_FLOOR_NAME = 60
PRICE_PERIODS = ("HOUR", "DAY", "NIGHT", "WEEK", "MONTH")
STARTING_PERIODS = ("MONTH", "WEEK", "NIGHT", "DAY", "HOUR")
MAX_PRICE_PAISE = 100000000
MIN_FEATURE_LENGTH = 2
MAX_FEATURE_LENGTH = 30
MAX_ROOMS_PER_REQUEST = 50


def clean_features(values: list[str], *, limit: int = 15) -> list[str]:
    from apps.stay.services import StayStateError  # noqa: PLC0415

    if len(values) > limit or any(
        not isinstance(value, str)
        or not MIN_FEATURE_LENGTH <= len(value.strip()) <= MAX_FEATURE_LENGTH
        for value in values
    ):
        raise StayStateError(f"Add up to {limit} names of 2-30 characters.")
    result: list[str] = []
    seen: set[str] = set()
    for raw in values:
        value = raw.strip()
        if value.casefold() not in seen:
            seen.add(value.casefold())
            result.append(value)
    return result


def clean_prices(prices: list[dict[str, Any]]) -> list[dict[str, Any]]:
    from apps.stay.services import StayStateError  # noqa: PLC0415

    if not 1 <= len(prices) <= len(PRICE_PERIODS):
        raise StayStateError("Offer between one and five prices.", code="prices_invalid")
    seen: set[str] = set()
    for price in prices:
        period, amount = price.get("period"), price.get("amount_paise")
        if (
            period not in PRICE_PERIODS
            or period in seen
            or not isinstance(amount, int)
            or isinstance(amount, bool)
            or not 1 <= amount <= MAX_PRICE_PAISE
        ):
            raise StayStateError(
                "Offer each period once with a positive price.", code="prices_invalid"
            )
        seen.add(period)
    return [{"period": p["period"], "amount_paise": p["amount_paise"]} for p in prices]


def starting_price(prop: Property) -> dict[str, Any] | None:
    prices = [price for unit in prop.units.all() if unit.is_active for price in unit.prices]
    for period in STARTING_PERIODS:
        amounts = [price["amount_paise"] for price in prices if price["period"] == period]
        if amounts:
            return {"period": period, "amount_paise": min(amounts)}
    return None


def with_unit_starting_price(rooms: models.QuerySet[Unit]) -> models.QuerySet[Unit]:
    """Annotate each room type with the price a guest sees first: the same pick as a property's.

    Used to apply price filters to the *same* room type as the other room filters, so
    "2 sharing under ₹1,000" cannot be met by one room type that shares and another that is
    cheap. ``F("prices")`` is resolved by Django, so this also works inside a subquery.
    """
    # Static SQL only: the one placeholder is the column Django resolves for ``prices``.
    amount = models.Func(
        models.F("prices"),
        template="""(SELECT (p->>'amount_paise')::bigint
            FROM jsonb_array_elements(%(expressions)s) p
            ORDER BY CASE p->>'period' WHEN 'MONTH' THEN 0 WHEN 'WEEK' THEN 1
                WHEN 'NIGHT' THEN 2 WHEN 'DAY' THEN 3 WHEN 'HOUR' THEN 4 END,
                (p->>'amount_paise')::bigint LIMIT 1)""",
        output_field=models.BigIntegerField(),
    )
    period = models.Func(
        models.F("prices"),
        template="""(SELECT p->>'period'
            FROM jsonb_array_elements(%(expressions)s) p
            ORDER BY CASE p->>'period' WHEN 'MONTH' THEN 0 WHEN 'WEEK' THEN 1
                WHEN 'NIGHT' THEN 2 WHEN 'DAY' THEN 3 WHEN 'HOUR' THEN 4 END,
                (p->>'amount_paise')::bigint LIMIT 1)""",
        output_field=models.CharField(),
    )
    return rooms.annotate(unit_starting_amount=amount, unit_starting_period=period)


def with_starting_price(rows: models.QuerySet[Property]) -> models.QuerySet[Property]:
    # PostgreSQL keeps filtering/sorting before pagination. The same ordered selection powers
    # both fields; no conversion between incomparable hourly and monthly amounts is invented.
    selection = """
        FROM stay_unit u CROSS JOIN LATERAL jsonb_array_elements(u.prices) p
        WHERE u.property_id = stay_property.id AND u.is_active
        ORDER BY CASE p->>'period' WHEN 'MONTH' THEN 0 WHEN 'WEEK' THEN 1
            WHEN 'NIGHT' THEN 2 WHEN 'DAY' THEN 3 WHEN 'HOUR' THEN 4 END,
            (p->>'amount_paise')::bigint LIMIT 1
    """
    return rows.annotate(
        starting_amount=RawSQL(  # noqa: S611 - static SQL only; no request interpolation
            "(SELECT (p->>'amount_paise')::bigint " + selection + ")",
            (),
            output_field=models.BigIntegerField(),
        ),
        starting_period=RawSQL(  # noqa: S611 - static SQL only; no request interpolation
            "(SELECT p->>'period' " + selection + ")",
            (),
            output_field=models.CharField(),
        ),
    )


def sync_spaces(unit: Unit) -> None:
    """Prices belong to the room type; every physical room gets its derived spaces."""
    from apps.stay.services import StayStateError  # noqa: PLC0415

    rates = {price["period"]: price["amount_paise"] for price in clean_prices(unit.prices)}
    bed = unit.price_basis == "PER_BED"
    labels = [f"Bed {index + 1}" for index in range(unit.sharing_count)] if bed else [""]
    for room in unit.rooms.all():
        obsolete = room.spaces.exclude(label__in=labels)
        if StayReservation.objects.filter(space__in=obsolete).exists():
            raise StayStateError("This room has booking history; its space layout cannot change.")
        obsolete.delete()
        for label in labels:
            StaySpace.objects.update_or_create(
                room=room,
                label=label,
                defaults={
                    "kind": "BED" if bed else "ROOM",
                    "capacity": 1 if bed else unit.max_guests,
                    "rates": rates,
                },
            )


@transaction.atomic
def add_rooms(
    *,
    unit: Unit,
    host: Any,
    floor: str,
    numbers: list[str],
    look_id: UUID | None = None,
    available: bool = True,
) -> list[Room]:
    from apps.stay.services import (  # noqa: PLC0415
        StayStateError,
        _clean_new_room_numbers,
        _require_stay_capability,
        add_room,
    )

    _require_stay_capability(host)
    if unit.property.host_id != host.id:
        raise PermissionError("Not your property.")
    Property.objects.select_for_update().get(id=unit.property_id)
    unit = Unit.objects.select_for_update().select_related("property").get(id=unit.id)
    clean_prices(unit.prices)
    if not 1 <= len(numbers) <= MAX_ROOMS_PER_REQUEST:
        raise StayStateError("Add between 1 and 50 rooms.")
    floor = validate_floor(unit.property, floor)
    if not floor:
        raise StayStateError("Choose a managed floor.", code="floor_required")
    cleaned = _clean_new_room_numbers(prop=unit.property, numbers=numbers)
    return [
        add_room(
            unit=unit, host=host, number=number, floor=floor, look_id=look_id, available=available
        )
        for number in cleaned
    ]


def validate_floor(prop: Property, floor: str) -> str:
    """The room's floor, spelled as the property already has it.

    Hosts pick a room's floor where they add the room, so a floor the property does not list
    yet ("6th floor", "Terrace") joins its floors here. The list drives the Rooms page grouping
    and the guests' floor filter.
    """
    from apps.stay.services import StayStateError  # noqa: PLC0415

    cleaned = standard_floor(floor)
    if not cleaned:
        return cleaned
    if len(cleaned) > MAX_FLOOR_NAME:
        raise StayStateError("A floor name can be up to 60 characters.", code="floor_invalid")
    with transaction.atomic():
        locked = Property.objects.select_for_update().get(id=prop.id)
        floors = list(locked.managed_floors or [])
        known = next((name for name in floors if name.casefold() == cleaned.casefold()), None)
        if known is not None:
            prop.managed_floors = floors
            return known
        if len(floors) >= MAX_MANAGED_FLOORS:
            raise StayStateError("A property can list up to 100 floors.", code="floor_invalid")
        locked.managed_floors = [*floors, cleaned]
        locked.save(update_fields=("managed_floors", "updated_at"))
        prop.managed_floors = locked.managed_floors
    return cleaned


def validate_configuration(attributes: dict[str, Any]) -> None:
    from apps.stay.services import StayStateError  # noqa: PLC0415

    if not isinstance(attributes, dict):
        raise StayStateError("Room details must be an object.", code="configuration_invalid")
    choices = {
        "ac": {"AC", "Non AC", "Non-AC"},
        # Rooms saved before configurations spelled it "Attached bathroom".
        "bathroom": {"Attached", "Shared", "Attached bathroom", "Shared bathroom"},
        "balcony": {"None", "Private", "Shared"},
        "furnishing": {"Furnished", "Semi-furnished", "Unfurnished"},
    }
    for key, allowed in choices.items():
        if key in attributes and (
            not isinstance(attributes[key], str) or attributes[key] not in allowed
        ):
            raise StayStateError(f"Choose a valid {key}.", code="configuration_invalid")
    facilities = attributes.get("facilities", [])
    if not isinstance(facilities, list) or any(
        not isinstance(item, str)
        or item not in {"Work desk", "Wardrobe", "TV", "Geyser", "Kitchenette", "Mini fridge"}
        for item in facilities
    ):
        raise StayStateError("Choose valid room facilities.", code="configuration_invalid")
    size = attributes.get("size_sqft")
    if size is not None and (not isinstance(size, int) or isinstance(size, bool) or size <= 0):
        raise StayStateError("Room size must be a positive integer.", code="configuration_invalid")


@transaction.atomic
def set_floors(*, prop: Property, host: Any, floors: list[str]) -> Property:
    from apps.stay.services import StayStateError, _require_stay_capability  # noqa: PLC0415

    _require_stay_capability(host)
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    prop = Property.objects.select_for_update().get(id=prop.id)
    cleaned = [standard_floor(floor) for floor in floors]
    if len(cleaned) > MAX_MANAGED_FLOORS or any(
        not floor or len(floor) > MAX_FLOOR_NAME for floor in cleaned
    ):
        raise StayStateError("Add up to 100 floors, each with a name of 1-60 characters.")
    if len({floor.casefold() for floor in cleaned}) != len(cleaned):
        raise StayStateError("Each floor must have a unique name.", code="floor_duplicate")
    occupied = (
        Room.objects.filter(property=prop)
        .exclude(floor="")
        .exclude(floor__in=cleaned)
        .values("floor")
        .annotate(room_count=models.Count("id"))
        .order_by("floor")
        .first()
    )
    if occupied:
        raise StayStateError(
            "Reassign the rooms on a floor before removing it.",
            code="floor_has_rooms",
            details={"floor": occupied["floor"], "room_count": occupied["room_count"]},
        )
    prop.managed_floors = cleaned
    prop.save(update_fields=("managed_floors", "updated_at"))
    return prop


def configuration_root(*, prop: Property, root_id: Any, name: str) -> Unit | None:
    from apps.stay.services import StayStateError  # noqa: PLC0415

    root = None
    if root_id is not None:
        root = Unit.objects.select_for_update().filter(id=root_id, property=prop).first()
        if root is None or root.room_type_id is not None:
            raise StayStateError("Choose a room type in this property.", code="room_type_invalid")
        if not name.strip():
            raise StayStateError("Select a configuration name.", code="configuration_invalid")
        if (
            root.configuration_name.casefold() == name.strip().casefold()
            or root.configurations.filter(configuration_name__iexact=name.strip()).exists()
        ):
            raise StayStateError(
                "This configuration already exists.", code="configuration_duplicate"
            )
    return root


@transaction.atomic
def update_room_details(*, room: Room, host: Any, changes: dict[str, Any]) -> Room:
    from apps.stay.services import (  # noqa: PLC0415
        _own_room,
        move_room,
        rename_room,
        set_room_available,
    )

    _own_room(room=room, host=host)
    prop = Property.objects.select_for_update().get(id=room.property_id)
    floor = validate_floor(prop, changes["floor"]) if "floor" in changes else room.floor
    reconfigured = "unit_id" in changes and str(changes["unit_id"]) != str(room.unit_id)
    if reconfigured:
        room = move_room_to_configuration(
            room=room, host=host, unit_id=changes["unit_id"], look_id=changes.get("look_id")
        )
    if "number" in changes:
        room = rename_room(room=room, host=host, number=changes["number"])
    if "available" in changes:
        room = set_room_available(room=room, host=host, available=changes["available"])
    if "look_id" in changes and not reconfigured:
        room = move_room(room=room, host=host, look_id=changes["look_id"])
    if "floor" in changes:
        room.floor = floor
        room.save(update_fields=("floor", "updated_at"))
    return room


#: Reservation states that still tie a room's beds to a guest.
_ACTIVE_RESERVATIONS = ("AWAITING_APPROVAL", "HELD", "PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN")


@transaction.atomic
def move_room_to_configuration(
    *, room: Room, host: Any, unit_id: UUID | str, look_id: UUID | str | None = None
) -> Room:
    """Move a room to another configuration of its own room type (Non-AC to AC, say).

    The room keeps its number, floor and status. It takes the new configuration's price and
    facilities, a look of that configuration (its first unless ``look_id`` names one), and beds
    rebuilt for the new price basis. A booked room, or one with a live online booking, stays put.
    """
    from apps.stay.services import (  # noqa: PLC0415
        StayStateError,
        _as_uuid,
        _locked_room,
        _look_of,
        _own_room,
        first_look,
        sync_unit_rooms,
    )

    _own_room(room=room, host=host)
    room = _locked_room(room)
    target = (
        Unit.objects.select_for_update()
        .filter(id=_as_uuid(unit_id), property_id=room.property_id)
        .first()
    )
    if target is None:
        raise StayStateError("Choose a configuration in this property.", code="room_type_invalid")
    source = room.unit
    if target.id == source.id:
        return room
    if (target.room_type_id or target.id) != (source.room_type_id or source.id):
        raise StayStateError(
            "A room can only move to another configuration of its own room type.",
            code="room_type_invalid",
        )
    from apps.stay.inventory import active_holds  # noqa: PLC0415

    if room.status == Room.Status.BOOKED or active_holds(room=room).exists():
        raise StayStateError(
            f"{room.number} is booked. Release it before changing its configuration.",
            code="room_booked",
        )
    if StayReservation.objects.filter(space__room=room, status__in=_ACTIVE_RESERVATIONS).exists():
        raise StayStateError(
            f"{room.number} has online bookings. Manage them from Bookings first.",
            code="room_has_bookings",
        )
    look = _look_of(unit=target, look_id=look_id) if look_id else first_look(target)
    room.unit = target
    room.look = look
    room.save(update_fields=("unit", "look", "updated_at"))
    sync_spaces(target)
    sync_unit_rooms(source)
    sync_unit_rooms(target)
    return room

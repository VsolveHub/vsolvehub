"""Property floors and configuration metadata. Prices stay on bookable Units."""

from typing import Any

from django.db import transaction

from apps.stay.models import Property, Room, Unit

MAX_MANAGED_FLOORS = 100
MAX_FLOOR_NAME = 60


def validate_floor(prop: Property, floor: str) -> str:
    from apps.stay.services import StayStateError  # noqa: PLC0415

    cleaned = " ".join(floor.split())
    if cleaned and cleaned not in prop.managed_floors:
        raise StayStateError("Choose a floor managed by this property.", code="floor_invalid")
    return cleaned


def validate_configuration(attributes: dict[str, Any]) -> None:
    from apps.stay.services import StayStateError  # noqa: PLC0415

    if not isinstance(attributes, dict):
        raise StayStateError("Room details must be an object.", code="configuration_invalid")
    choices = {
        "ac": {"AC", "Non AC", "Non-AC"},
        "bathroom": {"Attached", "Shared"},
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
    cleaned = [" ".join(floor.split()) for floor in floors]
    if len(cleaned) > MAX_MANAGED_FLOORS or any(
        not floor or len(floor) > MAX_FLOOR_NAME for floor in cleaned
    ):
        raise StayStateError("Add up to 100 floors, each with a name of 1-60 characters.")
    if len({floor.casefold() for floor in cleaned}) != len(cleaned):
        raise StayStateError("Each floor must have a unique name.", code="floor_duplicate")
    if Room.objects.filter(property=prop).exclude(floor="").exclude(floor__in=cleaned).exists():
        raise StayStateError(
            "Reassign the rooms on a floor before removing it.", code="floor_in_use"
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
    if "number" in changes:
        room = rename_room(room=room, host=host, number=changes["number"])
    if "available" in changes:
        room = set_room_available(room=room, host=host, available=changes["available"])
    if "look_id" in changes:
        room = move_room(room=room, host=host, look_id=changes["look_id"])
    if "floor" in changes:
        room.floor = floor
        room.save(update_fields=("floor", "updated_at"))
    return room

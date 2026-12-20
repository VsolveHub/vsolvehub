"""Guest search: every room-level filter is met by the same room type.

"2 sharing under ₹1,000", "AC with food" and "2 BHK within budget" must not be satisfied by one
room type that matches one part and a different room type that matches another. A property-wide
answer (the building is AC) counts only for rooms that do not state their own.
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.stay import bookings
from apps.stay.models import Property
from apps.stay.services import create_property, create_unit, public_properties, submit_property
from tests.stay.test_partner_flow_audit_fixes import world  # noqa: F401

pytestmark = pytest.mark.django_db

CHEAP = 80_000
MID = 150_000
DEAR = 300_000


def _stay(world, title: str, rooms: list[dict], *, wide: dict | None = None) -> Property:  # noqa: F811
    """A live property with these room types and, optionally, building-wide answers."""
    prop = create_property(
        host=world["host"],
        variant_id=world["enquiry"].id,
        title=title,
        location_text="Madhapur, Hyderabad",
        image_urls=["https://cdn.example.com/cover.jpg"],
    )
    if wide:
        prop.structured_fields = {**prop.structured_fields, **wide}
        prop.save(update_fields=("structured_fields",))
    for room in rooms:
        create_unit(prop=prop, host=world["host"], **room)
    submit_property(prop=prop, host=world["host"])
    prop.refresh_from_db()
    assert prop.public_state == "PUBLISHED"
    return prop


def _room(name: str, rate: int, **extra) -> dict:
    return {"name": name, "nightly_rate_paise": rate, **extra}


def _found(**filters) -> set:
    return {p.id for p in public_properties(**filters)}


def test_a_building_wide_ac_does_not_make_a_non_ac_room_ac(world):  # noqa: F811
    mixed = _stay(
        world,
        "Mixed",
        [_room("Cool", MID, attributes={"ac": "Non AC"})],
        wide={"ac": "AC"},
    )
    silent = _stay(world, "Silent", [_room("Plain", MID)], wide={"ac": "AC"})

    found = _found(has_ac=True)

    assert silent.id in found  # the room says nothing, so the building's answer applies
    assert mixed.id not in found  # the room says Non AC


def test_a_building_wide_food_answer_is_overridden_by_a_room_that_states_its_own(world):  # noqa: F811
    wide = {"food": "Food included"}
    own = _stay(
        world, "Own", [_room("Self cook", MID, attributes={"food": "Not included"})], wide=wide
    )
    silent = _stay(world, "Silent", [_room("Plain", MID)], wide=wide)

    found = _found(food_included=True)

    assert silent.id in found
    assert own.id not in found


def test_ac_and_sharing_must_be_the_same_room(world):  # noqa: F811
    split = _stay(
        world,
        "Split",
        [
            _room("AC single", DEAR, attributes={"ac": "AC"}, sharing_count=1, max_guests=1),
            _room("Fan double", MID, attributes={"ac": "Non AC"}, sharing_count=2, max_guests=2),
        ],
    )
    together = _stay(
        world,
        "Together",
        [_room("AC double", DEAR, attributes={"ac": "AC"}, sharing_count=2, max_guests=2)],
    )

    found = _found(has_ac=True, sharing_count=2)

    assert together.id in found
    assert split.id not in found


def test_food_and_sharing_must_be_the_same_room(world):  # noqa: F811
    split = _stay(
        world,
        "Split",
        [
            _room("Food single", MID, attributes={"food": "Food included"}, sharing_count=1),
            _room("Plain double", MID, sharing_count=2, max_guests=2),
        ],
    )
    together = _stay(
        world,
        "Together",
        [
            _room(
                "Food double",
                MID,
                attributes={"food": "Food included"},
                sharing_count=2,
                max_guests=2,
            )
        ],
    )

    found = _found(food_included=True, sharing_count=2)

    assert together.id in found
    assert split.id not in found


def test_a_building_wide_food_answer_covers_every_room_for_sharing(world):  # noqa: F811
    prop = _stay(
        world,
        "Food everywhere",
        [_room("Double", MID, sharing_count=2, max_guests=2)],
        wide={"food": "Food included"},
    )

    assert prop.id in _found(food_included=True, sharing_count=2)


def test_layout_and_budget_must_be_the_same_room(world):  # noqa: F811
    prop = _stay(world, "Flats", [_room("1 BHK", CHEAP), _room("2 BHK", DEAR)])

    assert prop.id not in _found(layout="2 BHK", max_price_paise=MID)
    assert prop.id in _found(layout="2 BHK", max_price_paise=DEAR)
    assert prop.id in _found(layout="1 BHK", max_price_paise=MID)


def test_furnishing_and_budget_must_be_the_same_room(world):  # noqa: F811
    prop = _stay(
        world,
        "Furnishing",
        [
            _room("Bare", CHEAP, attributes={"furnishing": "Unfurnished"}),
            _room("Full", DEAR, attributes={"furnishing": "Furnished"}),
        ],
    )

    assert prop.id not in _found(furnishing="furnished", max_price_paise=MID)
    assert prop.id in _found(furnishing="furnished", min_price_paise=MID)
    assert prop.id in _found(furnishing="unfurnished", max_price_paise=MID)


def test_a_building_wide_furnishing_is_the_only_answer_for_its_rooms(world):  # noqa: F811
    # Furnishing is asked once for such a place (apartments); a room copy left by the old
    # room editor's default does not contradict it.
    wide = _stay(world, "Wide", [_room("Plain", MID)], wide={"furnishing": "Furnished"})
    stale = _stay(
        world,
        "Stale",
        [_room("Bare", MID, attributes={"furnishing": "Unfurnished"})],
        wide={"furnishing": "Furnished"},
    )
    by_room = _stay(
        world, "By room", [_room("Bare", MID, attributes={"furnishing": "Unfurnished"})]
    )

    assert {wide.id, stale.id} <= _found(furnishing="furnished")
    assert by_room.id not in _found(furnishing="furnished")
    assert by_room.id in _found(furnishing="unfurnished")


def test_attached_bathroom_and_budget_must_be_the_same_room(world):  # noqa: F811
    prop = _stay(
        world,
        "Bathrooms",
        [
            _room("Shared bath", CHEAP, attributes={"bathroom": "Shared"}),
            _room("Attached bath", DEAR, attributes={"bathroom": "Attached"}),
        ],
    )

    assert prop.id not in _found(attached_bathroom=True, max_price_paise=MID)
    assert prop.id in _found(attached_bathroom=True, max_price_paise=DEAR)


def test_dates_and_sharing_must_be_the_same_room(world):  # noqa: F811
    prop = _stay(
        world,
        "Dated",
        [
            _room("Double", MID, sharing_count=2, max_guests=2),
            _room("Single", CHEAP, sharing_count=1, max_guests=1),
        ],
    )
    double = prop.units.get(name="Double")
    start = timezone.localdate() + timedelta(days=10)
    end = start + timedelta(days=5)
    bookings.create_manual_booking(
        prop=prop,
        host=world["host"],
        guest_name="Walk-in",
        guest_phone="+919811112222",
        room_id=double.rooms.get().id,
        bed=None,
        check_in=start,
        check_out=end,
    )

    # The single room is free for those dates, but the guest wants a double.
    assert prop.id not in _found(sharing_count=2, check_in=start, check_out=end)
    assert prop.id in _found(sharing_count=1, check_in=start, check_out=end)
    assert prop.id in _found(sharing_count=2, check_in=end + timedelta(days=1))


def test_a_price_only_search_still_uses_the_listing_starting_price(world):  # noqa: F811
    prop = _stay(world, "Price only", [_room("Single", CHEAP), _room("Double", DEAR)])

    assert prop.id in _found(max_price_paise=MID)
    assert prop.id not in _found(min_price_paise=DEAR)

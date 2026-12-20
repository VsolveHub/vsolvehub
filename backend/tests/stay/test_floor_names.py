"""One spelling per floor, however a host types it (``apps.stay.floors``)."""

import pytest

from apps.stay.floors import FLOOR_NAMES, standard_floor
from apps.stay.models import Property
from apps.stay.room_management import set_floors, update_room_details
from apps.stay.services import StayStateError
from tests.stay.test_room_configurations import inventory  # noqa: F401


@pytest.mark.parametrize(
    ("typed", "saved"),
    [
        ("floor 1", "1st floor"),
        ("1 floor", "1st floor"),
        ("1ST FLR", "1st floor"),
        ("First floor", "1st floor"),
        ("Floor no. 1", "1st floor"),
        ("level 1", "1st floor"),
        ("1", "1st floor"),
        ("second", "2nd floor"),
        ("floor 3", "3rd floor"),
        ("11", "11th floor"),
        ("12th", "12th floor"),
        ("21", "21st floor"),
        ("G", "Ground floor"),
        ("ground", "Ground floor"),
        ("0", "Ground floor"),
        ("B1", "Basement"),
        ("basement 2", "Basement 2"),
        ("roof top", "Terrace"),
        ("LG", "Lower ground floor"),
        ("  mezzanine  ", "Mezzanine"),
        ("Annexe  block", "Annexe block"),
        ("", ""),
    ],
)
def test_every_way_of_writing_a_floor_is_saved_one_way(typed, saved):
    assert standard_floor(typed) == saved


@pytest.mark.django_db
def test_a_room_on_floor_1_and_one_on_1st_floor_share_one_floor(world, inventory):  # noqa: F811
    prop, root = inventory
    room = root.rooms.get()

    update_room_details(room=room, host=world["host"], changes={"floor": "Floor 7"})
    room.refresh_from_db()
    assert room.floor == "7th floor"
    update_room_details(room=room, host=world["host"], changes={"floor": "7 floor"})
    room.refresh_from_db()
    assert room.floor == "7th floor"
    assert Property.objects.get(id=prop.id).managed_floors.count("7th floor") == 1


@pytest.mark.django_db
def test_two_spellings_of_one_floor_are_one_floor_in_the_list(world, inventory):  # noqa: F811
    prop, _root = inventory
    with pytest.raises(StayStateError) as caught:
        set_floors(prop=prop, host=world["host"], floors=["Ground floor", "floor 1", "1st floor"])
    assert caught.value.code == "floor_duplicate"
    updated = set_floors(prop=prop, host=world["host"], floors=["G", "floor 1"])
    assert updated.managed_floors == ["Ground floor", "1st floor"]


@pytest.mark.django_db
def test_a_floor_not_on_the_list_is_refused(world, inventory):  # noqa: F811
    prop, root = inventory
    room = root.rooms.get()
    for name in ("Annexe", "Flor 1", "51st floor"):
        with pytest.raises(StayStateError) as caught:
            update_room_details(room=room, host=world["host"], changes={"floor": name})
        assert caught.value.code == "floor_invalid"
        with pytest.raises(StayStateError) as caught:
            set_floors(prop=prop, host=world["host"], floors=["Ground floor", name])
        assert caught.value.code == "floor_invalid"


@pytest.mark.django_db
def test_floors_are_kept_lowest_first(world, inventory):  # noqa: F811
    prop, root = inventory
    updated = set_floors(prop=prop, host=world["host"], floors=["Terrace", "3rd floor", "G"])
    assert updated.managed_floors == ["Ground floor", "3rd floor", "Terrace"]
    update_room_details(room=root.rooms.get(), host=world["host"], changes={"floor": "Basement"})
    assert Property.objects.get(id=prop.id).managed_floors[0] == "Basement"


def test_the_list_runs_from_basement_to_terrace():
    assert FLOOR_NAMES[0] == "Basement 2"
    assert FLOOR_NAMES[-1] == "Terrace"
    assert "50th floor" in FLOOR_NAMES
    assert len(set(FLOOR_NAMES)) == len(FLOOR_NAMES)

"""Configuration pricing stays on inventory; floors belong to individual rooms."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.stay import services
from apps.stay.models import Property, Room, Unit
from apps.stay.room_management import set_floors, update_room_details
from apps.stay.serializers import PartnerPropertySerializer, UnitSerializer
from apps.stay.services import (
    StayStateError,
    add_room,
    calculate_stay_quote,
    create_unit,
    submit_property,
    update_unit,
)
from tests.stay.test_publish_review_rules import _partner_client, _property

PHOTO = "https://cdn.example.com/configuration.jpg"


@pytest.fixture
def inventory(world, monkeypatch):
    monkeypatch.setattr(services, "partner_owns_stay_photo", lambda **_: True)
    prop = _property(world, "enquiry", with_room=False)
    prop = set_floors(prop=prop, host=world["host"], floors=["Ground", "1st floor"])
    root = create_unit(
        prop=prop,
        host=world["host"],
        name="Single Room",
        configuration_name="Non-AC",
        nightly_rate_paise=850_000,
        room_numbers=["101"],
        room_floors=["Ground"],
        image_urls=[PHOTO],
    )
    return prop, root


@pytest.mark.django_db
def test_configuration_has_its_own_bookable_price_and_no_phantom_rooms(world, inventory):
    prop, root = inventory
    configuration = create_unit(
        prop=prop,
        host=world["host"],
        name=root.name,
        room_type_id=root.id,
        configuration_name="AC with balcony",
        attributes={"ac": "AC", "balcony": "Private"},
        nightly_rate_paise=1_050_000,
        quantity=0,
        image_urls=[PHOTO],
    )
    assert configuration.room_type_id == root.id
    assert configuration.quantity == configuration.available_count == 0
    assert not configuration.is_active
    assert not configuration.rooms.exists()
    room = add_room(unit=configuration, host=world["host"], number="201", floor="1st floor")
    configuration.refresh_from_db()
    assert configuration.quantity == configuration.available_count == 1
    assert configuration.is_active
    assert room.floor == "1st floor"
    assert UnitSerializer(configuration).data["nightly_rate_paise"] == 1_050_000
    assert UnitSerializer(configuration).data["looks"][0]["display_name"] == (
        "Single Room · AC with balcony"
    )
    root.refresh_from_db()
    assert root.nightly_rate_paise == 850_000
    submit_property(prop=prop, host=world["host"])
    quote = calculate_stay_quote(
        property_id=prop.id,
        unit_id=configuration.id,
        check_in=timezone.localdate() + timedelta(days=1),
        length=3,
    )
    assert quote["total_quote_paise"] == 3 * 1_050_000


@pytest.mark.django_db
def test_floor_removal_is_blocked_until_room_is_reassigned(world, inventory):
    prop, root = inventory
    with pytest.raises(StayStateError, match="Reassign"):
        set_floors(prop=prop, host=world["host"], floors=["1st floor"])
    update_room_details(room=root.rooms.get(), host=world["host"], changes={"floor": "1st floor"})
    updated = set_floors(prop=prop, host=world["host"], floors=["1st floor"])
    assert updated.managed_floors == ["1st floor"]
    assert PartnerPropertySerializer(updated).data["managed_floors"] == ["1st floor"]


@pytest.mark.django_db
def test_invalid_floor_rolls_back_room_rename(world, inventory):
    _prop, root = inventory
    room = root.rooms.get()
    with pytest.raises(StayStateError, match="floor"):
        update_room_details(
            room=room, host=world["host"], changes={"number": "renamed", "floor": "Unknown"}
        )
    room.refresh_from_db()
    assert room.number == "101"


@pytest.mark.django_db
def test_bulk_floor_assignments_are_validated_atomically(world, inventory):
    prop, _root = inventory
    before = Unit.objects.filter(property=prop).count()
    with pytest.raises(StayStateError, match="one floor"):
        create_unit(
            prop=prop,
            host=world["host"],
            name="Deluxe",
            nightly_rate_paise=900_000,
            room_numbers=["301", "302"],
            room_floors=["Ground"],
        )
    assert Unit.objects.filter(property=prop).count() == before
    assert not Room.objects.filter(property=prop, number__in=["301", "302"]).exists()


@pytest.mark.django_db
def test_cannot_attach_configuration_to_another_property(world, inventory):
    _prop, root = inventory
    another = _property(world, "enquiry", with_room=False, title="Another")
    with pytest.raises(StayStateError, match="this property"):
        create_unit(
            prop=another,
            host=world["host"],
            name="Single Room",
            room_type_id=root.id,
            configuration_name="AC",
            nightly_rate_paise=1_050_000,
        )
    assert not another.units.exists()


@pytest.mark.django_db
def test_duplicate_floors_and_configuration_names_are_rejected(world, inventory):
    prop, root = inventory
    with pytest.raises(StayStateError, match="unique"):
        set_floors(prop=prop, host=world["host"], floors=["Ground", "ground"])
    with pytest.raises(StayStateError, match="already exists"):
        create_unit(
            prop=prop,
            host=world["host"],
            name=root.name,
            room_type_id=root.id,
            configuration_name="non-ac",
            nightly_rate_paise=900_000,
        )


@pytest.mark.django_db
def test_editing_shared_type_preserves_configuration_prices(world, inventory):
    prop, root = inventory
    sibling = create_unit(
        prop=prop,
        host=world["host"],
        name=root.name,
        room_type_id=root.id,
        configuration_name="AC",
        nightly_rate_paise=1_050_000,
        quantity=0,
        image_urls=[PHOTO],
    )
    update_unit(unit=root, host=world["host"], name="Executive Room", max_guests=3)
    sibling.refresh_from_db()
    assert sibling.name == "Executive Room"
    assert sibling.max_guests == 3
    assert sibling.nightly_rate_paise == 1_050_000


@pytest.mark.django_db
def test_floor_endpoint_requires_ownership(world, inventory):
    prop, _root = inventory
    client = _partner_client(world["host_user"])
    response = client.put(
        f"/api/v1/partner/stays/properties/{prop.id}/floors",
        {"floors": ["Ground", "1st floor", "Terrace"]},
        format="json",
    )
    assert response.status_code == 200
    assert response.data["managed_floors"][-1] == "Terrace"
    other = Property.objects.create(host=world["host"], variant=world["enquiry"], title="Other")
    from apps.partners.models import PartnerProfile  # noqa: PLC0415

    other.host = PartnerProfile.objects.create(user=world["ops"], display_name="Other host")
    other.save(update_fields=("host",))
    response = client.put(
        f"/api/v1/partner/stays/properties/{other.id}/floors", {"floors": ["Ground"]}, format="json"
    )
    assert response.status_code == 404

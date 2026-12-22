"""Configuration pricing stays on inventory; floors belong to individual rooms."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.stay import services
from apps.stay.models import Property, Room, StaySpace, Unit, UnitMedia
from apps.stay.room_management import set_floors, update_room_details, validate_configuration
from apps.stay.serializers import PartnerPropertySerializer, UnitSerializer
from apps.stay.services import (
    StayStateError,
    add_room,
    calculate_stay_quote,
    create_unit,
    delete_room,
    update_unit,
)
from tests.stay.live import publish_live
from tests.stay.test_publish_review_rules import _partner_client, _property

PHOTO = "https://cdn.example.com/configuration.jpg"


@pytest.mark.django_db
def test_duplicate_reuses_attached_photo_without_an_upload_record(world, inventory, monkeypatch):
    prop, root = inventory
    monkeypatch.setattr(services, "partner_owns_stay_photo", lambda **_: False)
    original = list(root.media.values_list("id", "url"))
    copied = create_unit(
        prop=prop,
        host=world["host"],
        name=root.name,
        room_type_id=root.id,
        configuration_name="Copied configuration",
        quantity=0,
        prices=root.prices,
        price_basis=root.price_basis,
        image_urls=[PHOTO],
    )
    assert list(copied.media.values_list("url", flat=True)) == [PHOTO]
    assert list(root.media.values_list("id", "url")) == original
    assert not copied.rooms.exists()
    with pytest.raises(StayStateError) as refused:
        services.add_unit_media(unit=copied, host=world["host"], url=PHOTO + "?unattached")
    assert refused.value.code == "photo_not_uploaded"
    copied.media.all().delete()
    assert UnitMedia.objects.filter(unit=root, url=PHOTO).exists()


@pytest.mark.parametrize("bathroom", ["Attached", "Shared"])
def test_configuration_bathroom_matches_legacy_category_schema(bathroom):
    schema = {
        "type": "object",
        "properties": {
            "bathroom": {"enum": ["Attached bathroom", "Shared bathroom"]},
        },
    }
    attributes = {"bathroom": bathroom}
    services._validate_against(schema, attributes, label="room details")
    assert attributes == {"bathroom": bathroom}
    with pytest.raises(StayStateError):
        services._validate_against(schema, {"bathroom": "Invalid"}, label="room details")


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
    publish_live(prop=prop, host=world["host"])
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
            room=room, host=world["host"], changes={"number": "renamed", "floor": "F" * 61}
        )
    room.refresh_from_db()
    assert room.number == "101"


@pytest.mark.django_db
def test_a_rooms_new_floor_joins_the_property_floors(world, inventory):
    prop, root = inventory
    room = root.rooms.get()
    before = list(Property.objects.get(id=prop.id).managed_floors)

    update_room_details(room=room, host=world["host"], changes={"floor": "  Terrace "})
    room.refresh_from_db()
    assert room.floor == "Terrace"
    assert Property.objects.get(id=prop.id).managed_floors == [*before, "Terrace"]

    # A floor already listed keeps its spelling and is not added twice.
    update_room_details(room=room, host=world["host"], changes={"floor": "terrace"})
    room.refresh_from_db()
    assert room.floor == "Terrace"
    assert Property.objects.get(id=prop.id).managed_floors == [*before, "Terrace"]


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


@pytest.mark.parametrize("bathroom", ["Attached bathroom", "Shared bathroom"])
def test_configuration_accepts_legacy_bathroom_spelling(bathroom):
    validate_configuration({"bathroom": bathroom})
    with pytest.raises(StayStateError):
        validate_configuration({"bathroom": "Private bathroom"})


def _ac_configuration(world, prop, root, *, rate=1_050_000, quantity=0):
    return create_unit(
        prop=prop,
        host=world["host"],
        name=root.name,
        room_type_id=root.id,
        configuration_name="AC",
        attributes={"ac": "AC"},
        nightly_rate_paise=rate,
        quantity=quantity,
        image_urls=[PHOTO],
    )


@pytest.mark.django_db
def test_room_moves_to_another_configuration_of_its_type(world, inventory):
    prop, root = inventory
    ac = _ac_configuration(world, prop, root)
    room = root.rooms.get(number="101")
    moved = update_room_details(room=room, host=world["host"], changes={"unit_id": ac.id})
    assert moved.unit_id == ac.id
    assert moved.look.unit_id == ac.id
    assert moved.number == "101" and moved.floor == "Ground floor"
    root.refresh_from_db()
    ac.refresh_from_db()
    assert (root.quantity, root.is_active) == (0, False)
    assert (ac.quantity, ac.is_active) == (1, True)
    assert moved.spaces.exists()


@pytest.mark.django_db
def test_room_cannot_move_while_booked_or_to_another_room_type(world, inventory):
    prop, root = inventory
    ac = _ac_configuration(world, prop, root)
    other_type = create_unit(
        prop=prop,
        host=world["host"],
        name="Double Room",
        configuration_name="Standard",
        nightly_rate_paise=900_000,
        quantity=0,
        image_urls=[PHOTO],
    )
    room = root.rooms.get(number="101")
    with pytest.raises(StayStateError) as other:
        update_room_details(room=room, host=world["host"], changes={"unit_id": other_type.id})
    assert other.value.code == "room_type_invalid"
    services.mark_room_booked(
        room=room,
        host=world["host"],
        check_in=timezone.localdate(),
        check_out=None,
        occupant_name="Guest",
        guest_phone="9876543210",
    )
    with pytest.raises(StayStateError) as booked:
        update_room_details(room=room, host=world["host"], changes={"unit_id": ac.id})
    assert booked.value.code == "room_booked"
    room.refresh_from_db()
    assert room.unit_id == root.id


@pytest.mark.django_db
def test_confirming_into_another_configuration_requotes_and_checks_guests(world, inventory):
    prop, root = inventory
    ac = _ac_configuration(world, prop, root)
    ac_room = add_room(unit=ac, host=world["host"], number="201", floor="1st floor")
    publish_live(prop=prop, host=world["host"])
    guest = get_user_model().objects.create(phone_number="+919944440321", full_name="Guest")
    enquiry = services.create_enquiry(
        customer=guest,
        property_id=prop.id,
        check_in=timezone.localdate() + timedelta(days=2),
        length=2,
        unit_id=root.id,
    )
    assert enquiry.total_quote_paise == 2 * 850_000
    enquiry.guest_count = 2
    enquiry.save(update_fields=("guest_count",))
    with pytest.raises(StayStateError) as crowded:
        services.confirm_enquiry(enquiry=enquiry, host=world["host"], room_id=ac_room.id)
    assert crowded.value.code == "too_many_guests"
    enquiry.guest_count = 1
    enquiry.save(update_fields=("guest_count",))
    confirmed = services.confirm_enquiry(enquiry=enquiry, host=world["host"], room_id=ac_room.id)
    assert confirmed.unit_id == ac.id
    assert confirmed.total_quote_paise == 2 * 1_050_000
    assert confirmed.look_id == ac_room.look_id


@pytest.mark.django_db
def test_per_bed_pricing_needs_a_bed_for_every_guest(world, inventory, monkeypatch):
    prop, _root = inventory
    with pytest.raises(StayStateError) as mixed:
        create_unit(
            prop=prop,
            host=world["host"],
            name="Family room",
            nightly_rate_paise=900_000,
            sharing_count=1,
            max_guests=3,
            price_basis="PER_BED",
            quantity=0,
        )
    assert mixed.value.code == "price_basis_invalid"
    monkeypatch.setattr(services, "room_style_for_property", lambda _prop: "PRIVATE")
    with pytest.raises(StayStateError) as private:
        create_unit(
            prop=prop,
            host=world["host"],
            name="Suite",
            nightly_rate_paise=900_000,
            price_basis="PER_BED",
            quantity=0,
        )
    assert private.value.code == "price_basis_invalid"


@pytest.mark.django_db
def test_lowering_capacity_is_blocked_by_booked_rooms_and_open_enquiries(world, inventory):
    prop, _root = inventory
    triple = create_unit(
        prop=prop,
        host=world["host"],
        name="Triple Sharing",
        nightly_rate_paise=500_000,
        sharing_count=3,
        price_basis="PER_BED",
        room_numbers=["301"],
        room_floors=["Ground"],
        image_urls=[PHOTO],
    )
    room = triple.rooms.get(number="301")
    services.mark_room_booked(
        room=room,
        host=world["host"],
        check_in=timezone.localdate(),
        check_out=None,
        occupant_name="Guest",
        guest_phone="9876543210",
    )
    with pytest.raises(StayStateError) as booked:
        update_unit(unit=triple, host=world["host"], sharing_count=2, max_guests=2)
    assert booked.value.code == "capacity_has_bookings"
    update_unit(unit=triple, host=world["host"], sharing_count=4, max_guests=4)
    triple.refresh_from_db()
    assert (triple.sharing_count, triple.max_guests) == (4, 4)


@pytest.mark.django_db
def test_older_per_bed_room_can_still_be_edited_as_it_is(world, inventory):
    prop, _root = inventory
    family = create_unit(
        prop=prop,
        host=world["host"],
        name="Family room",
        nightly_rate_paise=900_000,
        max_guests=3,
        quantity=0,
    )
    # A room saved before the rule: per bed, with fewer beds than guests.
    Unit.objects.filter(id=family.id).update(price_basis="PER_BED")
    family.refresh_from_db()
    edited = update_unit(
        unit=family, host=world["host"], nightly_rate_paise=950_000, price_basis="PER_BED"
    )
    assert edited.nightly_rate_paise == 950_000
    update_unit(unit=family, host=world["host"], price_basis="PER_ROOM")
    with pytest.raises(StayStateError) as again:
        update_unit(unit=family, host=world["host"], price_basis="PER_BED")
    assert again.value.code == "price_basis_invalid"


@pytest.mark.django_db
def test_confirming_into_the_room_type_asked_about_keeps_its_estimate(world, inventory):
    prop, root = inventory
    publish_live(prop=prop, host=world["host"])
    guest = get_user_model().objects.create(phone_number="+919944440322", full_name="Guest")
    enquiry = services.create_enquiry(
        customer=guest,
        property_id=prop.id,
        check_in=timezone.localdate() + timedelta(days=2),
        length=2,
        unit_id=root.id,
    )
    # Asked for before the capacity guard existed: more guests than the room type's limit.
    enquiry.guest_count = 2
    enquiry.save(update_fields=("guest_count",))
    confirmed = services.confirm_enquiry(
        enquiry=enquiry, host=world["host"], room_id=root.rooms.get().id
    )
    assert confirmed.status == confirmed.Status.CONFIRMED
    assert confirmed.total_quote_paise == 2 * 850_000


@pytest.mark.django_db
def test_removing_a_room_removes_its_priced_spaces_too(world, inventory):
    """Regression: a room with derived spaces used to fail with a protected-key error."""
    _prop, root = inventory
    extra = add_room(unit=root, host=world["host"], number="102", floor="Ground")
    assert StaySpace.objects.filter(room=extra).exists()

    delete_room(room=extra, host=world["host"])

    assert not Room.objects.filter(id=extra.id).exists()
    assert not StaySpace.objects.filter(room_id=extra.id).exists()
    assert Room.objects.filter(unit=root).count() == 1


@pytest.mark.django_db
def test_a_room_can_move_again_once_its_booking_is_cancelled(world, inventory):
    from apps.stay.bookings import cancel  # noqa: PLC0415
    from apps.stay.inventory import active_holds  # noqa: PLC0415

    prop, root = inventory
    ac = _ac_configuration(world, prop, root)
    room = root.rooms.get(number="101")
    services.mark_room_booked(
        room=room,
        host=world["host"],
        check_in=timezone.localdate() + timedelta(days=10),
        check_out=None,
        occupant_name="Future guest",
        guest_phone="9876543210",
    )
    # A booking that starts later still holds the room.
    with pytest.raises(StayStateError) as booked:
        update_room_details(room=room, host=world["host"], changes={"unit_id": ac.id})
    assert booked.value.code == "room_booked"

    cancel(
        hold=active_holds(room=room).get(), actor=world["host"].user, reason="Guest changed plans"
    )

    moved = update_room_details(room=room, host=world["host"], changes={"unit_id": ac.id})
    assert moved.unit_id == ac.id

"""The guest's Stays filters: floor, room sharing "4+" and who the listing is for."""

# `world` is a fixture shared from the audit tests; pytest passes it in by name.
# ruff: noqa: F811

import pytest
from rest_framework.test import APIClient

from apps.stay.models import Property, Room
from apps.stay.services import public_properties
from tests.stay.test_partner_flow_audit_fixes import _ids, _live, world  # noqa: F401


def _on_floor(prop: Property, floor: str) -> Property:
    Room.objects.filter(property=prop).update(floor=floor)
    return prop


def _fields(prop: Property, **fields: object) -> Property:
    Property.objects.filter(id=prop.id).update(structured_fields=fields)
    return prop


@pytest.mark.django_db
def test_floor_matches_the_names_hosts_give_their_floors(world):
    ground = _on_floor(_live(world, title="Ground"), "Ground floor")
    first = _on_floor(_live(world, title="First"), "1st floor")
    tenth = _on_floor(_live(world, title="Tenth"), "10th floor")
    fourth = _on_floor(_live(world, title="Fourth"), "4")
    unnamed = _live(world, title="No floor")

    assert _ids(public_properties(floor="ground")) & {ground.id, first.id} == {ground.id}
    found_first = _ids(public_properties(floor="1"))
    assert first.id in found_first
    assert tenth.id not in found_first  # "10th" is not "1st".
    assert _ids(public_properties(floor="4plus")) >= {tenth.id, fourth.id}
    assert first.id not in _ids(public_properties(floor="4plus"))
    # A listing whose rooms name no floor is not shown for a floor, but is without one.
    assert unnamed.id not in _ids(public_properties(floor="ground"))
    assert unnamed.id in _ids(public_properties())
    # An unknown floor choice filters nothing.
    assert unnamed.id in _ids(public_properties(floor="roof"))


@pytest.mark.django_db
def test_the_floor_and_available_now_must_be_the_same_room(world):
    prop = _live(world, title="Two floors")
    room = Room.objects.filter(property=prop).first()
    Room.objects.filter(id=room.id).update(floor="2nd floor", status=Room.Status.BOOKED)

    assert prop.id in _ids(public_properties(floor="2"))
    assert prop.id not in _ids(public_properties(floor="2", available_now=True))


@pytest.mark.django_db
def test_four_sharing_means_four_or_more(world):
    four = _live(world, title="Four", sharing_count=4)
    six = _live(world, title="Six", sharing_count=6)
    three = _live(world, title="Three", sharing_count=3)

    found = _ids(public_properties(sharing_count=4))
    assert {four.id, six.id} <= found
    assert three.id not in found
    assert _ids(public_properties(sharing_count=3)) & {three.id, four.id} == {three.id}


@pytest.mark.django_db
def test_for_reads_a_pgs_own_gender_and_occupant_answers(world):
    gents = _fields(_live(world, title="Gents"), gender="Gents", occupant="Students")
    ladies = _fields(
        _live(world, title="Ladies"), gender="Ladies", occupant="Working professionals"
    )
    unisex = _fields(_live(world, title="Unisex"), gender="Unisex")
    family_flat = _fields(_live(world, title="Family flat"), tenant_preference="FAMILY")
    says_nothing = _live(world, title="Open")

    men = _ids(public_properties(tenant_preference="BACHELOR_MALE"))
    assert {gents.id, unisex.id, says_nothing.id} <= men
    assert ladies.id not in men
    assert family_flat.id not in men

    women = _ids(public_properties(tenant_preference="BACHELOR_FEMALE"))
    assert {ladies.id, unisex.id, says_nothing.id} <= women
    assert gents.id not in women

    students = _ids(public_properties(tenant_preference="STUDENT"))
    assert {gents.id, unisex.id, says_nothing.id} <= students
    assert ladies.id not in students
    assert family_flat.id not in students

    working = _ids(public_properties(tenant_preference="WORKING_PROFESSIONAL"))
    assert {ladies.id, unisex.id, says_nothing.id} <= working
    assert gents.id not in working

    families = _ids(public_properties(tenant_preference="FAMILY"))
    assert {family_flat.id, says_nothing.id} <= families
    assert not families & {gents.id, ladies.id, unisex.id}


@pytest.mark.django_db
def test_a_bachelor_listing_takes_students(world):
    single_men = _fields(_live(world, title="Men only"), tenant_preference="BACHELOR_MALE")
    professionals = _fields(_live(world, title="Pros"), tenant_preference="WORKING_PROFESSIONAL")

    students = _ids(public_properties(tenant_preference="STUDENT"))

    assert single_men.id in students
    assert professionals.id not in students


@pytest.mark.django_db
def test_the_browse_endpoint_takes_floor_and_student(world):
    prop = _fields(_on_floor(_live(world, title="Endpoint"), "3rd floor"), occupant="Students")
    other = _on_floor(_live(world, title="Elsewhere"), "1st floor")

    response = APIClient().get(
        "/api/v1/stays", {"floor": "3", "tenant_preference": "STUDENT", "sharing_count": 1}
    )

    assert response.status_code == 200
    ids = {row["id"] for row in response.json()}
    assert str(prop.id) in ids
    assert str(other.id) not in ids

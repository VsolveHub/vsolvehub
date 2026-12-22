"""The guest's Stays filters: floor, room sharing "4+" and who the listing is for."""

# `world` is a fixture shared from the audit tests; pytest passes it in by name.
# ruff: noqa: F811

import pytest
from rest_framework.test import APIClient

from apps.stay.models import Property, Room
from apps.stay.services import (
    StayStateError,
    create_unit,
    house_rule_rows,
    property_highlights,
    public_properties,
    split_stay_schema,
    update_property_ad,
)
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


@pytest.mark.django_db
def test_without_ac_without_food_and_a_shared_bathroom(world):
    cool = _live(world, title="Cool", attributes={"ac": "AC", "bathroom": "Attached"})
    plain = _live(world, title="Plain", attributes={"ac": "Non AC", "bathroom": "Shared bathroom"})
    building_says = _fields(_live(world, title="Building"), ac="Non AC", food="Without food")
    meals = _fields(_live(world, title="Meals"), food="Food included")

    no_ac = _ids(public_properties(has_ac=False))
    assert {plain.id, building_says.id} <= no_ac
    assert cool.id not in no_ac
    assert _ids(public_properties(has_ac=True)) & {cool.id, plain.id} == {cool.id}

    no_food = _ids(public_properties(food_included=False))
    assert building_says.id in no_food
    assert meals.id not in no_food

    shared = _ids(public_properties(attached_bathroom=False))
    assert plain.id in shared  # The older spelling "Shared bathroom" counts.
    assert cool.id not in shared
    assert cool.id in _ids(public_properties(attached_bathroom=True))


@pytest.mark.django_db
def test_house_rules_keep_only_listings_that_said_so(world):
    relaxed = _fields(
        _live(world, title="Relaxed"),
        curfew=False,
        visitors=True,
        smoking=True,
        pets=True,
        alcohol=True,
        security_guard=True,
    )
    strict = _fields(
        _live(world, title="Strict"),
        curfew=True,
        visitors=False,
        smoking=False,
        pets=False,
        alcohol=False,
        security_guard=False,
    )
    unanswered = _live(world, title="Unanswered")

    for rule in ("no_curfew", "visitors", "smoking", "pets", "alcohol", "security_guard"):
        found = _ids(public_properties(rules=(rule,)))
        assert relaxed.id in found, rule
        assert strict.id not in found, rule
        assert unanswered.id not in found, rule
    assert relaxed.id in _ids(public_properties(rules=("pets", "no_curfew")))
    # An unknown rule is ignored.
    assert unanswered.id in _ids(public_properties(rules=("parties",)))


@pytest.mark.django_db
def test_stay_length_keeps_listings_whose_minimum_stay_fits(world):
    def minimum(prop, count):
        Property.objects.filter(id=prop.id).update(min_stay_nights=count)
        return prop

    one_night = minimum(_live(world, title="One night"), 1)
    five_nights = minimum(_live(world, title="Five nights"), 5)
    forty_nights = minimum(_live(world, title="Forty nights"), 40)
    monthly = _live(world, title="Monthly", prices=[{"period": "MONTH", "amount_paise": 900000}])
    two_months = minimum(
        _live(world, title="Two months", prices=[{"period": "MONTH", "amount_paise": 900000}]), 2
    )

    def found(length):
        return _ids(public_properties(stay_length=length))

    assert found("DAY") & {one_night.id, five_nights.id, monthly.id} == {one_night.id}
    assert found("WEEK") & {one_night.id, five_nights.id, forty_nights.id, monthly.id} == {
        one_night.id,
        five_nights.id,
    }
    # A monthly PG's minimum of 1 is one month.
    assert found("MONTH") >= {one_night.id, five_nights.id, monthly.id}
    assert not found("MONTH") & {forty_nights.id, two_months.id}
    assert found("LONG") >= {one_night.id, forty_nights.id, monthly.id, two_months.id}


@pytest.mark.django_db
def test_radius_keeps_only_listings_that_close(world):
    near = _live(world, title="Near")
    far = _live(world, title="Far")
    # Madhapur, and about 10 km north.
    Property.objects.filter(id=near.id).update(latitude="17.4486", longitude="78.3908")
    Property.objects.filter(id=far.id).update(latitude="17.5386", longitude="78.3908")
    here = (17.4486, 78.3908)

    assert {near.id, far.id} <= _ids(public_properties(near=here))
    assert _ids(public_properties(near=here, radius_km=5)) & {near.id, far.id} == {near.id}
    assert {near.id, far.id} <= _ids(public_properties(near=here, radius_km=15))
    # Never wider than the usual 25 km, never under 1 km.
    assert near.id in _ids(public_properties(near=here, radius_km=0))


@pytest.mark.django_db
def test_hosts_must_answer_rules_yes_or_no_and_guests_see_them(world):

    prop = _live(world, title="Rules")
    with pytest.raises(StayStateError):
        update_property_ad(prop=prop, host=world["host"], structured_fields={"smoking": "maybe"})

    rows = house_rule_rows({"curfew": False, "smoking": False, "security_guard": True}, {})
    assert {"label": "Security guard", "value": "Yes"} in rows
    assert {"label": "Curfew", "value": "No curfew"} in rows
    assert {"label": "Smoking", "value": "Not allowed"} in rows


@pytest.mark.django_db
def test_the_browse_endpoint_takes_the_new_filters(world):
    prop = _fields(
        _live(world, title="Endpoint rules", attributes={"ac": "Non AC"}),
        pets=True,
    )

    response = APIClient().get(
        "/api/v1/stays",
        {"ac": "false", "rules": "pets", "stay_length": "WEEK", "attached_bathroom": "false"},
    )
    assert response.status_code == 200
    # The room says nothing about its bathroom, so "shared bathroom" leaves it out.
    assert str(prop.id) not in {row["id"] for row in response.json()}

    response = APIClient().get(
        "/api/v1/stays", {"ac": "false", "rules": "pets", "stay_length": "WEEK"}
    )
    assert str(prop.id) in {row["id"] for row in response.json()}


@pytest.mark.django_db
def test_a_save_that_leaves_out_house_rules_keeps_them(world):
    prop = _live(world, title="Keeps rules")
    update_property_ad(
        prop=prop, host=world["host"], structured_fields={"pets": True, "wifi": True}
    )

    update_property_ad(prop=prop, host=world["host"], structured_fields={"wifi": False})

    prop.refresh_from_db()
    assert prop.structured_fields["pets"] is True
    assert prop.structured_fields["wifi"] is False


@pytest.mark.django_db
def test_stay_length_follows_the_stays_a_host_accepts(world):
    hotel = _fields(_live(world, title="Hotel short stays"), accepted_stays=["DAY", "WEEK"])
    pg = _fields(
        _live(world, title="PG long stays", prices=[{"period": "MONTH", "amount_paise": 900000}]),
        accepted_stays=["MONTH", "LONG"],
    )
    unanswered = _live(world, title="Not answered yet")

    def found(length):
        return _ids(public_properties(stay_length=length)) & {hotel.id, pg.id, unanswered.id}

    # The hotel turns away monthly guests even though its 1-night minimum would fit.
    assert found("DAY") == {hotel.id, unanswered.id}
    assert found("WEEK") == {hotel.id, unanswered.id}
    assert found("MONTH") == {pg.id, unanswered.id}
    assert found("LONG") == {pg.id, unanswered.id}


@pytest.mark.django_db
def test_accepted_stays_are_checked_kept_and_shown(world):
    prop = _live(world, title="Accepts")
    for bad in ([], ["DAY", "DAY"], ["YEAR"], "DAY"):
        with pytest.raises(StayStateError) as caught:
            update_property_ad(
                prop=prop, host=world["host"], structured_fields={"accepted_stays": bad}
            )
        assert caught.value.code == "accepted_stays_invalid"

    update_property_ad(
        prop=prop, host=world["host"], structured_fields={"accepted_stays": ["WEEK", "DAY"]}
    )
    update_property_ad(prop=prop, host=world["host"], structured_fields={"wifi": True})

    prop.refresh_from_db()
    assert prop.structured_fields["accepted_stays"] == ["WEEK", "DAY"]
    rows = property_highlights(prop, {})
    assert {"label": "Stays accepted", "value": "Daily, Weekly"} in rows


@pytest.mark.django_db
def test_furnishing_is_asked_per_room_and_the_room_answer_counts(world):
    apartment = {
        "type": "object",
        "required": ["layout", "furnishing"],
        "properties": {
            "furnishing": {"type": "string", "enum": ["Fully furnished", "Unfurnished"]},
            "parking": {"type": "boolean"},
        },
    }
    place, room, _names = split_stay_schema(apartment)
    # The place page no longer asks it, nor requires it.
    assert "furnishing" not in place["properties"]
    # Layout is a room question already (a building has 1 BHK and 2 BHK flats).
    assert place["required"] == []
    assert room == {}

    # One building, one furnished and one unfurnished flat type.
    flat = _live(world, title="Mixed flats", attributes={"furnishing": "Unfurnished"})
    create_unit(
        prop=flat,
        host=world["host"],
        name="2 BHK",
        nightly_rate_paise=200000,
        attributes={"furnishing": "Furnished"},
    )
    Property.objects.filter(id=flat.id).update(structured_fields={"furnishing": "Unfurnished"})

    assert flat.id in _ids(public_properties(furnishing="furnished"))
    assert flat.id in _ids(public_properties(furnishing="unfurnished"))

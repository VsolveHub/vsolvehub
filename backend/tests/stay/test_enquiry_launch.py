"""Owner's enquiry + visits launch: pricing, physical inventory and first-listing review."""

import importlib
from datetime import time, timedelta
from types import SimpleNamespace

import pytest
from django.apps import apps
from django.contrib.auth import get_user_model
from django.db import connection
from django.utils import timezone

from apps.identity.models import Role, UserRole
from apps.stay import bookings, platform, services
from apps.stay.models import StayInventoryHold, StaySubscriptionPlan, StayVisit
from apps.stay.payment_policy import stay_payments_enabled
from apps.stay.room_management import add_rooms, set_floors, starting_price
from apps.stay.serializers import (
    CreateUnitSerializer,
    PartnerPropertySerializer,
    PropertySerializer,
    PropertySummarySerializer,
    UpdatePropertySerializer,
)
from apps.stay.services import StayStateError
from apps.stay.visits import cancel_visit
from tests.helpers import force_role_client
from tests.stay.test_publish_review_rules import _partner_client, _property

pytestmark = pytest.mark.django_db
PRICES = [{"period": "HOUR", "amount_paise": 100_000}, {"period": "MONTH", "amount_paise": 650_000}]


@pytest.fixture
def inventory(world):
    prop = _property(world, "enquiry", with_room=False)
    prop = set_floors(prop=prop, host=world["host"], floors=["Ground", "First"])
    unit = services.create_unit(
        prop=prop,
        host=world["host"],
        name="Twin",
        quantity=0,
        prices=PRICES,
        price_basis="PER_BED",
        sharing_count=2,
        max_guests=2,
        deposit_paise=900_000,
        custom_features=[" Desk ", "desk", "Balcony"],
    )
    return prop, unit


def _open(world, prop, unit):
    add_rooms(unit=unit, host=world["host"], floor="Ground", numbers=["101"])
    services.submit_property(prop=prop, host=world["host"])
    services.moderate_property(prop=prop, actor=world["ops"], action="APPROVE", reason="Checked")
    prop.refresh_from_db()


def test_ordered_prices_are_authoritative_and_type_starts_without_rooms(world, inventory):
    _, unit = inventory
    assert unit.prices == PRICES
    assert unit.nightly_rate_paise == 100_000
    assert unit.custom_features == ["Desk", "Balcony"]
    assert unit.quantity == 0 and not unit.rooms.exists()
    assert not unit.is_active
    data = _partner_client(world["host_user"]).get(
        f"/api/v1/partner/stays/properties/{unit.property_id}/units"
    )
    assert data.status_code == 200
    assert data.data[0]["prices"] == PRICES


@pytest.mark.parametrize(
    "prices",
    [
        [],
        PRICES * 3,
        [{"period": "YEAR", "amount_paise": 1}],
        [{"period": "DAY", "amount_paise": 0}],
        [PRICES[0], PRICES[0]],
    ],
)
def test_bad_prices_are_refused(prices):
    serializer = CreateUnitSerializer(
        data={"name": "Twin", "prices": prices, "price_basis": "PER_BED"}
    )
    assert not serializer.is_valid()
    assert "prices" in serializer.errors


def test_bulk_rooms_create_beds_and_derived_rates(world, inventory):
    prop, unit = inventory
    client = _partner_client(world["host_user"])
    result = client.post(
        f"/api/v1/partner/stays/units/{unit.id}/rooms",
        {"floor": "Ground", "numbers": ["101", "102"]},
        format="json",
    )
    assert result.status_code == 201
    assert [room["space_count"] for room in result.data] == [2, 2]
    assert prop.rooms.count() == 2
    for room in prop.rooms.all():
        assert list(room.spaces.order_by("label").values_list("label", flat=True)) == [
            "Bed 1",
            "Bed 2",
        ]
        assert all(
            space.rates == {"HOUR": 100_000, "MONTH": 650_000} for space in room.spaces.all()
        )


def test_duplicate_numbers_list_all_duplicates_and_create_nothing(world, inventory):
    prop, unit = inventory
    add_rooms(unit=unit, host=world["host"], floor="Ground", numbers=["101"])
    result = _partner_client(world["host_user"]).post(
        f"/api/v1/partner/stays/units/{unit.id}/rooms/bulk",
        {"floor": "Ground", "numbers": ["101", "102", "102"]},
        format="json",
    )
    assert result.status_code == 400
    assert result.data["error"]["code"] == "room_number_taken"
    assert result.data["error"]["details"]["duplicates"] == ["101", "102"]
    assert prop.rooms.count() == 1


@pytest.mark.parametrize("numbers", [[], [str(i) for i in range(51)]])
def test_bulk_room_limits(world, inventory, numbers):
    _, unit = inventory
    result = _partner_client(world["host_user"]).post(
        f"/api/v1/partner/stays/units/{unit.id}/rooms",
        {"floor": "Ground", "numbers": numbers},
        format="json",
    )
    assert result.status_code == 400
    assert not unit.rooms.exists()


def test_whole_room_has_no_repeated_label_and_edits_sync_rates(world, inventory):
    _, unit = inventory
    unit = services.update_unit(unit=unit, host=world["host"], price_basis="PER_ROOM")
    room = add_rooms(unit=unit, host=world["host"], floor="Ground", numbers=["G-101"])[0]
    assert room.spaces.get().label == ""
    updated = [{"period": "WEEK", "amount_paise": 250_000}, PRICES[0]]
    services.update_unit(unit=unit, host=world["host"], prices=updated, deposit_paise=None)
    room.refresh_from_db()
    unit.refresh_from_db()
    assert room.spaces.get().rates == {"WEEK": 250_000, "HOUR": 100_000}
    assert unit.nightly_rate_paise == 250_000
    assert unit.deposit_paise is None


def test_other_http_room_creation_paths_refuse(world, inventory):
    prop, unit = inventory
    client = _partner_client(world["host_user"])
    request = {
        "name": "Other",
        "prices": PRICES,
        "price_basis": "PER_ROOM",
        "room_numbers": ["201"],
    }
    assert (
        client.post(
            f"/api/v1/partner/stays/properties/{prop.id}/units", request, format="json"
        ).status_code
        == 400
    )
    assert (
        client.patch(
            f"/api/v1/partner/stays/units/{unit.id}", {"quantity": 2}, format="json"
        ).status_code
        == 400
    )
    with pytest.raises(StayStateError) as exc:
        platform.add_inventory(prop=prop, host=world["host"], data={})
    assert exc.value.code == "rooms_use_unit_endpoint"
    assert not prop.rooms.exists()


def test_floor_removal_reports_floor_and_count(world, inventory):
    prop, unit = inventory
    add_rooms(unit=unit, host=world["host"], floor="Ground", numbers=["101", "102"])
    client = _partner_client(world["host_user"])
    result = client.put(
        f"/api/v1/partner/stays/properties/{prop.id}/floors", {"floors": ["First"]}, format="json"
    )
    assert result.status_code == 400
    assert result.data["error"]["code"] == "floor_has_rooms"
    assert result.data["error"]["details"] == {"floor": "Ground floor", "room_count": 2}
    assert (
        client.put(
            f"/api/v1/partner/stays/properties/{prop.id}/floors",
            {"floors": ["Ground"]},
            format="json",
        ).status_code
        == 200
    )


def test_custom_amenities_trim_dedupe_and_appear_publicly(world, inventory):
    prop, unit = inventory
    serializer = UpdatePropertySerializer(
        data={"custom_amenities": [" Rooftop ", "rooftop", "Study hall"]}
    )
    assert serializer.is_valid(), serializer.errors
    prop = services.update_property_ad(prop=prop, host=world["host"], **serializer.validated_data)
    _open(world, prop, unit)
    for cls in (PartnerPropertySerializer, PropertySerializer, PropertySummarySerializer):
        assert cls(prop).data["custom_amenities"] == ["Rooftop", "Study hall"]


@pytest.mark.parametrize("values", [["x"], ["x" * 31], [f"Amenity {i}" for i in range(16)]])
def test_custom_amenity_limits(values):
    assert not UpdatePropertySerializer(data={"custom_amenities": values}).is_valid()


def test_first_listing_review_then_trusted_host_and_live_edits(world, inventory):
    prop, unit = inventory
    prop.structured_fields = {"stay_platform": {"enabled": False}}
    prop.save(update_fields=("structured_fields",))
    # Existing paid tiers must not block the enquiry launch.
    StaySubscriptionPlan.objects.create(code="old", name="Old", price_paise=100, max_properties=1)
    add_rooms(unit=unit, host=world["host"], floor="Ground", numbers=["101"])
    assert services.submit_property(prop=prop, host=world["host"]).moderation_status == "PENDING"
    services.moderate_property(prop=prop, actor=world["ops"], action="APPROVE", reason="Checked")
    world["host"].refresh_from_db()
    assert world["host"].paid_stays_trusted_at
    prop = services.update_property_ad(prop=prop, host=world["host"], title="Updated")
    assert prop.moderation_status == "APPROVED"
    second = _property(world, "enquiry", title="Second")
    assert services.submit_property(prop=second, host=world["host"]).moderation_status == "APPROVED"


def test_rejected_listing_resubmits_for_review_even_for_trusted_host(world, inventory):
    prop, unit = inventory
    _open(world, prop, unit)
    services.moderate_property(prop=prop, actor=world["ops"], action="REJECT", reason="Fix photos")
    assert prop.moderation_reason == "Fix photos"
    assert services.submit_property(prop=prop, host=world["host"]).moderation_status == "PENDING"


def test_publish_requires_room_and_photo(world, inventory):
    prop, unit = inventory
    with pytest.raises(StayStateError):
        services.submit_property(prop=prop, host=world["host"])
    add_rooms(unit=unit, host=world["host"], floor="Ground", numbers=["101"])
    prop.media.all().delete()
    with pytest.raises(StayStateError) as exc:
        services.submit_property(prop=prop, host=world["host"])
    assert exc.value.code == "photo_required"


def test_online_booking_stays_closed_even_with_old_enabled_policy(world, inventory, settings):
    prop, unit = inventory
    _open(world, prop, unit)
    settings.STAY_ENQUIRY_ONLY_LAUNCH = True
    settings.STAY_PAID_RESERVATIONS_ENABLED = True
    settings.STAY_SANDBOX_RESERVATIONS_ENABLED = True
    assert not stay_payments_enabled()
    result = _partner_client(world["host_user"]).put(
        f"/api/v1/partner/stays/properties/{prop.id}/booking-policy",
        {"enabled": True, "approval": "INSTANT"},
        format="json",
    )
    assert result.status_code == 400
    assert result.data["error"]["code"] == "stay_paid_reservations_closed"
    prop.structured_fields = {"stay_platform": {"enabled": True}}
    prop.save()
    data = PropertySerializer(prop).data
    assert data["booking_enabled"] is False and data["booking_mode"] == "ENQUIRY"


def test_starting_price_period_priority_filters_and_sort(world, inventory):
    prop, unit = inventory
    _open(world, prop, unit)
    assert starting_price(prop) == {"period": "MONTH", "amount_paise": 650_000}
    second = _property(world, "enquiry", title="Cheaper")
    services.update_unit(
        unit=second.units.get(),
        host=world["host"],
        prices=[{"period": "MONTH", "amount_paise": 600_000}],
    )
    services.submit_property(prop=second, host=world["host"])
    rows = services.public_properties(min_price_paise=625_000, price_period="MONTH")
    assert list(rows.values_list("id", flat=True)) == [prop.id]
    assert list(services.public_properties(sort="price_asc").values_list("id", flat=True)) == [
        second.id,
        prop.id,
    ]
    assert list(services.public_properties(sort="price_desc").values_list("id", flat=True)) == [
        prop.id,
        second.id,
    ]
    assert not services.public_properties(price_period="HOUR").exists()
    for cls in (PropertySerializer, PropertySummarySerializer):
        assert cls(prop).data["starting_price"] == {"period": "MONTH", "amount_paise": 650_000}


@pytest.mark.parametrize("basis,expected", [("PER_BED", 400_000), ("PER_ROOM", 200_000)])
def test_enquiry_prices_selected_period_and_guests(world, inventory, basis, expected):
    prop, unit = inventory
    unit = services.update_unit(unit=unit, host=world["host"], price_basis=basis)
    _open(world, prop, unit)
    guest = get_user_model().objects.create(phone_number="+919944440099", full_name="Guest")
    role, _ = Role.objects.get_or_create(code="customer", defaults={"name": "Customer"})
    UserRole.objects.create(user=guest, role=role)
    client = force_role_client(user=guest, role_code="customer")
    result = client.post(
        "/api/v1/stays/enquire",
        {
            "property_id": str(prop.id),
            "unit_id": str(unit.id),
            "check_in": str(timezone.localdate() + timedelta(days=2)),
            "price_period": "HOUR",
            "stay_length": 2,
            "adults": 1,
            "children": 1,
        },
        format="json",
    )
    assert result.status_code == 201, result.data
    assert result.data["estimate_paise"] == expected
    assert result.data["total_quote_paise"] == expected
    assert result.data["price_period"] == "HOUR" and result.data["stay_length"] == 2
    assert result.data["guest_count"] == 2
    assert result.data["adults"] == result.data["children"] == 1


def test_enquiry_refuses_unoffered_period_and_quote_agrees(world, inventory):
    prop, unit = inventory
    _open(world, prop, unit)
    kwargs = {
        "property_id": prop.id,
        "unit_id": unit.id,
        "check_in": timezone.localdate() + timedelta(days=1),
        "stay_length": 2,
    }
    with pytest.raises(StayStateError) as exc:
        services.calculate_stay_quote(**kwargs, price_period="NIGHT")
    assert exc.value.code == "price_period_not_offered"
    quote = services.calculate_stay_quote(**kwargs, price_period="HOUR", guest_count=2)
    assert quote["total_quote_paise"] == 400_000


def test_subscription_without_plan_is_200_and_lists_the_plans_on_offer(world):
    """A host with no plan still gets the page: no subscription, and every active plan to pick."""
    plan = StaySubscriptionPlan.objects.create(code="old", name="Old", price_paise=100)
    client = _partner_client(world["host_user"])
    result = client.get("/api/v1/partner/stays/subscription")
    assert result.status_code == 200
    assert result.data["subscription"] is None
    offered = {row["id"] for row in result.data["available_plans"]}
    assert str(plan.id) in offered
    assert offered == {
        str(pk)
        for pk in StaySubscriptionPlan.objects.filter(is_active=True).values_list("id", flat=True)
    }


def test_migration_trusts_existing_approved_hosts_and_preserves_hourly_evidence(world, inventory):
    prop, unit = inventory
    _open(world, prop, unit)
    world["host"].paid_stays_trusted_at = None
    world["host"].save()
    migration = importlib.import_module("apps.stay.migrations.0029_enquiry_launch")
    migration.backfill_launch(apps, SimpleNamespace(connection=connection))
    world["host"].refresh_from_db()
    unit.refresh_from_db()
    assert world["host"].paid_stays_trusted_at
    assert {p["period"]: p["amount_paise"] for p in unit.prices} == {
        "HOUR": 100_000,
        "MONTH": 650_000,
    }


def test_unpriced_property_has_no_starting_price(world):
    prop = _property(world, "enquiry", with_room=False)
    assert starting_price(prop) is None


def test_a_booked_short_stay_can_be_reviewed_once_it_is_completed(world, inventory):
    """Booked for dates, the property stays in search; the guest reviews after the stay."""
    prop, unit = inventory
    _open(world, prop, unit)
    guest = get_user_model().objects.create(phone_number="+919944440088", full_name="Review Guest")
    enquiry = services.create_enquiry(
        customer=guest,
        property_id=prop.id,
        unit_id=unit.id,
        check_in=timezone.localdate(),
        price_period="HOUR",
        stay_length=2,
    )
    services.confirm_enquiry(enquiry=enquiry, host=world["host"], room_id=unit.rooms.get().id)
    assert services.public_properties().filter(id=prop.id).exists()
    assert not services.customer_can_review(customer=guest, prop=prop)

    bookings.complete(hold=StayInventoryHold.objects.get(enquiry=enquiry))
    assert services.customer_can_review(customer=guest, prop=prop)
    review = services.create_stay_review(
        customer=guest, property_id=prop.id, rating=4, body="Clean room"
    )
    assert review.rating == 4
    assert not services.customer_can_review(customer=guest, prop=prop)


def test_booking_after_visit_allows_review_after_room_is_released(world, inventory):
    prop, unit = inventory
    _open(world, prop, unit)
    guest = get_user_model().objects.create(phone_number="+919944440087", full_name="Visit Guest")
    visit = StayVisit.objects.create(
        property=prop,
        unit=unit,
        customer=guest,
        visit_date=timezone.localdate(),
        start_time=time(10),
        end_time=time(11),
        status="ACCEPTED",
    )
    assert not services.customer_can_review(customer=guest, prop=prop)
    room = services.mark_room_booked(
        room=unit.rooms.get(),
        host=world["host"],
        visit=visit,
        check_in=timezone.localdate(),
        check_out=timezone.localdate() + timedelta(days=2),
    )
    visit.refresh_from_db()
    assert visit.booked_at is not None
    with pytest.raises(StayStateError) as exc:
        cancel_visit(visit=visit, customer=guest)
    assert exc.value.code == "visit_already_booked"
    services.release_room(room=room, host=world["host"])
    visit.refresh_from_db()
    # Once the stay is over the visit is completed, so there is nothing left to cancel.
    with pytest.raises(StayStateError) as closed:
        cancel_visit(visit=visit, customer=guest)
    assert closed.value.code == "visit_closed"
    assert services.customer_can_review(customer=guest, prop=prop)
    review = services.create_stay_review(customer=guest, property_id=prop.id, rating=5)
    assert review.rating == 5


def test_shared_room_type_edits_keep_configuration_beds_in_sync(world, inventory):
    prop, root = inventory
    configuration = services.create_unit(
        prop=prop,
        host=world["host"],
        name=root.name,
        room_type_id=root.id,
        configuration_name="AC",
        prices=[{"period": "MONTH", "amount_paise": 700_000}],
        price_basis="PER_BED",
        quantity=0,
    )
    room = add_rooms(unit=configuration, host=world["host"], floor="First", numbers=["201"])[0]
    services.update_unit(unit=root, host=world["host"], sharing_count=3, max_guests=3)
    assert room.spaces.count() == 3
    assert all(space.rates == {"MONTH": 700_000} for space in room.spaces.all())

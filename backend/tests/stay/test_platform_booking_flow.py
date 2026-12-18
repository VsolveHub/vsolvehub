"""Room/bed allocation, timestamp overlap, approval and payment regression coverage.

Owner runs this module; no payment network is called by these domain commands.
"""

from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.stay import platform
from apps.stay.models import Property, Room, StayReservation, StaySpace
from apps.stay.serializers import PartnerPropertySerializer
from apps.stay.services import (
    StayStateError,
    add_room,
    cancel_reservation,
    check_out_reservation,
    create_property,
    create_unit,
    update_unit,
)
from tests.stay.test_a9_flow import stay_world  # noqa: F401

PRICES = [
    {"period": "HOUR", "amount_paise": 10000},
    {"period": "NIGHT", "amount_paise": 50000},
    {"period": "MONTH", "amount_paise": 900000},
]


@pytest.fixture
def inventory(stay_world):  # noqa: F811
    host = stay_world["host"]
    host.paid_stays_trusted_at = timezone.now()
    host.save(update_fields=("paid_stays_trusted_at",))
    prop = create_property(
        host=host,
        variant_id=stay_world["variant"].id,
        title="Platform PG",
        location_text="Hyderabad",
    )
    prop.managed_floors = ["1st floor"]
    prop.moderation_status = Property.ModerationStatus.APPROVED
    prop.save()
    unit = create_unit(
        prop=prop,
        host=host,
        name="Double sharing",
        prices=PRICES,
        price_basis="PER_BED",
        sharing_count=2,
        quantity=0,
    )
    add_room(unit=unit, host=host, number="101", floor="1st floor")
    # The room type makes each bed, with the type's prices.
    beds = list(StaySpace.objects.filter(room__unit=unit).order_by("label"))
    platform.configure(
        prop=prop,
        host=host,
        data={
            "enabled": True,
            "approval": "INSTANT",
            "advance_percent": 25,
            "deposit_paise": 200000,
            "minimum_length": 1,
        },
    )
    prop.refresh_from_db()
    return {**stay_world, "prop": prop, "beds": beds}


def request_data(**overrides):
    return {
        "starts_at": timezone.now() + timedelta(days=3),
        "period": "MONTH",
        "length": 1,
        "guest_count": 1,
        "guest_name": "Guest",
        "guest_phone": "+919922220002",
        "request_key": uuid4(),
        **overrides,
    }


def book(world, data, bed=0):
    return platform.reserve(
        customer=world["guest"], prop=world["prop"], space=world["beds"][bed], data=data
    )


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_same_bed_cannot_overlap_but_other_bed_can(inventory):
    data = request_data()
    first = book(inventory, data)
    assert first.payment_attempt.amount_paise == 425000
    assert first.total_paise == 900000
    assert first.deposit_paise == 200000
    with pytest.raises(StayStateError) as refused:
        book(inventory, {**data, "request_key": uuid4()})
    assert refused.value.code == "dates_unavailable"
    assert book(inventory, {**data, "request_key": uuid4()}, bed=1).space_id != first.space_id


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_hourly_checkout_boundary_is_available(inventory):
    data = request_data(period="HOUR", length=2)
    first = book(inventory, data)
    next_booking = book(inventory, {**data, "starts_at": first.ends_at, "request_key": uuid4()})
    assert next_booking.starts_at == first.ends_at


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_request_retry_returns_same_booking_and_payment(inventory):
    data = request_data()
    first = book(inventory, data)
    retry = book(inventory, data)
    assert retry.id == first.id
    assert retry.payment_attempt_id == first.payment_attempt_id
    with pytest.raises(StayStateError):
        book(inventory, {**data, "length": 2})


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_owner_approval_precedes_payment(inventory):
    platform.configure(prop=inventory["prop"], host=inventory["host"], data={"approval": "OWNER"})
    reservation = book(inventory, request_data())
    assert reservation.status == "AWAITING_APPROVAL"
    assert reservation.payment_attempt_id is None
    accepted = platform.approve(reservation=reservation, host=inventory["host"], accept=True)
    assert accepted.status == "PAYMENT_PENDING"
    assert accepted.payment_attempt.amount_paise == 425000


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_decline_and_customer_cancellation_release_inventory(inventory):
    platform.configure(prop=inventory["prop"], host=inventory["host"], data={"approval": "OWNER"})
    data = request_data()
    first = book(inventory, data)
    declined = platform.approve(reservation=first, host=inventory["host"], accept=False)
    assert declined.status == "CANCELLED"
    assert declined.unit_reservation.status == "RELEASED"
    second = book(inventory, {**data, "request_key": uuid4()})
    cancelled = cancel_reservation(reservation=second, customer=inventory["guest"])
    assert cancelled.status == "CANCELLED"


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=False)
def test_closed_payment_gate_creates_no_booking(inventory):
    with pytest.raises(StayStateError) as refused:
        book(inventory, request_data())
    assert refused.value.code == "stay_paid_reservations_closed"
    assert not StayReservation.objects.filter(property=inventory["prop"]).exists()


@pytest.mark.django_db
def test_quote_rejects_capacity_and_unoffered_period(inventory):
    for overrides in ({"guest_count": 2}, {"period": "WEEK"}):
        with pytest.raises(StayStateError):
            platform.quote(
                prop=inventory["prop"], space=inventory["beds"][0], data=request_data(**overrides)
            )


def test_monthly_window_clamps_month_end():
    arrival = timezone.make_aware(datetime(2027, 1, 31, 12))
    departure = platform.booking_window(arrival, "MONTH", 1)
    assert departure.date().isoformat() == "2027-02-28"


@pytest.mark.django_db
def test_rooms_are_not_added_through_the_old_inventory_call(inventory):
    with pytest.raises(StayStateError) as refused:
        platform.add_inventory(prop=inventory["prop"], host=inventory["host"], data={})
    assert refused.value.code == "rooms_use_unit_endpoint"
    assert inventory["prop"].rooms.count() == 1


def test_a_room_gains_beds_when_its_type_does_without_changing_identity(inventory):
    room = inventory["beds"][0].room
    unit = room.unit
    update_unit(unit=unit, host=inventory["host"], sharing_count=3, max_guests=3)
    room.refresh_from_db()
    assert inventory["prop"].rooms.count() == 1
    assert Room.objects.get(unit=unit).id == room.id
    assert StaySpace.objects.filter(room_id=room.id).count() == 3


@pytest.mark.django_db
def test_single_room_inventory_endpoint_is_closed(inventory):
    """Rooms are added inside a priced room type; the old one-room command only points there."""
    with pytest.raises(StayStateError) as refused:
        platform.add_inventory(prop=inventory["prop"], host=inventory["host"], data={})
    assert refused.value.code == "rooms_use_unit_endpoint"
    assert inventory["prop"].rooms.count() == 1


@pytest.mark.django_db
def test_first_online_booking_listing_requires_paid_host_review(inventory):
    host = inventory["host"]
    host.paid_stays_trusted_at = None
    host.save(update_fields=("paid_stays_trusted_at",))
    platform.configure(prop=inventory["prop"], host=host, data={"enabled": False})
    pending = platform.configure(prop=inventory["prop"], host=host, data={"enabled": True})
    assert pending.moderation_status == "PENDING"


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_checkout_releases_only_security_deposit(inventory, monkeypatch):
    reservation = book(inventory, request_data())
    reservation.status = "CHECKED_IN"
    reservation.save(update_fields=("status",))
    reservation.payment_attempt.status = "CAPTURED"
    reservation.payment_attempt.save(update_fields=("status",))
    refunds = []
    monkeypatch.setattr(
        "apps.stay.services._request_automatic_refund", lambda **kwargs: refunds.append(kwargs)
    )
    checked_out = check_out_reservation(reservation=reservation, host=inventory["host"])
    assert checked_out.status == "CHECKED_OUT"
    assert refunds[0]["amount_paise"] == 200000
    assert refunds[0]["reason_code"] == "stay_deposit_released"


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_checkout_records_deduction_and_refunds_residual(inventory, monkeypatch):
    reservation = book(inventory, request_data())
    reservation.status = "CHECKED_IN"
    reservation.save(update_fields=("status",))
    reservation.payment_attempt.status = "CAPTURED"
    reservation.payment_attempt.save(update_fields=("status",))
    refunds = []
    monkeypatch.setattr(
        "apps.stay.services._request_automatic_refund", lambda **kwargs: refunds.append(kwargs)
    )
    with pytest.raises(StayStateError, match="reason"):
        check_out_reservation(
            reservation=reservation, host=inventory["host"], deposit_return_paise=150000
        )
    checked_out = check_out_reservation(
        reservation=reservation,
        host=inventory["host"],
        deposit_return_paise=150000,
        deposit_deduction_reason="Broken chair",
    )
    checked_out.refresh_from_db()
    assert checked_out.deposit_deduction_paise == 50000
    assert checked_out.deposit_deduction_reason == "Broken chair"
    assert refunds[0]["amount_paise"] == 150000


@pytest.mark.django_db
def test_room_price_edit_updates_online_monthly_bed_rates(inventory):
    unit = inventory["beds"][0].room.unit
    update_unit(
        unit=unit,
        host=inventory["host"],
        price_basis="PER_BED",
        prices=[{"period": "MONTH", "amount_paise": 1200000}],
    )
    spaces = StaySpace.objects.filter(room__unit=unit).order_by("label")
    assert [space.label for space in spaces] == ["Bed 1", "Bed 2"]
    assert all(space.rates == {"MONTH": 1200000} for space in spaces)


@pytest.mark.django_db
def test_individual_bed_price_edit_is_refused_and_leaves_both_beds(inventory):
    first, second = inventory["beds"]
    with pytest.raises(StayStateError) as refused:
        platform.update_space(space=first, host=inventory["host"], rates={"MONTH": 1100000})
    assert refused.value.code == "prices_use_unit_endpoint"
    first.refresh_from_db()
    second.refresh_from_db()
    assert first.rates["MONTH"] == second.rates["MONTH"] == 900000


@pytest.mark.django_db
@override_settings(STAY_PAID_RESERVATIONS_ENABLED=True)
def test_search_does_not_remove_property_while_another_bed_is_free(inventory):
    data = request_data()
    book(inventory, data)
    rows = platform.available_properties(Property.objects.filter(id=inventory["prop"].id), data)
    assert rows.exists()
    book(inventory, {**data, "request_key": uuid4()}, bed=1)
    assert not platform.available_properties(
        Property.objects.filter(id=inventory["prop"].id), data
    ).exists()


@pytest.mark.django_db
def test_another_room_of_a_type_joins_it_instead_of_duplicating_it(inventory):
    prop, host = inventory["prop"], inventory["host"]
    unit = prop.units.get()

    add_room(unit=unit, host=host, number="102", floor="1st floor")

    assert prop.units.count() == 1
    assert unit.rooms.count() == 2
    # The new room has the type's beds too.
    assert StaySpace.objects.filter(room__unit=unit).count() == 4
    with pytest.raises(StayStateError):
        add_room(unit=unit, host=host, number="102", floor="1st floor")
    assert prop.rooms.count() == 2


def test_host_view_counts_the_priced_spaces_of_every_room(inventory):
    prop, host = inventory["prop"], inventory["host"]
    add_room(unit=prop.units.get(), host=host, number="105", floor="1st floor")

    units = PartnerPropertySerializer(prop).data["units"]
    counts = {room["number"]: room["space_count"] for unit in units for room in unit["rooms"]}

    # A room type always has a price, so a new room gets its beds at once: nothing is unfinished.
    assert counts == {"101": 2, "105": 2}

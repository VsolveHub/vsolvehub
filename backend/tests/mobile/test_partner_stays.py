"""Partner Expo Stays screens use these responses together after each change."""

from datetime import time, timedelta

import pytest
from django.utils import timezone
from rest_framework import status

from apps.catalog.models import A9VariantConfiguration
from apps.stay.models import Property, StayEnquiry, StayVisit, UnitMedia
from apps.stay.services import create_property, create_unit, first_look
from tests.stay.test_rooms_visits_owner_contact import _client, _live, _room
from tests.stay.test_rooms_visits_owner_contact import world as stays_world  # noqa: F401
from tests.stay.test_stay_subscriptions import (
    GROWTH_TOTAL,
    SLOT_TOTAL,
    _active_slot,
    _captured,
    _pay_growth,
)

ROOT = "/api/v1/partner/stays"


def test_partner_address_is_separate_from_public_area(stays_world):  # noqa: F811
    prop, _ = _live(stays_world)
    client = _client(stays_world["host_user"], "partner")
    response = client.patch(
        f"{ROOT}/properties/{prop.id}",
        {"address": "Door 4, Second floor", "location_text": "Madhapur"},
        format="json",
    )
    assert response.status_code == status.HTTP_200_OK
    saved = client.get(f"{ROOT}/properties").json()[0]
    assert saved["address"] == "Door 4, Second floor"
    assert saved["location_text"] == "Madhapur"


def test_booking_actions_update_the_two_lists_and_room_inventory(stays_world):  # noqa: F811
    prop, unit = _live(stays_world)
    room = _room(unit, "101")
    client = _client(stays_world["host_user"], "partner")
    today = timezone.localdate()
    bookings = f"{ROOT}/bookings"

    def inventory():
        units = client.get(f"{ROOT}/properties").json()[0]["units"]
        return next(r for u in units for r in u["rooms"] if r["number"] == "101")

    def create(start):
        response = client.post(
            bookings,
            {
                "property_id": str(prop.id),
                "room_id": str(room.id),
                "guest_name": "Test guest",
                "guest_phone": "9811112222",
                "note": "Walk-in",
                "bed": None,
                "check_in": str(start),
                "check_out": None,
            },
            format="json",
        )
        assert response.status_code == status.HTTP_201_CREATED
        return response.json()["id"]

    upcoming = create(today + timedelta(days=2))
    assert inventory()["bookings"][0]["id"] == upcoming
    assert client.post(f"{bookings}/{upcoming}/cancel").json()["status"] == "CANCELLED"
    assert inventory()["bookings"] == []
    current = create(today)
    assert inventory()["status"] == "BOOKED"
    assert client.get(bookings, {"tab": "current"}).json()["results"][0]["id"] == current
    for action, days in (("set-move-out", 45), ("extend", 60)):
        end = str(today + timedelta(days=days))
        changed = client.post(f"{bookings}/{current}/{action}", {"check_out": end}, format="json")
        assert changed.json()["check_out"] == end
        assert inventory()["bookings"][0]["check_out"] == end
    assert client.post(f"{bookings}/{current}/complete").json()["status"] == "COMPLETED"
    assert inventory()["status"] == "AVAILABLE"
    assert client.get(bookings, {"tab": "current"}).json()["results"] == []
    past = client.get(bookings, {"tab": "past"}).json()["results"]
    assert {row["id"]: row["status"] for row in past} == {
        upcoming: "CANCELLED",
        current: "COMPLETED",
    }


def test_visit_and_enquiry_become_separate_bed_bookings(stays_world):  # noqa: F811
    prop, _ = _live(stays_world)
    client = _client(stays_world["host_user"], "partner")
    shared = create_unit(
        prop=prop,
        host=stays_world["host"],
        name="Twin",
        nightly_rate_paise=600000,
        sharing_count=2,
        room_numbers=["201"],
    )
    room = _room(shared, "201")
    start = timezone.localdate()
    visit = StayVisit.objects.create(
        property=prop,
        unit=shared,
        customer=stays_world["guest"],
        visit_date=start,
        start_time=time(10),
        end_time=time(11),
        status=StayVisit.Status.ACCEPTED,
    )
    enquiry = StayEnquiry.objects.create(
        property=prop,
        unit=shared,
        customer=stays_world["other_guest"],
        price_period="MONTH",
        check_in=start,
        check_out=start + timedelta(days=30),
    )
    dates = {"check_in": str(start), "check_out": None, "room_id": str(room.id)}
    booked = client.post(
        f"{ROOT}/rooms/{room.id}/book",
        {**dates, "visit_id": str(visit.id), "bed": 1},
        format="json",
    )
    assert booked.status_code == status.HTTP_200_OK
    accepted = client.get(f"{ROOT}/visits", {"status": "ACCEPTED"}).json()["results"]
    assert accepted[0]["id"] == str(visit.id)
    assert accepted[0]["booked_at"]
    confirmed = client.post(
        f"{ROOT}/enquiries/{enquiry.id}/confirm",
        {**dates, "open_ended": True, "bed": 2},
        format="json",
    )
    assert confirmed.status_code == status.HTTP_200_OK
    rows = client.get(f"{ROOT}/bookings", {"tab": "current"}).json()["results"]
    assert {(row["source"], row["bed"], row["check_out"]) for row in rows} == {
        ("VISIT", 1, None),
        ("ENQUIRY", 2, None),
    }
    assert all(row["room_number"] == "201" for row in rows)


@pytest.mark.plan_limits
def test_paid_host_plan_and_featured_slot_match_history(stays_world):  # noqa: F811
    subscription = _pay_growth(stays_world)
    _captured(subscription.payment_attempt)
    prop, _ = _live(stays_world)
    # Growth comes with a slot of its own, so buying another needs a second live property.
    _live(stays_world)
    slot = _active_slot(stays_world)
    _captured(slot.payment_attempt)
    client = _client(stays_world["host_user"], "partner")

    plan = client.get(f"{ROOT}/subscription").json()
    assert plan["subscription"]["plan"]["code"] == "growth"
    assert plan["usage"]["active_properties"] == 2
    assert plan["usage"]["active_rooms"] == 6
    assigned = client.post(
        f"{ROOT}/featured-slots/{slot.id}/assign", {"property_id": str(prop.id)}, format="json"
    )
    assert assigned.status_code == status.HTTP_200_OK
    featured = {row["id"] for row in client.get(f"{ROOT}/properties").json() if row["is_featured"]}
    assert str(prop.id) in featured
    payments = client.get(f"{ROOT}/payments").json()
    assert {row["kind"]: row["amount_paise"] for row in payments} == {
        "PLAN": GROWTH_TOTAL,
        "FEATURED_SLOT": SLOT_TOTAL,
    }
    assert all(row["reference"].startswith("pay_") and row["paid_at"] for row in payments)


def test_nightly_booking_requires_a_departure(stays_world):  # noqa: F811
    A9VariantConfiguration.objects.filter(variant=stays_world["variant"]).update(
        price_period=A9VariantConfiguration.PricePeriod.NIGHT
    )
    prop, unit = _live(stays_world)
    client = _client(stays_world["host_user"], "partner")
    start = timezone.localdate() + timedelta(days=1)
    data = {
        "property_id": str(prop.id),
        "room_id": str(_room(unit, "101").id),
        "guest_name": "Test guest",
        "guest_phone": "9811112222",
        "check_in": str(start),
        "check_out": None,
    }
    invalid = client.post(f"{ROOT}/bookings", data, format="json")
    assert invalid.status_code == status.HTTP_400_BAD_REQUEST
    assert invalid.json()["error"]["code"] == "check_out_required"
    data["check_out"] = str(start + timedelta(days=1))
    created = client.post(f"{ROOT}/bookings", data, format="json")
    assert created.status_code == status.HTTP_201_CREATED
    assert created.json()["check_out"] == data["check_out"]


@pytest.mark.plan_limits
def test_publish_refusals_identify_contact_consent_and_free_room_limit(stays_world):  # noqa: F811
    prop = create_property(
        host=stays_world["host"],
        variant_id=stays_world["variant"].id,
        title="Madhapur PG",
        location_text="Madhapur",
        image_urls=["https://cdn.example.com/cover.jpg"],
    )
    unit = create_unit(
        prop=prop,
        host=stays_world["host"],
        name="Single",
        nightly_rate_paise=600000,
        room_numbers=["101", "102", "103"],
    )
    UnitMedia.objects.create(
        unit=unit, look=first_look(unit), url="https://cdn.example.com/room.jpg"
    )
    client = _client(stays_world["host_user"], "partner")
    path = f"{ROOT}/properties/{prop.id}"
    limited = client.post(f"{path}/publish")
    assert limited.status_code == status.HTTP_400_BAD_REQUEST
    assert limited.json()["error"]["code"] == "plan_room_limit_reached"
    # An owner cannot take the permission back; this is an owner who has not given it yet.
    Property.objects.filter(id=prop.id).update(contact_consent_at=None)
    denied = client.post(f"{path}/publish")
    assert denied.status_code == status.HTTP_400_BAD_REQUEST
    assert denied.json()["error"]["code"] == "contact_consent_required"
    restored = client.post(f"{path}/share-contact").json()
    assert restored["contact_consent_at"]
    assert client.post(f"{path}/publish").json()["error"]["code"] == "plan_room_limit_reached"

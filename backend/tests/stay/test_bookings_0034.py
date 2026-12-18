"""Proposal 0034: dated bookings, the host's booking actions, reviews after a stay, and Ops.

- A booking holds a room (or one bed of a shared room) for move-in to move-out only. The
  move-out day is free for the next guest; a monthly stay may have no move-out yet.
- Enquiry, visit and manual bookings all take rooms through one shared check, backed by
  database exclusion constraints, so two bookings never hold the same room on the same day.
- Booked → Completed, Cancelled or Didn't move in. Cancel only before move-in; Complete and
  Didn't move in from move-in day.
- Hosts cannot enquire, reserve or review their own property, but can add offline guests.
- Reviews: a monthly stay from move-in; a nightly stay once it has ended. Never after a
  cancelled or no-show booking. Ops can hide a review, with a reason, and it stops counting.
- Ops actions need a reason, are audited, and tell the host and guest.
"""

from datetime import timedelta

import pytest
from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from freezegun import freeze_time

from apps.identity.models import AccessAuditEvent
from apps.notifications.models import NotificationIntent
from apps.stay import bookings, inventory, reviews
from apps.stay.models import StayEnquiry, StayInventoryHold, StayManualBooking, StayReview
from apps.stay.services import (
    StayStateError,
    confirm_enquiry,
    create_enquiry,
    create_stay_review,
    create_unit,
    customer_can_review,
)
from tests.stay.test_rooms_visits_owner_contact import _client, _live, _room
from tests.stay.test_rooms_visits_owner_contact import world as rooms_world  # noqa: F401

GUEST_PHONE = "+919811112222"


@pytest.fixture
def world(rooms_world):  # noqa: F811
    """The monthly PG world of the rooms tests: host, two guests, rooms 101 to 103."""
    return rooms_world


def _today():
    return timezone.localdate()


def _manual(world, room, check_in, check_out, *, bed=None, name="Walk-in", phone=GUEST_PHONE):
    return bookings.create_manual_booking(
        prop=room.property,
        host=world["host"],
        guest_name=name,
        guest_phone=phone,
        room_id=room.id,
        bed=bed,
        check_in=check_in,
        check_out=check_out,
    )


def _ops_user():
    from django.contrib.auth import get_user_model  # noqa: PLC0415

    return get_user_model().objects.create(phone_number="+919811119999", full_name="Ops Person")


# --- dates, not days -------------------------------------------------------------------------


@pytest.mark.django_db
def test_a_booking_holds_only_its_dates_and_the_move_out_day_is_free(world):
    _prop, unit = _live(world)
    room = _room(unit, "101")
    start = _today() + timedelta(days=10)
    end = start + timedelta(days=30)
    _manual(world, room, start, end)

    # Before and after the stay the room is free; the move-out day starts the next stay.
    assert inventory.room_conflict(room, check_in=_today(), check_out=start) is None
    assert inventory.room_conflict(room, check_in=end, check_out=end + timedelta(days=5)) is None
    _manual(world, room, end, end + timedelta(days=5), name="Next tenant", phone="+919811113333")

    with pytest.raises(StayStateError) as exc:
        _manual(world, room, start + timedelta(days=3), start + timedelta(days=4), name="Clash")
    assert exc.value.code == "room_dates_taken"


@pytest.mark.django_db
def test_an_open_ended_monthly_stay_blocks_every_later_date_until_a_move_out_is_set(world):
    _prop, unit = _live(world)
    room = _room(unit, "101")
    hold = _manual(world, room, _today(), None)
    far = _today() + timedelta(days=400)

    with pytest.raises(StayStateError):
        _manual(world, room, far, far + timedelta(days=30), name="Later", phone="+919811113333")

    move_out = _today() + timedelta(days=60)
    bookings.extend(hold=hold, check_out=move_out)
    _manual(
        world, room, move_out, move_out + timedelta(days=30), name="Later", phone="+919811113333"
    )


@pytest.mark.django_db
def test_a_shared_room_takes_one_guest_per_bed_or_one_whole_room_booking(world):
    prop, _unit = _live(world)
    shared = create_unit(
        prop=prop,
        host=world["host"],
        name="Double sharing",
        nightly_rate_paise=600000,
        sharing_count=2,
        room_numbers=["201"],
    )
    room = _room(shared, "201")
    start, end = _today() + timedelta(days=2), _today() + timedelta(days=32)

    _manual(world, room, start, end, bed=1, name="Tenant A")
    _manual(world, room, start, end, bed=2, name="Tenant B", phone="+919811113333")

    with pytest.raises(StayStateError):
        _manual(world, room, start, end, bed=1, name="Tenant C", phone="+919811114444")
    with pytest.raises(StayStateError):
        _manual(world, room, start, end, bed=None, name="Group", phone="+919811115555")


@pytest.mark.django_db
def test_the_database_refuses_two_overlapping_holds_on_one_room(world):
    """The exclusion constraint is the backstop if the row lock were ever bypassed."""
    _prop, unit = _live(world)
    room = _room(unit, "101")
    hold = _manual(world, room, _today(), _today() + timedelta(days=10))
    second = StayManualBooking.objects.create(
        property=room.property, guest_name="Raced", guest_phone="+919811116666"
    )

    with pytest.raises(IntegrityError), transaction.atomic():
        StayInventoryHold.objects.create(
            property=room.property,
            unit=room.unit,
            room=room,
            check_in=hold.check_in + timedelta(days=2),
            check_out=hold.check_in + timedelta(days=4),
            source=StayInventoryHold.Source.MANUAL,
            manual=second,
        )


@pytest.mark.django_db
def test_enquiry_and_manual_bookings_share_one_availability(world):
    prop, unit = _live(world)
    start = _today() + timedelta(days=7)
    for number in ("101", "102", "103"):
        _manual(world, _room(unit, number), start, None, name=f"Tenant {number}")

    with pytest.raises(StayStateError) as exc:
        create_enquiry(customer=world["guest"], property_id=prop.id, check_in=start, length=1)
    assert exc.value.code == "dates_unavailable"

    # Before those stays begin, a room is still free.
    enquiry = create_enquiry(
        customer=world["guest"],
        property_id=prop.id,
        check_in=_today(),
        check_out=start,
    )
    assert enquiry.status == StayEnquiry.Status.SUBMITTED


@pytest.mark.django_db
def test_search_with_dates_leaves_out_types_booked_for_them(world):
    prop, unit = _live(world)
    start = _today() + timedelta(days=7)
    for number in ("101", "102", "103"):
        _manual(world, _room(unit, number), start, start + timedelta(days=30), name=number)
    guest = _client(world["guest"], "customer")

    def ids(**query):
        return {str(row["id"]) for row in guest.get("/api/v1/stays", query).data}

    assert str(prop.id) in ids()  # no dates: no booking filter
    assert str(prop.id) in ids(check_in=_today().isoformat(), check_out=start.isoformat())
    assert str(prop.id) not in ids(check_in=(start + timedelta(days=3)).isoformat())
    after = start + timedelta(days=30)
    assert str(prop.id) in ids(check_in=after.isoformat())


@pytest.mark.django_db
def test_booking_an_enquiry_without_a_room_takes_a_free_one(world):
    prop, unit = _live(world)
    enquiry = create_enquiry(
        customer=world["guest"],
        property_id=prop.id,
        check_in=_today() + timedelta(days=3),
        length=1,
    )
    _manual(world, _room(unit, "101"), enquiry.check_in, enquiry.check_out)

    confirm_enquiry(enquiry=enquiry, host=world["host"])

    hold = StayInventoryHold.objects.get(enquiry=enquiry)
    assert hold.room.number != "101"


# --- manual bookings and the host's own property ---------------------------------------------


@pytest.mark.django_db
def test_a_manual_booking_needs_the_guests_name_and_number(world):
    _prop, unit = _live(world)
    room = _room(unit, "101")
    with pytest.raises(StayStateError) as no_name:
        _manual(world, room, _today(), None, name=" ")
    assert no_name.value.code == "guest_name_required"
    with pytest.raises(StayStateError) as no_phone:
        _manual(world, room, _today(), None, phone="")
    assert no_phone.value.code == "guest_phone_required"


@pytest.mark.django_db
def test_hosts_cannot_book_enquire_or_review_their_own_property(world):
    prop, unit = _live(world)
    with pytest.raises(StayStateError) as own_phone:
        _manual(world, _room(unit, "101"), _today(), None, phone=world["host_user"].phone_number)
    assert own_phone.value.code == "own_property"

    with pytest.raises(StayStateError) as own_enquiry:
        create_enquiry(
            customer=world["host_user"], property_id=prop.id, check_in=_today(), length=1
        )
    assert own_enquiry.value.code == "own_property"

    with pytest.raises(StayStateError) as own_review:
        create_stay_review(customer=world["host_user"], property_id=prop.id, rating=5)
    assert own_review.value.code == "own_property"


# --- the booking lifecycle -------------------------------------------------------------------


@pytest.mark.django_db
def test_actions_follow_the_move_in_day(world):
    _prop, unit = _live(world)
    start = _today() + timedelta(days=5)
    hold = _manual(world, _room(unit, "101"), start, start + timedelta(days=30))

    assert bookings.available_actions(hold) == ["extend", "cancel"]
    with pytest.raises(StayStateError) as early:
        bookings.complete(hold=hold)
    assert early.value.code == "booking_action_not_allowed"

    with freeze_time(start.isoformat()):
        assert bookings.available_actions(hold) == ["extend", "complete", "no_show"]
        with pytest.raises(StayStateError):
            bookings.cancel(hold=hold)
        done = bookings.complete(hold=hold)
    assert bookings.booking_status(done) == bookings.COMPLETED
    # Checking out on the move-in day still holds the room for the night it was moved into.
    assert done.check_out == start + timedelta(days=1)
    assert done.status == StayInventoryHold.Status.RELEASED


@pytest.mark.django_db
def test_cancel_and_no_show_free_the_room(world):
    _prop, unit = _live(world)
    room = _room(unit, "101")
    start = _today() + timedelta(days=5)
    upcoming = _manual(world, room, start, start + timedelta(days=10))
    cancelled = bookings.cancel(hold=upcoming)
    assert bookings.booking_status(cancelled) == bookings.CANCELLED
    assert (
        inventory.room_conflict(room, check_in=start, check_out=start + timedelta(days=10)) is None
    )

    today_stay = _manual(world, room, _today(), _today() + timedelta(days=10), name="Never came")
    missed = bookings.no_show(hold=today_stay)
    assert bookings.booking_status(missed) == bookings.NO_SHOW
    assert (
        inventory.room_conflict(room, check_in=_today(), check_out=_today() + timedelta(days=1))
        is None
    )


@pytest.mark.django_db
def test_extending_into_the_next_booking_is_refused(world):
    _prop, unit = _live(world)
    room = _room(unit, "101")
    first = _manual(world, room, _today(), _today() + timedelta(days=10))
    _manual(world, room, _today() + timedelta(days=10), _today() + timedelta(days=20), name="Next")

    with pytest.raises(StayStateError) as exc:
        bookings.extend(hold=first, check_out=_today() + timedelta(days=12))
    assert exc.value.code == "room_dates_taken"


# --- scheduled jobs --------------------------------------------------------------------------


@pytest.mark.django_db
def test_jobs_complete_ended_stays_and_ask_for_reviews(world):
    prop, unit = _live(world)
    enquiry = create_enquiry(
        customer=world["guest"], property_id=prop.id, check_in=_today(), length=1
    )
    confirm_enquiry(enquiry=enquiry, host=world["host"], room_id=_room(unit, "101").id)
    hold = StayInventoryHold.objects.get(enquiry=enquiry)

    with freeze_time(hold.check_out.isoformat()):
        assert bookings.complete_past_bookings() == 1
        enquiry.refresh_from_db()
        assert enquiry.status == StayEnquiry.Status.COMPLETED
        assert bookings.request_reviews() == 1
        assert bookings.request_reviews() == 0  # asked once
    assert NotificationIntent.objects.filter(template_code="stay_review_request").exists()


def test_the_booking_jobs_run_every_hour():
    beat = settings.CELERY_BEAT_SCHEDULE
    for name in (
        "stays-expire-stale-enquiries",
        "stays-expire-stale-visits",
        "stays-process-bookings",
    ):
        assert beat[name]["schedule"] == 3600


# --- reviews ---------------------------------------------------------------------------------


@pytest.mark.django_db
def test_a_monthly_tenant_reviews_from_move_in_and_a_no_show_never_does(world):
    prop, unit = _live(world)  # a monthly PG
    start = _today() + timedelta(days=4)
    enquiry = create_enquiry(customer=world["guest"], property_id=prop.id, check_in=start, length=1)
    confirm_enquiry(enquiry=enquiry, host=world["host"], room_id=_room(unit, "101").id)

    assert reviews.review_opens_on(customer=world["guest"], prop=prop) == start
    assert not customer_can_review(customer=world["guest"], prop=prop)
    with freeze_time(start.isoformat()):
        assert customer_can_review(customer=world["guest"], prop=prop)
        bookings.no_show(hold=StayInventoryHold.objects.get(enquiry=enquiry))
        assert not customer_can_review(customer=world["guest"], prop=prop)


@pytest.mark.django_db
def test_a_hidden_review_is_not_shown_or_counted_and_is_audited(world):
    prop, unit = _live(world)
    enquiry = create_enquiry(
        customer=world["guest"], property_id=prop.id, check_in=_today(), length=1
    )
    confirm_enquiry(enquiry=enquiry, host=world["host"], room_id=_room(unit, "101").id)
    review = create_stay_review(customer=world["guest"], property_id=prop.id, rating=1, body="Spam")
    ops = _ops_user()

    with pytest.raises(StayStateError):
        reviews.set_hidden(review=review, hidden=True, actor=ops, reason="")
    reviews.set_hidden(review=review, hidden=True, actor=ops, reason="Abusive words")

    review.refresh_from_db()
    assert review.status == StayReview.Status.HIDDEN
    assert reviews.published(prop.reviews.all()).count() == 0
    assert AccessAuditEvent.objects.filter(action="operations.stay_review_hidden").exists()
    public = _client(world["other_guest"], "customer").get(f"/api/v1/stays/{prop.id}/reviews")
    assert public.status_code == 200
    assert public.data["results"] == []


# --- Ops -------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_ops_actions_need_a_reason_are_audited_and_tell_both_sides(world):
    prop, unit = _live(world)
    enquiry = create_enquiry(
        customer=world["guest"],
        property_id=prop.id,
        check_in=_today() + timedelta(days=3),
        length=1,
    )
    confirm_enquiry(enquiry=enquiry, host=world["host"], room_id=_room(unit, "101").id)
    hold = StayInventoryHold.objects.get(enquiry=enquiry)
    ops = _ops_user()

    with pytest.raises(StayStateError) as exc:
        bookings.ops_action(hold=hold, action="cancel", actor=ops, reason=" ")
    assert exc.value.code == "reason_required"

    bookings.ops_action(hold=hold, action="cancel", actor=ops, reason="Guest called support")

    assert bookings.booking_status(hold) == bookings.CANCELLED
    event = AccessAuditEvent.objects.get(action="operations.stay_booking_cancel")
    assert event.metadata["reason"] == "Guest called support"
    assert NotificationIntent.objects.filter(template_code="stay_booking_changed").count() == 2


@pytest.mark.django_db
def test_partner_and_ops_booking_api(world):
    prop, unit = _live(world)
    owner = _client(world["host_user"], "partner")
    created = owner.post(
        "/api/v1/partner/stays/bookings",
        {
            "property_id": str(prop.id),
            "room_id": str(_room(unit, "101").id),
            "guest_name": "Anil",
            "guest_phone": "+919811117777",
            "check_in": (_today() + timedelta(days=2)).isoformat(),
            "check_out": None,
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    booking_id = created.data["id"]

    listed = owner.get("/api/v1/partner/stays/bookings", {"tab": "current"})
    assert [row["id"] for row in listed.data["results"]] == [booking_id]
    assert listed.data["results"][0]["actions"] == ["set_move_out", "cancel"]

    moved = owner.post(
        f"/api/v1/partner/stays/bookings/{booking_id}/set-move-out",
        {"check_out": (_today() + timedelta(days=40)).isoformat()},
        format="json",
    )
    assert moved.status_code == 200, moved.data

    ops = _client(_ops_user(), "operations")
    refused = ops.post(f"/api/v1/ops/stays/bookings/{booking_id}/cancel", {}, format="json")
    assert refused.status_code == 400
    cancelled = ops.post(
        f"/api/v1/ops/stays/bookings/{booking_id}/cancel",
        {"reason": "Duplicate entry"},
        format="json",
    )
    assert cancelled.status_code == 200, cancelled.data
    assert cancelled.data["status"] == "CANCELLED"

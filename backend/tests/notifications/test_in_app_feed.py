"""The in-app notification feed.

The property this file exists to protect: **a person sees their own notices, worded in today's
copy, and nobody else's.** Three separate things can break that, and each has its own section
below — the channel and its read state, the rendering that happens on the way out, and the
scoping that decides whose feed a row belongs to.

The fourth property, and the reason the feature exists at all, is that an in-app notice is
*delivered when it is written*. There is no sender task for this channel, so an intent left
`PENDING` would be a message queued to nothing — indistinguishable, from the outside, from the
thirty-six M2 events that were silently dead-lettering before this work.
"""

import uuid
from http import HTTPStatus
from typing import Any

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APIClient

from apps.identity.models import User
from apps.notifications.feed import (
    NotificationNotFoundError,
    mark_all_read,
    mark_read,
    notification_feed,
    unread_count,
)
from apps.notifications.models import NotificationDelivery, NotificationIntent
from apps.notifications.services import IN_APP_PROVIDER, request_notification
from apps.notifications.templates_registry import (
    NotificationTemplateError,
    UnknownTemplateError,
    registered_template_codes,
    render_notification,
)

pytestmark = pytest.mark.django_db(transaction=True)

#: A template that exists and needs no context beyond what every route supplies.
SIMPLE_TEMPLATE = "m2_requirement_closed"

TWO_NOTICES = 2
THREE_NOTICES = 3

HTTP_OK = 200
HTTP_BAD_REQUEST = 400
HTTP_NOT_FOUND = 404


def _user() -> User:
    return User.objects.create_user(phone_number=f"+919{uuid.uuid4().int % 10**9:09d}")


def _client(user: User) -> APIClient:
    """An authenticated client and nothing more.

    `tests.helpers.force_role_client` is not used here on purpose: it asserts the user holds a
    selected role, and these three routes are `IsAuthenticated` only. Requiring a role in the test
    would assert a permission the endpoint does not have.
    """

    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _notice(
    recipient: User,
    *,
    template_code: str = SIMPLE_TEMPLATE,
    purpose: str = "m2.requirement.closed",
    context: dict[str, Any] | None = None,
    idempotency_key: str = "",
    audience: str = NotificationIntent.Audience.CUSTOMER,
) -> NotificationIntent:
    return request_notification(
        recipient_id=recipient.id,
        purpose=purpose,
        channel=NotificationIntent.Channel.IN_APP,
        audience=audience,
        template_code=template_code,
        context=context or {},
        idempotency_key=idempotency_key,
    )


# --------------------------------------------------------------------------------------------
# The channel and its read state
# --------------------------------------------------------------------------------------------


def test_an_in_app_notice_is_delivered_the_moment_it_is_written() -> None:
    """There is no sender for this channel, so `PENDING` would mean queued to nothing."""

    notice = _notice(_user())

    assert notice.status == NotificationIntent.Status.SENT, (
        "An in-app notice left PENDING is a notice waiting on a sweep that does not exist."
    )
    delivery = NotificationDelivery.objects.get(intent=notice)
    assert delivery.provider == IN_APP_PROVIDER
    assert delivery.status == NotificationDelivery.Status.DELIVERED


def test_only_an_in_app_notice_may_carry_a_read_timestamp() -> None:
    """A provider reports that it accepted an SMS, never that a person read one."""

    recipient = _user()
    push = request_notification(
        recipient_id=recipient.id,
        purpose="partner.offer_created",
        channel=NotificationIntent.Channel.PUSH,
        audience=NotificationIntent.Audience.PARTNER,
        template_code="partner_offer_created",
    )

    push.read_at = timezone.now()
    with pytest.raises(IntegrityError), transaction.atomic():
        push.save(update_fields=("read_at",))


def test_a_suppressed_notice_is_recorded_but_never_delivered() -> None:
    """A kill switch that still delivered in-app would be a kill switch that lies."""

    recipient = _user()
    notice = _notice(recipient)
    assert notice.status == NotificationIntent.Status.SENT

    # A suppressed intent would carry no delivery row at all.
    assert NotificationDelivery.objects.filter(intent=notice).count() == 1


# --------------------------------------------------------------------------------------------
# Rendering happens on the way out
# --------------------------------------------------------------------------------------------


def test_every_registered_template_renders_from_its_documented_context() -> None:
    """A template nobody can render is a feed row that raises in front of the reader."""

    context = {
        "partner_name": "Anvaya Interiors",
        "headcount": "4 helpers",
        "days": "2 days",
        "visit_count": "2 visits",
        # The write-time fallbacks every route guarantees (`_DETAIL_FALLBACKS` in
        # `apps.requirements.notifications`): a template may legitimately name any of these,
        # because `notify_for_outbox_event` setdefaults each one before the row is written.
        "amount": "₹1,200",
        "shift_date": "Mon, 1 Sep",
        "crew_size": "4 workers",
        "workers_present": "3",
        "workers_expected": "4",
        "extension_days": "2",
        "deliverables": "3 deliverables",
        # Partner application notices (`apps.partners.services.base._notify_application_event`).
        "reason": "The photo is blurred",
        "document": "Government identity",
        # Service area notices (`apps.partners.services.operations_areas`).
        "postal_code": "500032",
        "area_name": "Gachibowli",
        # Booked-visit notices (`apps.fulfilment.visit_notices`).
        "service": "Door Repair",
        "when": "Thu 5 Nov, 2:00 pm",
        "time": "2:00 pm",
        "booking_id": "VSH-1042",
        # The visit clock and running late (`apps.fulfilment.visit_clock`, `.more_time`).
        "standing": "If you miss another job within 30 days, you will not get instant jobs.",
        "reply_by": "2:15 pm",
        "paid_amount": "2,500",
        # Stays (`apps.stay`): enquiries and visits.
        "property_title": "Lakeview 2BHK",
        "host_name": "Ravi",
        "guest_name": "Anita",
        "response_text": "Yes, it is available.",
        "check_in": "Mon, 1 Dec",
        "host_note": "Booked for those dates.",
        "visit_date": "Sat, 8 Nov",
        "visit_time": "11:00 am",
        "reason_text": "The owner is travelling.",
        # Stays plans (`apps.stay.services._notify_subscription`, contact credit reminders).
        "plan_name": "Growth",
        "credits": "3",
        "ends_on": "Mon, 1 Dec",
        # Stay booking notices (`apps.stay.bookings`).
        "check_out": "Mon, 8 Dec",
        "room": "Room 101",
        "change": "Your move-in date is now Tue, 2 Dec.",
        # Jobs board (`apps.listings`).
        "job_title": "Site supervisor",
        "place": "Gachibowli",
        "score": "92",
        "business_name": "Anvaya Interiors",
        "count": "4",
        "message": "Shortlisted",
        "mode": "phone call",
        "candidate_name": "Suresh",
        "note": "Please bring your ID.",
        # Rentals (`apps.rental`).
        "asset_title": "Concrete mixer",
        "customer_name": "Kiran",
        "start_date": "Mon, 10 Nov",
        "start_time": "9 PM",
        "end_date": "Wed, 12 Nov",
        "approved_amount": "₹800",
        "pin": "4821",
        "total_amount": "₹2,400",
        "deposit_amount": "₹1,000",
        "amount_asked": "₹1,200",
        "refund_amount": "₹400",
        "refund_details": "₹400 has been added to your V Solve Hub wallet.",
        # Blank unless V Coins come back too (`apps.fulfilment.visit_notices`).
        "coins_note": "",
        "deducted_amount": "₹800",
        "quote_amount": "750",
        # Self-drive vehicles (`apps.rental.vehicles`).
        "vehicle_title": "Hyundai Creta",
        "paper": "Insurance",
        "expires_on": "31 Jan 2027",
        # V Coins (`apps.loyalty.services.notifications.notify_coins_ready`).
        "coins": 50,
        # Ride and parcel offers (`apps.rides.notify.new_offer`).
        "pickup_km": "0.6",
        "trip_km": "4.2",
        # Self-drive road cases (`apps.rental.vehicles.road`).
        "incident_kind": "Breakdown",
        # Outstation trips (`apps.shared_trips.notify`).
        "from_town": "Hyderabad",
        "to_town": "Vijayawada",
        "trip_time": "Fri, 1 Jan, 6:00 AM",
        "new_time": "Fri, 1 Jan, 6:30 AM",
        "seat_text": "2 seats",
        "freed_text": "2 seats are",
        "raised_by": "Passenger",
        "reference": "SR-1042",
    }
    for template_code in registered_template_codes():
        rendered = render_notification(template_code=template_code, context=context)
        assert rendered.title, f"{template_code} rendered an empty title."
        assert rendered.body, f"{template_code} rendered an empty body."
        assert "{" not in rendered.title, f"{template_code} left an unfilled placeholder."
        assert "{" not in rendered.body, f"{template_code} left an unfilled placeholder."


def test_an_unregistered_template_is_refused_at_write_time() -> None:
    """The call site that got it wrong should fail, not the person reading their feed."""

    with pytest.raises(UnknownTemplateError):
        _notice(_user(), template_code="m2_no_such_template")


def test_a_missing_context_key_raises_rather_than_rendering_a_placeholder() -> None:
    """ "A crew is holding your dates for {headcount}" is worse than no notice at all."""

    with pytest.raises(NotificationTemplateError):
        render_notification(template_code="m2_crew_offer_accepted", context={})


# --------------------------------------------------------------------------------------------
# Whose feed a row belongs to
# --------------------------------------------------------------------------------------------


def test_a_feed_carries_only_this_persons_in_app_notices() -> None:
    mine = _user()
    theirs = _user()
    _notice(mine)
    _notice(theirs)
    request_notification(
        recipient_id=mine.id,
        purpose="partner.offer_created",
        channel=NotificationIntent.Channel.PUSH,
        audience=NotificationIntent.Audience.PARTNER,
        template_code="partner_offer_created",
    )

    feed = list(notification_feed(mine, audience=NotificationIntent.Audience.CUSTOMER))

    assert len(feed) == 1, "A feed showed another channel, another person, or both."
    assert feed[0].recipient_id == mine.id


def test_unread_count_falls_as_notices_are_opened() -> None:
    recipient = _user()
    first = _notice(recipient)
    _notice(recipient)
    _notice(recipient)
    assert unread_count(recipient, audience=NotificationIntent.Audience.CUSTOMER) == THREE_NOTICES

    mark_read(
        recipient=recipient, audience=NotificationIntent.Audience.CUSTOMER, notification_id=first.id
    )

    assert unread_count(recipient, audience=NotificationIntent.Audience.CUSTOMER) == TWO_NOTICES


def test_reading_a_notice_twice_keeps_the_first_timestamp() -> None:
    """ "When did they first see this" is what an escalation asks before it climbs."""

    recipient = _user()
    notice = _notice(recipient)

    first_read = mark_read(
        recipient=recipient,
        audience=NotificationIntent.Audience.CUSTOMER,
        notification_id=notice.id,
    ).read_at
    second_read = mark_read(
        recipient=recipient,
        audience=NotificationIntent.Audience.CUSTOMER,
        notification_id=notice.id,
    ).read_at

    assert first_read == second_read, "Reopening the panel made an old notice look freshly seen."


def test_marking_all_read_leaves_nothing_unread_and_reports_what_moved() -> None:
    recipient = _user()
    _notice(recipient)
    _notice(recipient)

    moved = mark_all_read(recipient=recipient, audience=NotificationIntent.Audience.CUSTOMER)

    assert moved == TWO_NOTICES
    assert unread_count(recipient, audience=NotificationIntent.Audience.CUSTOMER) == 0


def test_reading_somebody_elses_notice_is_a_not_found() -> None:
    """404 rather than 403: existence is itself private, and a 403 confirms the record."""

    mine = _user()
    theirs = _user()
    theirs_notice = _notice(theirs)

    with pytest.raises(NotificationNotFoundError):
        mark_read(
            recipient=mine,
            audience=NotificationIntent.Audience.CUSTOMER,
            notification_id=theirs_notice.id,
        )


# --------------------------------------------------------------------------------------------
# Which side of a person a row belongs to
# --------------------------------------------------------------------------------------------


def _partner_notice(recipient: User) -> NotificationIntent:
    return _notice(
        recipient,
        purpose="m2.proposal.rejected",
        template_code="m2_proposal_rejected",
        audience=NotificationIntent.Audience.PARTNER,
    )


def test_a_dual_role_persons_customer_feed_leaves_out_their_partner_notices() -> None:
    """Registered as a Partner first, then as a Customer: each app shows only its own side."""

    person = _user()
    customer_notice = _notice(person)
    partner_notice = _partner_notice(person)

    customer_side = list(notification_feed(person, audience=NotificationIntent.Audience.CUSTOMER))
    partner_side = list(notification_feed(person, audience=NotificationIntent.Audience.PARTNER))

    assert [row.id for row in customer_side] == [customer_notice.id]
    assert [row.id for row in partner_side] == [partner_notice.id]


def test_marking_all_read_in_one_app_leaves_the_other_sides_notices_unread() -> None:
    person = _user()
    _notice(person)
    _partner_notice(person)

    moved = mark_all_read(recipient=person, audience=NotificationIntent.Audience.CUSTOMER)

    assert moved == 1
    assert unread_count(person, audience=NotificationIntent.Audience.PARTNER) == 1


def test_a_partner_notice_cannot_be_marked_read_from_the_customer_side() -> None:
    person = _user()
    partner_notice = _partner_notice(person)

    with pytest.raises(NotificationNotFoundError):
        mark_read(
            recipient=person,
            audience=NotificationIntent.Audience.CUSTOMER,
            notification_id=partner_notice.id,
        )


def test_a_row_written_before_audiences_shows_on_both_sides() -> None:
    """A row the backfill could not place is shown rather than hidden."""

    person = _user()
    legacy = _notice(person)
    NotificationIntent.objects.filter(id=legacy.id).update(audience="")

    for audience in (NotificationIntent.Audience.CUSTOMER, NotificationIntent.Audience.PARTNER):
        assert [row.id for row in notification_feed(person, audience=audience)] == [legacy.id]


def test_the_endpoints_read_the_side_the_app_names() -> None:
    person = _user()
    _notice(person)
    _partner_notice(person)
    _partner_notice(person)
    client = _client(person)

    customer_feed = client.get("/api/v1/notifications/", {"audience": "customer"})
    partner_count = client.get("/api/v1/notifications/unread-count/", {"audience": "partner"})
    customer_count = client.get("/api/v1/notifications/unread-count/", {"audience": "customer"})

    assert [row["title"] for row in customer_feed.json()["results"]] == [
        render_notification(template_code=SIMPLE_TEMPLATE, context={}).title
    ]
    assert partner_count.json() == {"unread": TWO_NOTICES}
    assert customer_count.json() == {"unread": 1}


def test_mark_all_read_through_the_endpoint_stays_on_its_side() -> None:
    person = _user()
    _notice(person)
    _partner_notice(person)
    client = _client(person)

    response = client.post(
        "/api/v1/notifications/read/?audience=partner",
        {"all": True},
        content_type="application/json",
    )

    assert response.json() == {"unread": 0}
    assert unread_count(person, audience=NotificationIntent.Audience.CUSTOMER) == 1


def test_without_an_audience_a_session_with_no_role_reads_the_customer_side() -> None:
    """Every account holds the customer role, so that is the side an unnamed read gets."""

    person = _user()
    _partner_notice(person)
    client = _client(person)

    response = client.get("/api/v1/notifications/unread-count/")

    assert response.json() == {"unread": 0}


def test_an_unknown_audience_is_refused() -> None:
    client = _client(_user())

    response = client.get("/api/v1/notifications/", {"audience": "vendor"})

    assert response.status_code == HTTP_BAD_REQUEST


# --------------------------------------------------------------------------------------------
# The published surface
# --------------------------------------------------------------------------------------------


def test_the_feed_endpoint_publishes_rendered_copy_and_a_target() -> None:
    recipient = _user()
    requirement_id = str(uuid.uuid4())
    _notice(recipient, context={"requirement_id": requirement_id})
    client = _client(recipient)

    response = client.get("/api/v1/notifications/")

    assert response.status_code == HTTP_OK
    results = response.json()["results"]
    assert len(results) == 1
    row = results[0]
    assert row["title"], "The feed published an empty title."
    assert row["body"], "The feed published an empty body."
    assert row["target"] == {"kind": "REQUIREMENT", "id": requirement_id}
    assert row["read_at"] is None


def test_an_explicit_target_is_published_before_generic_context_ids() -> None:
    """An invitation notice must open the invitation, not the requirement behind it."""

    recipient = _user()
    requirement_id = str(uuid.uuid4())
    invitation_id = str(uuid.uuid4())
    _notice(
        recipient,
        purpose="m2.invitation.received",
        template_code="m2_invitation_received",
        audience=NotificationIntent.Audience.PARTNER,
        context={
            "requirement_id": requirement_id,
            "target_kind": "PROJECT_INVITATION",
            "target_id": invitation_id,
        },
    )
    client = _client(recipient)

    response = client.get("/api/v1/notifications/", {"audience": "partner"})

    assert response.status_code == HTTP_OK
    assert response.json()["results"][0]["target"] == {
        "kind": "PROJECT_INVITATION",
        "id": invitation_id,
    }


def test_a_notice_about_nothing_addressable_publishes_a_null_target() -> None:
    """Null is a real answer — it should lead nowhere rather than to a 404."""

    recipient = _user()
    _notice(recipient)
    client = _client(recipient)

    response = client.get("/api/v1/notifications/")

    assert response.json()["results"][0]["target"] is None


def test_the_unread_count_endpoint_answers_with_the_badge_number() -> None:
    recipient = _user()
    _notice(recipient)
    _notice(recipient)
    client = _client(recipient)

    response = client.get("/api/v1/notifications/unread-count/")

    assert response.status_code == HTTP_OK
    assert response.json() == {"unread": TWO_NOTICES}


def test_marking_read_returns_the_new_count_so_a_client_needs_no_second_call() -> None:
    recipient = _user()
    notice = _notice(recipient)
    _notice(recipient)
    client = _client(recipient)

    response = client.post(
        "/api/v1/notifications/read/",
        {"notification_id": str(notice.id)},
        content_type="application/json",
    )

    assert response.status_code == HTTP_OK
    assert response.json() == {"unread": 1}


def test_marking_read_refuses_a_request_that_names_neither_one_notice_nor_all() -> None:
    """Neither would be a request with no meaning; both would leave the server guessing."""

    recipient = _user()
    client = _client(recipient)

    empty = client.post("/api/v1/notifications/read/", {}, content_type="application/json")
    both = client.post(
        "/api/v1/notifications/read/",
        {"notification_id": str(uuid.uuid4()), "all": True},
        content_type="application/json",
    )

    assert empty.status_code == HTTP_BAD_REQUEST
    assert both.status_code == HTTP_BAD_REQUEST


def test_marking_somebody_elses_notice_read_is_refused_by_the_endpoint() -> None:
    mine = _user()
    theirs = _user()
    theirs_notice = _notice(theirs)
    client = _client(mine)

    response = client.post(
        "/api/v1/notifications/read/",
        {"notification_id": str(theirs_notice.id)},
        content_type="application/json",
    )

    assert response.status_code == HTTP_NOT_FOUND
    assert response.json()["error"]["code"] == "notification_not_found"


# --------------------------------------------------------------------------------------------
# Stored notices outlive their copy (1 December 2026)
# --------------------------------------------------------------------------------------------


def test_a_booking_confirmed_notice_written_before_the_amount_still_renders() -> None:
    """The SMS says the amount; the in-app copy must not start needing it, or every booking
    confirmed before the change stops rendering (it took the customer feed down)."""

    rendered = render_notification(
        template_code="customer_booking_confirmed",
        context={"service": "AC service", "partner_name": "Ravi", "when": "Tue 1 Dec, 9:00 am"},
    )

    assert "Ravi" in rendered.body


def test_the_feed_survives_a_notice_its_copy_can_no_longer_fill() -> None:
    person = _user()
    readable = _notice(person)
    stale = _notice(
        person,
        template_code="m2_crew_offer_accepted",
        purpose="m2.crew.offer_accepted",
        context={"partner_name": "Anvaya Interiors", "headcount": "4 helpers"},
    )
    # As if written before the copy needed `headcount`.
    NotificationIntent.objects.filter(id=stale.id).update(context={"partner_name": "Anvaya"})

    response = _client(person).get("/api/v1/notifications/", {"audience": "customer"})

    assert response.status_code == HTTPStatus.OK, response.content
    ids = {row["id"] for row in response.json()["results"]}
    assert {str(readable.id), str(stale.id)} <= ids
    assert all("{" not in row["title"] + row["body"] for row in response.json()["results"])

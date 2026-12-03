"""Running late (`fulfilment.more_time`): the partner says when, the Customer decides.

Owner-approved on 1 December 2026, after a smoke test where a partner late for a 9:00 visit found
the job locked at 10:30 with nothing left but support phone numbers. A late partner can now say
how late they will be; past what the visit allows the Customer is asked whether to wait — in the
app or in one tap from the status link — and a yes reopens "On my way". Handing the job back after
the start time is a late mark, not a missed job, and the Customer then picks a new time or a
refund. A new time is a new promise.
"""

from datetime import datetime, timedelta
from http import HTTPStatus

import pytest
from django.db.models import Sum
from django.utils import timezone
from rest_framework.test import APIClient

from apps.carts.tracking import booking_tracking_code
from apps.cases.models import OperationsCase
from apps.commerce.models import Booking, Refund
from apps.fulfilment.cancellation.reschedule import reschedule_booking
from apps.fulfilment.exceptions import BookingCommandInvalidApiError
from apps.fulfilment.gates import GatedAction, booking_gates
from apps.fulfilment.models import MoreTimeBlock, MoreTimeRequest
from apps.fulfilment.more_time import (
    allow_more_time,
    ask_for_more_time,
    expire_more_time_requests,
    more_time_state,
    nudge_partners_not_on_the_way,
)
from apps.fulfilment.recovery_services import release_booking_partner
from apps.fulfilment.replacement import REPLACEMENT_UNAVAILABLE, attempt_booking_replacement
from apps.fulfilment.services import declare_booking_late
from apps.identity.models import Role, User, UserRole
from apps.notifications.models import NotificationIntent
from apps.partners.models import PartnerProfile, PartnerStandingEvent
from tests.carts.test_fulfilment_planning import _partner
from tests.fulfilment.conftest import DEFAULT_SLUG, BookedGroup, create_booked_group
from tests.helpers import force_role_client

pytestmark = pytest.mark.django_db(transaction=True)

#: A 9:00 visit seen at 10:40: its 60-minute window and the 30-minute grace are both over.
PAST_THE_WINDOW = timedelta(minutes=100)
#: A 9:00 visit seen at 9:50: still inside its arrival window.
INSIDE_THE_WINDOW = timedelta(minutes=50)


def _set_start(booked: BookedGroup, start: datetime) -> Booking:
    """A visit with a 60-minute window and a 60-minute job, booked two days before `start`."""

    unit = booked.unit
    unit.requested_start = start
    unit.arrival_window_minutes = 60
    unit.save(update_fields=("requested_start", "arrival_window_minutes"))
    Booking.objects.filter(id=booked.booking.id).update(
        scheduled_start=start,
        estimated_duration_minutes=60,
        created_at=start - timedelta(days=2),
    )
    return Booking.objects.get(id=booked.booking.id)


def _version(booked: BookedGroup) -> int:
    return Booking.objects.get(id=booked.booking.id).version


def _ask(booked: BookedGroup, minutes: int) -> MoreTimeRequest:
    return ask_for_more_time(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        minutes=minutes,
        expected_version=_version(booked),
    )


def _notices(template_code: str) -> list[NotificationIntent]:
    return list(
        NotificationIntent.objects.filter(
            template_code=template_code, channel=NotificationIntent.Channel.IN_APP
        )
    )


def _late_marks(booked: BookedGroup) -> int:
    return PartnerStandingEvent.objects.filter(
        kind=PartnerStandingEvent.Kind.VISIT_LATE, source_id=booked.booking.id
    ).count()


def _granted(user: User, role_code: str) -> User:
    role, _created = Role.objects.get_or_create(
        code=role_code, defaults={"name": role_code.title()}
    )
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return user


def _partner_client(profile: PartnerProfile) -> APIClient:
    return force_role_client(user=_granted(profile.user, "partner"), role_code="partner")


# --- Past the window: ask, and the Customer's yes reopens the way in ---------------------------


def test_a_partner_past_the_window_asks_and_the_customers_yes_reopens_on_my_way() -> None:
    booked = create_booked_group(key_prefix="more-time-ask")
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    partner = _partner_client(booked.partner)
    url = f"/api/v1/partner/bookings/{booked.booking.id}/"

    detail = partner.get(url).json()
    assert "MARK_EN_ROUTE" not in detail["allowed_actions"]
    assert "REQUEST_MORE_TIME" in detail["allowed_actions"]
    options = detail["more_time"]["options"]
    assert [option["minutes"] for option in options] == [15, 30, 45, 60]
    assert all(option["needs_customer_ok"] for option in options)

    asked = partner.post(
        f"{url}more-time/",
        {"expected_version": detail["version"], "minutes": 30},
        format="json",
        HTTP_IDEMPOTENCY_KEY="more-time-ask-1",
    )
    assert asked.status_code == HTTPStatus.OK, asked.json()
    pending = asked.json()["more_time"]["pending"]
    assert pending["status"] == MoreTimeRequest.Status.PENDING
    assert asked.json()["more_time"]["blocked_reason"] == MoreTimeBlock.WAITING_FOR_CUSTOMER
    [question] = _notices("customer_more_time_request")
    assert question.recipient_id == booked.customer.id
    assert question.context["target_kind"] == "BOOKING_GROUP"
    assert Booking.objects.get(id=booked.booking.id).late_declared_at is not None
    assert _late_marks(booked) == 1, "asked after the start time: a late mark"

    seen = booked.client.get(f"/api/v1/bookings/{booked.booking.id}/").json()
    assert seen["more_time"]["pending"]["id"] == pending["id"]

    allowed = booked.client.post(
        f"/api/v1/bookings/{booked.booking.id}/more-time/allow/",
        {"request_id": pending["id"]},
        format="json",
        HTTP_IDEMPOTENCY_KEY="more-time-allow-1",
    )
    assert allowed.status_code == HTTPStatus.OK, allowed.json()
    assert allowed.json()["more_time"]["pending"] is None
    assert allowed.json()["more_time"]["arriving_by"] == pending["arrive_by"]
    assert Booking.objects.get(id=booked.booking.id).arrival_extended_until is not None
    assert len(_notices("partner_more_time_allowed")) == 1

    reopened = partner.get(url).json()
    assert "MARK_EN_ROUTE" in reopened["allowed_actions"]
    assert reopened["more_time"]["latest"]["status"] == MoreTimeRequest.Status.ALLOWED
    assert reopened["more_time"]["extended_until"] is not None


def test_an_agreed_later_time_keeps_the_gate_open_until_then_plus_grace() -> None:
    booked = create_booked_group(key_prefix="more-time-gate")
    booking = _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    now = timezone.now()
    assert not booking_gates(booking, booked.unit, now).is_open(GatedAction.MARK_EN_ROUTE)

    booking.arrival_extended_until = now + timedelta(minutes=20)

    gates = booking_gates(booking, booked.unit, now)
    assert gates.is_open(GatedAction.MARK_EN_ROUTE)
    assert gates.arrival_closes_at == booking.arrival_extended_until + timedelta(minutes=15)


# --- Inside the window, and before the start ---------------------------------------------------


def test_running_late_inside_what_the_visit_allows_only_tells_the_customer() -> None:
    booked = create_booked_group(key_prefix="more-time-told")
    start = timezone.now() - INSIDE_THE_WINDOW
    booking = _set_start(booked, start)

    request = _ask(booked, 15)

    assert request.status == MoreTimeRequest.Status.TOLD
    assert request.arrive_by == booking.scheduled_start + timedelta(minutes=75)
    assert len(_notices("customer_partner_running_late")) == 1
    assert not _notices("customer_more_time_request")
    seen = booked.client.get(f"/api/v1/bookings/{booked.booking.id}/").json()
    assert seen["more_time"]["pending"] is None
    assert seen["more_time"]["arriving_by"] is not None


def test_saying_so_before_the_start_time_leaves_no_late_mark() -> None:
    booked = create_booked_group(key_prefix="more-time-early")
    _set_start(booked, timezone.now() + timedelta(minutes=30))

    request = _ask(booked, 15)

    assert request.status == MoreTimeRequest.Status.TOLD
    assert _late_marks(booked) == 0
    # Still late for the Customer: cancelling or moving the visit is free from now on.
    assert Booking.objects.get(id=booked.booking.id).late_declared_at is not None


def test_a_partner_cannot_ask_before_on_my_way_opens() -> None:
    booked = create_booked_group(key_prefix="more-time-not-yet")
    booking = _set_start(booked, timezone.now() + timedelta(hours=5))

    state = more_time_state(booking=booking, unit=booked.unit)

    assert state.blocked == MoreTimeBlock.NOT_YET
    with pytest.raises(BookingCommandInvalidApiError):
        _ask(booked, 15)


def test_a_partner_asks_at_most_twice() -> None:
    booked = create_booked_group(key_prefix="more-time-limit")
    _set_start(booked, timezone.now() - INSIDE_THE_WINDOW)
    _ask(booked, 15)
    _ask(booked, 15)

    booking = Booking.objects.get(id=booked.booking.id)
    assert more_time_state(booking=booking, unit=booked.unit).blocked == MoreTimeBlock.NO_ASKS_LEFT
    with pytest.raises(BookingCommandInvalidApiError):
        _ask(booked, 15)


# --- Unanswered, and answered from the status link ----------------------------------------------


def test_an_unanswered_question_closes_and_the_partner_is_told_to_call() -> None:
    booked = create_booked_group(key_prefix="more-time-expire")
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    request = _ask(booked, 30)

    expired = expire_more_time_requests(now=timezone.now() + timedelta(minutes=16))

    assert expired == 1
    request.refresh_from_db()
    assert request.status == MoreTimeRequest.Status.EXPIRED
    assert len(_notices("partner_more_time_expired")) == 1
    assert Booking.objects.get(id=booked.booking.id).arrival_extended_until is None
    with pytest.raises(BookingCommandInvalidApiError):
        allow_more_time(request_id=request.id, customer_id=booked.customer.id)


def test_the_status_link_takes_yes_i_will_wait_without_signing_in() -> None:
    booked = create_booked_group(key_prefix="more-time-link")
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    request = _ask(booked, 30)
    code = booking_tracking_code(booked.group.id)
    anonymous = APIClient()

    page = anonymous.get(f"/api/v1/track/{code}/").json()
    assert page["visits"][0]["question"]["request_id"] == str(request.id)

    wrong_code = "".join("2" if letter != "2" else "3" for letter in code)
    refused = anonymous.post(f"/api/v1/track/{wrong_code}/more-time/{request.id}/allow/")
    assert refused.status_code == HTTPStatus.NOT_FOUND

    answered = anonymous.post(f"/api/v1/track/{code}/more-time/{request.id}/allow/")
    assert answered.status_code == HTTPStatus.OK, answered.json()
    assert answered.json()["visits"][0]["question"] is None
    assert answered.json()["visits"][0]["arriving_by"] is not None
    request.refresh_from_db()
    assert request.status == MoreTimeRequest.Status.ALLOWED
    assert request.answered_via == MoreTimeRequest.AnsweredVia.STATUS_LINK


def test_another_customer_cannot_answer_the_question() -> None:
    booked = create_booked_group(key_prefix="more-time-intruder")
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    request = _ask(booked, 30)
    intruder = User.objects.create_user(phone_number="+919811199901")

    with pytest.raises(MoreTimeRequest.DoesNotExist):
        allow_more_time(request_id=request.id, customer_id=intruder.id)


# --- Handing back after the start: a late mark, and the Customer chooses ------------------------


def _hand_back(booked: BookedGroup) -> Booking:
    release_booking_partner(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="My bike broke down",
        expected_version=_version(booked),
    )
    return attempt_booking_replacement(booking_id=booked.booking.id)


def test_handing_back_after_the_start_is_a_late_mark_and_the_customer_chooses() -> None:
    booked = create_booked_group(key_prefix="more-time-cant-come")
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)

    booking = _hand_back(booked)

    assert booking.status == Booking.Status.RECOVERY_REQUIRED
    assert booking.customer_choice_until is not None
    assert len(_notices("customer_partner_cant_come")) == 1
    assert _late_marks(booked) == 1
    assert not PartnerStandingEvent.objects.filter(
        kind=PartnerStandingEvent.Kind.VISIT_NO_SHOW, source_id=booked.booking.id
    ).exists()
    seen = booked.client.get(f"/api/v1/bookings/{booked.booking.id}/").json()
    assert seen["reschedule_preview"]["is_available"] is True
    assert seen["customer_choice_until"] is not None
    # A second pass of the replacement sweep changes nothing while they choose.
    assert attempt_booking_replacement(booking_id=booked.booking.id).status == (
        Booking.Status.RECOVERY_REQUIRED
    )


def test_a_customer_who_does_not_choose_is_refunded_in_full() -> None:
    booked = create_booked_group(key_prefix="more-time-choice-timeout")
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    _hand_back(booked)
    Booking.objects.filter(id=booked.booking.id).update(
        customer_choice_until=timezone.now() - timedelta(minutes=1)
    )

    booking = attempt_booking_replacement(booking_id=booked.booking.id)

    assert booking.status == Booking.Status.CANCELLED
    refunded = Refund.objects.filter(
        order=booked.order, reason_code=REPLACEMENT_UNAVAILABLE
    ).aggregate(total=Sum("amount_paise"))["total"]
    assert refunded == booked.unit.total_paise


def test_a_new_time_after_a_hand_back_goes_to_somebody_else() -> None:
    booked = create_booked_group(key_prefix="more-time-rebook")
    planned_start = booked.unit.requested_start
    released_partner_id = booked.partner.id
    other = _partner(suffix="9601", variant_slugs=(DEFAULT_SLUG,))
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    _hand_back(booked)
    # Whole weeks on, so both partners' weekday availability rule matches.
    new_start = planned_start + timedelta(days=14)

    rebooked = reschedule_booking(
        booking_id=booked.booking.id,
        customer_id=booked.customer.id,
        expected_version=_version(booked),
        new_requested_start=new_start,
    )

    assert rebooked.status == Booking.Status.CONFIRMED
    assert rebooked.partner_id == other.id != released_partner_id
    assert rebooked.scheduled_start == new_start
    assert rebooked.customer_choice_until is None
    assert rebooked.late_declared_at is None
    assert any(
        notice.recipient_id == other.user_id for notice in _notices("partner_booking_confirmed")
    )
    [changed] = _notices("customer_professional_changed")
    assert changed.recipient_id == booked.customer.id


# --- A new time is a new promise ---------------------------------------------------------------


def test_a_reschedule_clears_lateness_and_closes_the_open_question() -> None:
    booked = create_booked_group(key_prefix="more-time-reschedule")
    planned_start = booked.unit.requested_start
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    declare_booking_late(booking_id=booked.booking.id)
    request = _ask(booked, 30)

    rescheduled = reschedule_booking(
        booking_id=booked.booking.id,
        customer_id=booked.customer.id,
        expected_version=_version(booked),
        new_requested_start=planned_start + timedelta(days=14),
    )

    assert rescheduled.late_declared_at is None
    assert rescheduled.arrival_extended_until is None
    request.refresh_from_db()
    assert request.status == MoreTimeRequest.Status.DECLINED


# --- Operations, after a call -------------------------------------------------------------------


def test_operations_records_a_later_time_the_customer_agreed_on_the_phone() -> None:
    booked = create_booked_group(key_prefix="more-time-ops")
    _set_start(booked, timezone.now() - PAST_THE_WINDOW)
    operator = _granted(User.objects.create_user(phone_number="+919840000777"), "operations")
    client = force_role_client(user=operator, role_code="operations")
    url = f"/api/v1/operations/bookings/{booked.booking.id}/"

    detail = client.get(url).json()
    assert [option["minutes"] for option in detail["more_time_options"]] == [15, 30, 45, 60]

    refused = client.post(
        f"{url}more-time/",
        {"expected_version": detail["version"], "minutes": 45, "reason": "  "},
        format="json",
        HTTP_IDEMPOTENCY_KEY="ops-more-time-blank",
    )
    assert refused.status_code == HTTPStatus.BAD_REQUEST

    given = client.post(
        f"{url}more-time/",
        {"expected_version": detail["version"], "minutes": 45, "reason": "Agreed on a call"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="ops-more-time-1",
    )
    assert given.status_code == HTTPStatus.OK, given.json()
    [row] = given.json()["more_time_requests"]
    assert row["status"] == MoreTimeRequest.Status.ALLOWED
    assert row["answered_via"] == MoreTimeRequest.AnsweredVia.OPERATIONS
    assert given.json()["arrival_extended_until"] is not None
    assert len(_notices("partner_more_time_allowed")) == 1
    assert len(_notices("customer_partner_running_late")) == 1


# --- Prevention: not on the way -----------------------------------------------------------------


def test_a_partner_not_on_the_way_is_reminded_and_then_operations_calls() -> None:
    booked = create_booked_group(key_prefix="more-time-nudge")
    _set_start(booked, timezone.now() + timedelta(minutes=10))

    assert nudge_partners_not_on_the_way() == 1
    assert len(_notices("partner_visit_set_off_now")) == 1

    _set_start(booked, timezone.now() - timedelta(minutes=5))
    assert nudge_partners_not_on_the_way() == 1
    assert OperationsCase.objects.filter(
        booking_id=booked.booking.id, kind=OperationsCase.Kind.LATE_NO_SHOW
    ).exists()
    assert len(_notices("customer_visit_checking_on_partner")) == 1


def test_a_partner_who_said_they_are_late_is_not_nudged() -> None:
    booked = create_booked_group(key_prefix="more-time-nudge-told")
    _set_start(booked, timezone.now() + timedelta(minutes=10))
    _ask(booked, 15)

    assert nudge_partners_not_on_the_way() == 0

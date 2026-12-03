"""The booking status link (`carts.tracking`): `https://www.vsolvehub.com/t/<code>`.

What it protects: every customer booking message can carry a link the Customer can open from
WhatsApp or SMS without signing in, which shows where the booking stands and nothing a forwarded
link should not show — and which stops working a week after the booking ends.
"""

from datetime import timedelta
from http import HTTPStatus

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.carts.models import BookingGroup, FulfilmentUnit
from apps.carts.tracking import (
    TRACKING_CODE_ALPHABET,
    TRACKING_CODE_LENGTH,
    VisitStage,
    booking_tracking_code,
)
from apps.commerce.models import Booking
from apps.notifications.models import NotificationIntent
from apps.notifications.services import request_notification
from tests.fulfilment.conftest import create_booked_group

pytestmark = [pytest.mark.django_db(transaction=True)]

#: Everything the page may say. An address, a phone number or a price appearing here is a leak.
_ALLOWED_TOP = {"booking_group_id", "visits"}
_ALLOWED_VISIT = {
    "service",
    "starts_at",
    "arrival_window_minutes",
    "stage",
    "professional_first_name",
    # Running late (1 Dec 2026): a time the messages already said, and the open "will you wait?".
    "arriving_by",
    "question",
}
EXPIRED_DAYS = 8


def _status(code: str) -> tuple[int, dict[str, object]]:
    response = APIClient().get(f"/api/v1/track/{code}/")
    return response.status_code, response.json()


def test_a_booking_gets_one_code_and_keeps_it() -> None:
    booked = create_booked_group(key_prefix="track-code")

    first = booking_tracking_code(booked.group.id)
    second = booking_tracking_code(booked.group.id)

    assert first == second
    assert len(first) == TRACKING_CODE_LENGTH
    assert set(first) <= set(TRACKING_CODE_ALPHABET)
    assert BookingGroup.objects.get(id=booked.group.id).tracking_code == first


def test_anyone_with_the_link_sees_the_status_and_nothing_private() -> None:
    booked = create_booked_group(key_prefix="track-view")
    code = booking_tracking_code(booked.group.id)

    status_code, body = _status(code)

    assert status_code == HTTPStatus.OK
    assert set(body) == _ALLOWED_TOP
    [visit] = body["visits"]  # type: ignore[misc]
    assert set(visit) == _ALLOWED_VISIT
    assert visit["stage"] == VisitStage.BOOKED
    assert visit["professional_first_name"]
    assert " " not in str(visit["professional_first_name"])
    assert body["booking_group_id"] == str(booked.group.id)


def test_the_code_is_read_whatever_its_case() -> None:
    booked = create_booked_group(key_prefix="track-case")
    code = booking_tracking_code(booked.group.id)

    assert _status(code.lower())[0] == HTTPStatus.OK


def test_an_unknown_or_malformed_code_is_not_found() -> None:
    assert _status("ZZZZZZZZZZ")[0] == HTTPStatus.NOT_FOUND
    assert _status("short")[0] == HTTPStatus.NOT_FOUND
    assert _status("0O1I0O1I0O")[0] == HTTPStatus.NOT_FOUND


def test_a_late_visit_says_late() -> None:
    booked = create_booked_group(key_prefix="track-late")
    Booking.objects.filter(id=booked.booking.id).update(late_declared_at=timezone.now())

    [visit] = _status(booking_tracking_code(booked.group.id))[1]["visits"]  # type: ignore[misc]

    assert visit["stage"] == VisitStage.LATE


def test_the_link_stops_working_a_week_after_the_booking_ended() -> None:
    booked = create_booked_group(key_prefix="track-expired")
    code = booking_tracking_code(booked.group.id)
    long_ago = timezone.now() - timedelta(days=EXPIRED_DAYS)
    Booking.objects.filter(id=booked.booking.id).update(
        status=Booking.Status.CANCELLED, updated_at=long_ago
    )
    FulfilmentUnit.objects.filter(id=booked.unit.id).update(
        status=FulfilmentUnit.Status.CANCELLED, updated_at=long_ago
    )

    assert _status(code)[0] == HTTPStatus.NOT_FOUND


def test_a_recently_ended_booking_still_shows() -> None:
    booked = create_booked_group(key_prefix="track-recent")
    code = booking_tracking_code(booked.group.id)
    Booking.objects.filter(id=booked.booking.id).update(status=Booking.Status.CANCELLED)

    status_code, body = _status(code)

    assert status_code == HTTPStatus.OK
    [visit] = body["visits"]  # type: ignore[misc]
    assert visit["stage"] == VisitStage.CANCELLED
    assert visit["professional_first_name"] is None


@override_settings(
    SMS_NOTIFICATIONS_ENABLED=True,
    MSG91_TEMPLATE_IDS={"customer_visit_en_route": "msg91-tmpl"},
)
def test_a_booking_notice_gets_the_link_without_its_writer_knowing() -> None:
    booked = create_booked_group(key_prefix="track-router")

    request_notification(
        recipient_id=booked.customer.id,
        purpose="booking.visit_progress",
        channel=NotificationIntent.Channel.IN_APP,
        audience=NotificationIntent.Audience.CUSTOMER,
        template_code="customer_visit_en_route",
        context={
            "partner_name": "Ravi",
            "service": "Switch repair",
            "target_kind": "BOOKING_GROUP",
            "target_id": str(booked.group.id),
        },
        idempotency_key="track-router-notice",
    )

    [sms] = NotificationIntent.objects.filter(
        recipient=booked.customer,
        channel=NotificationIntent.Channel.SMS,
        template_code="customer_visit_en_route",
    )
    assert (
        sms.context["tracking_code"] == BookingGroup.objects.get(id=booked.group.id).tracking_code
    )
    assert sms.status == NotificationIntent.Status.SENT

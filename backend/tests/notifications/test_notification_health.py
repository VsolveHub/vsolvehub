"""Notification health (`notifications.health`): Operations can see when people are not being told.

The regression: from 26 to 30 November 2026 every WhatsApp copy in production was held back as
`whatsapp_not_opted_in` and no screen said so. A row like that must now come first, marked.
"""

import uuid
from datetime import timedelta
from http import HTTPStatus

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.identity.models import Role, User, UserRole
from apps.notifications.health import notification_health
from apps.notifications.models import NotificationIntent
from tests.helpers import force_role_client

pytestmark = pytest.mark.django_db

Channel = NotificationIntent.Channel
Status = NotificationIntent.Status
HELD_BACK = 6


def _user() -> User:
    return User.objects.create_user(phone_number=f"+919{uuid.uuid4().int % 10**9:09d}")


def _intent(
    user: User, *, code: str, channel: str, status: str, reason: str = ""
) -> NotificationIntent:
    return NotificationIntent.objects.create(
        recipient=user,
        purpose="booking.confirmed",
        channel=channel,
        audience=NotificationIntent.Audience.CUSTOMER,
        template_code=code,
        context={},
        idempotency_key=f"health:{uuid.uuid4()}",
        status=status,
        suppressed_reason=reason,
    )


def _seed() -> None:
    user = _user()
    for _ in range(HELD_BACK):
        _intent(
            user,
            code="customer_booking_confirmed",
            channel=Channel.WHATSAPP,
            status=Status.SUPPRESSED,
            reason="whatsapp_not_opted_in",
        )
    _intent(user, code="customer_booking_confirmed", channel=Channel.WHATSAPP, status=Status.SENT)
    for _ in range(HELD_BACK):
        _intent(user, code="customer_visit_en_route", channel=Channel.IN_APP, status=Status.SENT)


def test_a_channel_holding_notices_back_comes_first_and_says_why() -> None:
    _seed()

    rows = notification_health(since=timezone.now() - timedelta(hours=1))

    first = rows[0]
    assert (first.template_code, first.channel) == ("customer_booking_confirmed", Channel.WHATSAPP)
    assert first.needs_attention
    assert first.suppressed == HELD_BACK
    assert first.suppressed_reasons == {"whatsapp_not_opted_in": HELD_BACK}
    healthy = next(row for row in rows if row.template_code == "customer_visit_en_route")
    assert not healthy.needs_attention
    assert healthy.sent == HELD_BACK


def test_a_few_odd_notices_do_not_raise_the_alarm() -> None:
    user = _user()
    _intent(
        user,
        code="customer_visit_late",
        channel=Channel.SMS,
        status=Status.FAILED,
    )

    [row] = notification_health(since=timezone.now() - timedelta(hours=1))

    assert row.failed == 1
    assert not row.needs_attention


def test_operations_can_read_it_and_nobody_else_can() -> None:
    _seed()
    role, _created = Role.objects.get_or_create(
        code="operations", defaults={"name": "Operations", "is_system": True}
    )
    operator = _user()
    UserRole.objects.create(user=operator, role=role)
    customer = APIClient()
    customer.force_authenticate(_user())

    response = force_role_client(user=operator, role_code="operations").get(
        "/api/v1/operations/notification-health/?hours=2"
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["rows"][0]["needs_attention"] is True
    assert "recipient" not in response.json()["rows"][0]
    forbidden = customer.get("/api/v1/operations/notification-health/")
    assert forbidden.status_code == HTTPStatus.FORBIDDEN

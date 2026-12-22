"""`manage.py send_ring_check`: one ring per kind of job offer, to a partner's phone.

The check before every partner release. Each push must carry the same ring keys a real offer of
that kind carries, and must never look like a real offer a tap could accept.
"""

import uuid
from io import StringIO
from typing import Any
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings

from apps.identity.models import User
from apps.mobile.onesignal_delivery import RING_LABELS

pytestmark = pytest.mark.django_db

SEND = "apps.notifications.onesignal.send_push_to_external_ids"


def _accepted(**_kwargs: Any) -> dict[str, Any]:
    return {"success": True, "notification_id": "os-1", "errors": [], "http_status": 200}


@override_settings(
    ONESIGNAL_PARTNER_APP_ID="partner-app",
    ONESIGNAL_PARTNER_REST_API_KEY="partner-key",
    ONESIGNAL_PARTNER_OFFER_CHANNEL_ID="offers-channel",
)
def test_it_rings_the_phone_once_for_every_kind_of_offer() -> None:
    user = User.objects.create_user(phone_number="+919800000061")
    out = StringIO()
    with patch(SEND, side_effect=_accepted) as send:
        call_command("send_ring_check", "--phone", "98000 00061", "--gap", "0", stdout=out)

    assert send.call_count == len(RING_LABELS)
    labels = []
    for call in send.call_args_list:
        kwargs = call.kwargs
        data = kwargs["data"]
        assert kwargs["external_ids"] == [str(user.pk)]
        assert kwargs["android_channel_id"] == "offers-channel"
        assert data["ring"] is True
        assert data["ring_seconds"] == kwargs["ttl"] == 30
        # A check, not a job: nothing to accept, and no screen claims the tap.
        assert data["ring_buttons"] is False
        assert "buttons" not in kwargs
        assert data["purpose"] == "partner.ring_check"
        # Shaped like a real id, so the phone's ring receipt is ignored rather than refused.
        uuid.UUID(data["offer_id"])
        labels.append(data["ring_label"])
    assert labels == list(RING_LABELS.values())
    assert out.getvalue().count(": sent") == len(RING_LABELS)


def test_an_unknown_phone_number_stops_before_sending_anything() -> None:
    with patch(SEND) as send, pytest.raises(CommandError):
        call_command("send_ring_check", "--phone", "9800000099", "--gap", "0")

    send.assert_not_called()

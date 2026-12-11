"""Every Rides and Pick up & Drop push reaches OneSignal, once (Rides v2 brief D3, §4.2).

The defect: `_deliver_by_onesignal` skips a code with no copy in `push_templates`, and the Rides
wording lived only in the in-app registry, so every Rides push was silently dropped.
"""

import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from django.test import override_settings

from apps.identity.models import User
from apps.mobile.push_templates import registered_push_template_codes, render_push_template
from apps.mobile.services import deliver_push_intent, sweep_pending_push_intents
from apps.notifications.models import NotificationDelivery, NotificationIntent
from apps.notifications.services import request_notification

SEND = "apps.notifications.onesignal.send_push_to_external_ids"
RIDE_ID = "22222222-2222-2222-2222-222222222222"
OFFER_ID = "33333333-3333-3333-3333-333333333333"

_NOTIFY = Path(__file__).resolve().parents[2] / "apps" / "rides" / "notify.py"
#: Every code `notify.py` names, except the SOS notice, which is in-app for Operations only.
RIDES_PUSH_CODES = sorted(
    set(re.findall(r'"((?:rides|parcel)_[a-z_]+)"', _NOTIFY.read_text(encoding="utf-8")))
    - {"rides_sos_raised"}
)
CAPTAIN_TARGETS = {
    "rides_offer_new": {"kind": "RIDE_OFFER", "id": OFFER_ID},
    "parcel_offer_new": {"kind": "RIDE_OFFER", "id": OFFER_ID},
    "rides_cancelled_captain": {"kind": "CAPTAIN_TRIP", "id": RIDE_ID},
}


@pytest.fixture(autouse=True)
def onesignal_channel() -> Iterator[None]:
    with override_settings(
        MOBILE_PUSH_PROVIDER="onesignal",
        ONESIGNAL_PARTNER_APP_ID="partner-app",
        ONESIGNAL_PARTNER_REST_API_KEY="partner-key",
        ONESIGNAL_CUSTOMER_APP_ID="customer-app",
        ONESIGNAL_CUSTOMER_REST_API_KEY="customer-key",
    ):
        yield


def _accepted(**_kwargs: Any) -> dict[str, Any]:
    return {
        "success": True,
        "notification_id": "os-ride-1",
        "errors": [],
        "raw_response": {"id": "os-ride-1"},
        "http_status": 200,
    }


def _context() -> dict[str, object]:
    return {"ride_id": RIDE_ID, "offer_id": OFFER_ID, "partner_name": "Ravi", "amount": "₹74"}


def test_the_codes_were_read_from_notify() -> None:
    assert {"rides_captain_assigned", "parcel_item_not_allowed"} <= set(RIDES_PUSH_CODES)
    assert set(RIDES_PUSH_CODES) <= set(registered_push_template_codes())


@pytest.mark.parametrize("code", RIDES_PUSH_CODES)
def test_each_code_has_its_words_and_opens_its_screen(code: str) -> None:
    copy = render_push_template(template_code=code, context=_context())

    assert copy.title and copy.body
    assert "{" not in copy.title + copy.body
    assert copy.target == CAPTAIN_TARGETS.get(code, {"kind": "RIDE", "id": RIDE_ID})


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("code", RIDES_PUSH_CODES)
def test_each_code_is_sent_once(code: str) -> None:
    user = User.objects.create_user(phone_number="+919800000050")
    captain = code in CAPTAIN_TARGETS
    with patch(SEND, side_effect=_accepted) as send:
        for _ in range(2):  # a retried step records the same event again
            intent = request_notification(
                recipient_id=user.id,
                purpose=f"rides.{code}",
                channel=NotificationIntent.Channel.PUSH,
                audience=NotificationIntent.Audience.PARTNER
                if captain
                else NotificationIntent.Audience.CUSTOMER,
                template_code=code,
                context=_context(),
                idempotency_key=f"rides:{code}:{RIDE_ID}",
            )
        deliver_push_intent(intent_id=intent.id)
        sweep_pending_push_intents()

    assert send.call_count == 1
    assert send.call_args.kwargs["app_id"] == ("partner-app" if captain else "customer-app")
    intent.refresh_from_db()
    assert intent.status == NotificationIntent.Status.SENT
    assert NotificationDelivery.objects.filter(intent=intent).count() == 1

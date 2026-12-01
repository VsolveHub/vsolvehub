"""The WhatsApp opt-in and the receipt that proves it (`identity.services.set_whatsapp_updates`).

Production had one person opted in to WhatsApp on 30 November 2026 because the switch existed only
on the website. The apps now ask at sign-in, at checkout and in settings; every one of those goes
through the same command, which keeps a consent receipt saying when, where and to which wording.
"""

from http import HTTPStatus

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.identity.models import CommunicationPreference, ConsentReceipt, User
from apps.identity.services import (
    WHATSAPP_UPDATES_POLICY_VERSION,
    WHATSAPP_UPDATES_PURPOSE,
    has_whatsapp_choice,
    set_whatsapp_updates,
)
from apps.notifications.whatsapp import has_opted_in

pytestmark = pytest.mark.django_db

PHONE = "+919876543210"


@pytest.fixture(autouse=True)
def clear_rate_limit_cache() -> None:
    cache.clear()


def _receipt(user: User) -> ConsentReceipt:
    return ConsentReceipt.objects.get(
        user=user, purpose=WHATSAPP_UPDATES_PURPOSE, policy_version=WHATSAPP_UPDATES_POLICY_VERSION
    )


def test_turning_it_on_opts_in_with_a_receipt_of_where() -> None:
    user = User.objects.create_user(phone_number=PHONE)

    set_whatsapp_updates(user=user, enabled=True, source="checkout")

    assert has_opted_in(user)
    receipt = _receipt(user)
    assert receipt.source == "checkout"
    assert receipt.withdrawn_at is None


def test_turning_it_off_withdraws_the_receipt_and_on_again_renews_it() -> None:
    user = User.objects.create_user(phone_number=PHONE)
    set_whatsapp_updates(user=user, enabled=True, source="sign_in")

    set_whatsapp_updates(user=user, enabled=False, source="settings")
    assert not has_opted_in(user)
    assert _receipt(user).withdrawn_at is not None

    set_whatsapp_updates(user=user, enabled=True, source="settings")
    assert has_opted_in(user)
    receipt = _receipt(user)
    assert receipt.withdrawn_at is None
    assert receipt.source == "settings"


def test_an_unknown_source_is_refused() -> None:
    user = User.objects.create_user(phone_number=PHONE)

    with pytest.raises(ValueError, match="source"):
        set_whatsapp_updates(user=user, enabled=True, source="somewhere")


def test_the_preferences_endpoint_records_where_the_choice_was_made() -> None:
    user = User.objects.create_user(phone_number=PHONE)
    client = APIClient()
    client.force_authenticate(user)

    response = client.put(
        "/api/v1/auth/privacy/preferences/",
        {
            "channel": "WHATSAPP",
            "purpose": WHATSAPP_UPDATES_PURPOSE,
            "is_enabled": True,
            "consent_source": "checkout",
        },
        format="json",
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["is_enabled"] is True
    assert "consent_source" not in response.json()
    assert _receipt(user).source == "checkout"


def _sign_in(client: APIClient, *, whatsapp_updates: bool | None) -> None:
    issued = client.post(
        "/api/v1/auth/otp/request/",
        {"phone_number": "9876543210", "device_identifier": "device-1"},
        format="json",
    ).json()
    body: dict[str, object] = {
        "challenge_id": issued["challenge_id"],
        "phone_number": PHONE,
        "code": issued["development_code"],
        "device_identifier": "device-1",
    }
    if whatsapp_updates is not None:
        body["whatsapp_updates"] = whatsapp_updates
    response = client.post("/api/v1/auth/otp/verify/", body, format="json")
    assert response.status_code == HTTPStatus.OK, response.json()


def test_the_sign_in_switch_opts_a_new_person_in() -> None:
    _sign_in(APIClient(), whatsapp_updates=True)

    user = User.objects.get(phone_number=PHONE)
    assert has_opted_in(user)
    assert _receipt(user).source == "sign_in"


def test_the_sign_in_switch_never_undoes_an_earlier_choice() -> None:
    user = User.objects.create_user(phone_number=PHONE)
    set_whatsapp_updates(user=user, enabled=False, source="settings")

    _sign_in(APIClient(), whatsapp_updates=True)

    assert not has_opted_in(user)


def test_signing_in_without_the_switch_makes_no_choice() -> None:
    _sign_in(APIClient(), whatsapp_updates=None)

    user = User.objects.get(phone_number=PHONE)
    assert not has_whatsapp_choice(user)
    assert not CommunicationPreference.objects.filter(user=user).exists()

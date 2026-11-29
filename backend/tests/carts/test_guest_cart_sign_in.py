"""A cart built signed out is still there after signing in, on the website and in the app.

Django's `login()` renews an anonymous session's key, and the cart is filed under a hash of
that key. These sign in through the real OTP endpoints, not `force_authenticate`, because the
renewed key is exactly what a forced login skips.
"""

from http import HTTPStatus

import pytest
from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.catalog.models import ServiceVariant

pytestmark = pytest.mark.django_db

PHONE = "9876543210"


@pytest.fixture(autouse=True)
def clear_rate_limit_cache() -> None:
    cache.clear()


def _guest_with_one_item() -> tuple[APIClient, str]:
    call_command("seed_technician_catalog")
    variant = ServiceVariant.objects.get(service__slug="switch-socket-repair")
    guest = APIClient()
    cart = guest.get("/api/v1/cart/").json()
    added = guest.post(
        "/api/v1/cart/items/",
        {
            "expected_cart_version": cart["version"],
            "variant_id": str(variant.id),
            "quantity": 1,
            "scope": {"quantity": 1},
        },
        format="json",
    ).json()
    assert [item["variant_id"] for item in added["items"]] == [str(variant.id)]
    return guest, str(variant.id)


def _issue_otp(client: APIClient) -> dict[str, object]:
    issued = client.post(
        "/api/v1/auth/otp/request/",
        {"phone_number": PHONE, "device_identifier": "install-1"},
        format="json",
    )
    assert issued.status_code == HTTPStatus.ACCEPTED
    body: dict[str, object] = issued.json()
    return body


def test_the_website_keeps_a_signed_out_cart_through_sign_in() -> None:
    client, variant_id = _guest_with_one_item()
    issued = _issue_otp(client)
    verified = client.post(
        "/api/v1/auth/otp/verify/",
        {
            "challenge_id": issued["challenge_id"],
            "phone_number": PHONE,
            "code": issued["development_code"],
        },
        format="json",
    )
    assert verified.status_code == HTTPStatus.OK

    cart = client.get("/api/v1/cart/")

    assert cart.status_code == HTTPStatus.OK
    assert [item["variant_id"] for item in cart.json()["items"]] == [variant_id]


def test_the_app_keeps_a_signed_out_cart_through_sign_in() -> None:
    # Signed out, the app sends the session cookie; signed in, only the bearer token.
    guest, variant_id = _guest_with_one_item()
    issued = _issue_otp(guest)
    verified = guest.post(
        "/api/v1/auth/mobile/otp/verify/",
        {
            "challenge_id": issued["challenge_id"],
            "phone_number": "+919876543210",
            "code": issued["development_code"],
            "device_identifier": "install-1",
            "device_label": "Pixel 7 · Android 14",
        },
        format="json",
    )
    assert verified.status_code == HTTPStatus.OK
    token = verified.json()["session_token"]

    cart = APIClient().get("/api/v1/cart/", HTTP_AUTHORIZATION=f"Bearer {token}")

    assert cart.status_code == HTTPStatus.OK
    assert [item["variant_id"] for item in cart.json()["items"]] == [variant_id]

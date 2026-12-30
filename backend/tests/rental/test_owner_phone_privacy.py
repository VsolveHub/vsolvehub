"""An owner's phone number reaches Operations only, never a public or customer response."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

from apps.rental.models import RentalAsset
from tests.rental.conftest import role_client
from tests.rental.test_cancel_booking import _booked, rental_world  # noqa: F401

User = get_user_model()


def _phone(world) -> str:
    return world["partner"].user.phone_number


@pytest.mark.django_db
def test_signed_out_browse_and_detail_hide_the_owner_phone(rental_world):  # noqa: F811
    asset = _booked(rental_world).asset
    client = APIClient()
    browse = client.get("/api/v1/rentals")
    detail = client.get(f"/api/v1/rentals/{asset.id}")

    assert browse.status_code == status.HTTP_200_OK
    assert str(asset.id) in [row["id"] for row in browse.json()]
    assert detail.status_code == status.HTTP_200_OK
    for response in (browse, detail):
        assert "partner_phone" not in response.content.decode()
        assert _phone(rental_world) not in response.content.decode()


@pytest.mark.django_db
def test_operations_still_sees_the_owner_phone(rental_world):  # noqa: F811
    asset = _booked(rental_world).asset
    ops = User.objects.create(phone_number="+919922230044", full_name="Ops Phone")
    client = role_client(ops, "operations")

    listed = client.get("/api/v1/ops/rentals")
    row = next(item for item in listed.data["results"] if item["id"] == str(asset.id))
    assert row["partner_phone"] == _phone(rental_world)

    moderated = client.post(
        f"/api/v1/ops/rentals/{asset.id}/moderate",
        {"action": "REMOVE", "reason": "privacy test"},
        format="json",
    )
    assert moderated.status_code == status.HTTP_200_OK
    assert moderated.data["partner_phone"] == _phone(rental_world)
    assert RentalAsset.objects.get(id=asset.id).moderation_status != "APPROVED"

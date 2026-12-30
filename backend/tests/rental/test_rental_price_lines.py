"""The price shown before renting is the price on the booking, line for line."""

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.rental.models import RentalAsset, RentalPlatformFeeVersion
from apps.rental.services import create_asset, create_booking
from tests.rental.conftest import role_client

DAILY_RATE = 50_037
DEPOSIT = 100_000

pytestmark = pytest.mark.django_db

URL = "/api/v1/rentals/estimate"


def _asset(world, *, quantity=1) -> RentalAsset:
    asset = create_asset(
        partner=world["partner"],
        variant_id=world["variant"].id,
        title="Stage lights",
        daily_rate_paise=DAILY_RATE,
        deposit_paise=DEPOSIT,
        quantity_available=quantity,
    )
    # Publishing needs photos and a review, which have their own tests.
    RentalAsset.objects.filter(id=asset.id).update(
        moderation_status="APPROVED", current_status="ACTIVE"
    )
    return asset


def test_the_estimate_is_what_the_booking_charges(rental_world) -> None:
    RentalPlatformFeeVersion.objects.all().delete()
    RentalPlatformFeeVersion.objects.create(
        version=1,
        percent=7,
        effective_from=timezone.now() - timedelta(days=1),
        approval_reference="TEST-1",
    )
    asset = _asset(rental_world, quantity=2)
    start = timezone.localdate() + timedelta(days=3)
    dates = {"start_date": start, "end_date": start + timedelta(days=2), "quantity": 2}

    # Anyone browsing may ask, signed in or not.
    shown = APIClient().get(URL, {"asset_id": str(asset.id), **dates})

    assert shown.status_code == 200, shown.json()
    body = shown.json()
    assert sum(line["amount_paise"] for line in body["lines"]) == body["total_paise"]
    # Two items for two days, and 7% on the rent only. No whole-rupee rounding.
    rent = DAILY_RATE * 2 * 2
    assert body["total_paise"] == rent + round(rent * 0.07) + DEPOSIT * 2

    booking = create_booking(customer=rental_world["customer"], asset_id=asset.id, **dates)
    mine = role_client(rental_world["customer"], "CUSTOMER").get("/api/v1/me/rentals")
    assert mine.status_code == 200, mine.json()
    rows = mine.json() if isinstance(mine.json(), list) else mine.json()["results"]
    row = next(row for row in rows if row["id"] == str(booking.id))
    assert row["price_lines"] == body["lines"]
    assert row["amount_due_paise"] == body["total_paise"]


def test_dates_the_wrong_way_round_are_refused(rental_world) -> None:
    asset = _asset(rental_world)
    day = timezone.localdate() + timedelta(days=3)
    response = APIClient().get(URL, {"asset_id": str(asset.id), "start_date": day, "end_date": day})
    assert response.status_code == 400

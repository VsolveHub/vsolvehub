"""A7 closure: open bookings block both parties; pending deletion removes supply."""

from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.identity.account_deletion import (
    AccountDeletionRefusedError,
    cancel_deletion_on_sign_in,
    request_account_deletion,
)
from apps.rental.models import AssetReservation, RentalAsset, RentalBooking, RentalDeposit
from apps.rental.services import RentalStateError, create_asset, create_booking, public_assets

pytestmark = pytest.mark.django_db


def _asset(world: dict[str, Any]) -> RentalAsset:
    asset = create_asset(
        partner=world["partner"],
        variant_id=world["variant"].id,
        title="Deletion rental",
        daily_rate_paise=50000,
    )
    RentalAsset.objects.filter(pk=asset.pk).update(moderation_status="APPROVED")
    return asset


@pytest.mark.parametrize("side", ["owner", "customer"])
def test_open_rental_blocks_account_deletion(rental_world: dict[str, Any], side: str) -> None:
    asset = _asset(rental_world)
    start = timezone.localdate() + timedelta(days=1)
    reservation = AssetReservation.objects.create(
        asset=asset, start_date=start, end_date=start + timedelta(days=1)
    )
    deposit = RentalDeposit.objects.create(amount_paise=0)
    booking = RentalBooking.objects.create(
        asset=asset,
        customer=rental_world["customer"],
        reservation=reservation,
        deposit=deposit,
        start_date=start,
        end_date=start + timedelta(days=1),
        price_paise=50000,
    )
    with pytest.raises(AccountDeletionRefusedError):
        request_account_deletion(user=rental_world[side], current_session_key=None)
    RentalBooking.objects.filter(pk=booking.pk).update(status=RentalBooking.Status.RETURNED)
    request_account_deletion(user=rental_world[side], current_session_key=None)


def test_pending_deletion_hides_rentals_and_refuses_saved_link_booking(
    rental_world: dict[str, Any],
) -> None:
    asset = _asset(rental_world)
    assert public_assets().filter(pk=asset.pk).exists()
    request_account_deletion(user=rental_world["owner"], current_session_key=None)
    assert not public_assets().filter(pk=asset.pk).exists()
    start = timezone.localdate() + timedelta(days=1)
    with pytest.raises(RentalStateError):
        create_booking(
            customer=rental_world["customer"],
            asset_id=asset.pk,
            start_date=start,
            end_date=start + timedelta(days=1),
        )
    cancel_deletion_on_sign_in(rental_world["owner"])
    assert public_assets().filter(pk=asset.pk).exists()

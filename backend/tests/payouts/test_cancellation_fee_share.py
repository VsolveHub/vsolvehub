"""The Partner's share of a cancellation fee the Customer keeps, written to their ledger.

The brief's example (docs/pricing-gst-revamp/README.md): a `less-than-2-hours` cancellation keeps
₹99.00 and ₹50.00 of it goes to the Partner as a ledger earning. The share is frozen on the quote's
cancellation snapshot, so these tests set it on the band before the booking is made.
"""

from datetime import timedelta
from typing import Any

import pytest
from django.core.management import call_command
from django.db import transaction
from django.utils import timezone

from apps.commerce.models import Booking
from apps.fulfilment.cancellation import cancel_booking, operations_cancel_booking
from apps.identity.models import Role, User, UserRole
from apps.payouts.models import PartnerLedgerEntry
from apps.payouts.services import (
    _freeze_unpaid_earning,
    record_cancellation_fee_share,
    release_payout_hold,
)
from apps.pricing.models import CancellationPolicyBand
from tests.fulfilment import conftest as booked_helpers
from tests.fulfilment.conftest import BookedGroup, create_booked_group

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

FEE_PAISE = 9_900
SHARE_PAISE = 5_000


def _booked(key: str, monkeypatch: pytest.MonkeyPatch, *, minutes_ahead: int) -> BookedGroup:
    """A paid booking whose quote carries the brief's partner shares, starting soon."""

    def seed_then_set_shares(*args: Any, **kwargs: Any) -> None:
        call_command(*args, **kwargs)
        for code, share in (("less-than-2-hours", SHARE_PAISE), ("verified-arrival", 10_000)):
            CancellationPolicyBand.objects.filter(code=code).update(partner_share_paise=share)

    monkeypatch.setattr(booked_helpers, "call_command", seed_then_set_shares)
    booked = create_booked_group(key_prefix=key)
    unit = booked.unit
    unit.requested_start = timezone.now() + timedelta(minutes=minutes_ahead)
    unit.save(update_fields=("requested_start",))
    return booked


def _shares(booking: Booking) -> list[PartnerLedgerEntry]:
    return list(
        PartnerLedgerEntry.objects.filter(idempotency_key=f"cancellation-share:{booking.id}")
    )


def _cancel(booked: BookedGroup, key: str) -> None:
    booking = booked.booking
    cancel_booking(
        booking_id=booking.id,
        customer_id=booked.customer.id,
        expected_version=booking.version,
        reason="plans changed",
        idempotency_key=key,
    )


def test_a_late_cancellation_pays_the_partner_their_share_of_the_fee(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booked = _booked("share-late", monkeypatch, minutes_ahead=30)

    _cancel(booked, "share-late-key")

    [entry] = _shares(booked.booking)
    assert entry.kind == PartnerLedgerEntry.Kind.EARNING
    assert entry.partner_id == booked.booking.partner_id
    assert (entry.gross_paise, entry.commission_paise, entry.net_paise) == (
        FEE_PAISE,
        FEE_PAISE - SHARE_PAISE,
        SHARE_PAISE,
    )
    assert entry.idempotency_key == f"cancellation-share:{booked.booking.id}"


def test_the_share_is_written_once_however_often_it_is_asked_for(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booked = _booked("share-once", monkeypatch, minutes_ahead=30)
    _cancel(booked, "share-once-key")
    booking = Booking.objects.get(id=booked.booking.id)

    again = record_cancellation_fee_share(
        booking=booking, unit=booked.unit, band_code="less-than-2-hours", fee_paise=FEE_PAISE
    )

    assert again is not None
    assert len(_shares(booking)) == 1


def test_a_band_with_no_partner_share_writes_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    # Five hours out is the `24-to-2-hours` band: a fee is kept, but its partner share is ₹0.
    booked = _booked("share-zero", monkeypatch, minutes_ahead=5 * 60)

    _cancel(booked, "share-zero-key")

    assert _shares(booked.booking) == []


def test_a_cancellation_with_no_fee_writes_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    booked = _booked("share-free", monkeypatch, minutes_ahead=3 * 24 * 60)

    _cancel(booked, "share-free-key")

    assert _shares(booked.booking) == []


def _operator() -> User:
    user = User.objects.create_user(phone_number="+919840000077", full_name="Ops Person")
    role, _created = Role.objects.get_or_create(code="operations", defaults={"name": "Operations"})
    UserRole.objects.create(user=user, role=role)
    return user


@pytest.mark.parametrize(
    ("full_refund", "expected_net"), [(False, SHARE_PAISE), (True, None)], ids=["keeps", "waives"]
)
def test_operations_cancelling_pays_the_share_only_when_the_fee_is_kept(
    monkeypatch: pytest.MonkeyPatch, full_refund: bool, expected_net: int | None
) -> None:
    booked = _booked(f"share-ops-{full_refund}", monkeypatch, minutes_ahead=30)
    booking = booked.booking

    operations_cancel_booking(
        booking_id=booking.id,
        operator=_operator(),
        expected_version=booking.version,
        reason="Customer changed their mind at the last minute",
        full_refund=full_refund,
        idempotency_key=f"share-ops-{full_refund}-key",
    )

    entries = _shares(booking)
    if expected_net is None:
        assert entries == []
    else:
        assert [entry.net_paise for entry in entries] == [expected_net]


def test_the_share_is_not_a_booking_earning(monkeypatch: pytest.MonkeyPatch) -> None:
    booked = _booked("share-nolink", monkeypatch, minutes_ahead=30)

    _cancel(booked, "share-nolink-key")

    [entry] = _shares(booked.booking)
    assert entry.booking_id is None
    assert entry.calculation_snapshot["booking_id"] == str(booked.booking.id)


def test_the_share_is_capped_at_what_is_actually_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    from apps.fulfilment.cancellation import cancel as cancel_module  # noqa: PLC0415

    booked = _booked("share-capped", monkeypatch, minutes_ahead=30)
    real = cancel_module.refundable_unit_allocations

    def only_four_thousand_left(**kwargs: Any) -> Any:
        parts = real(**kwargs)
        if kwargs.get("for_update", True) is False or not parts:
            return parts
        # The fee was worked out on the whole price; only ₹40.00 is actually left to keep.
        return [(parts[0][0], 4_000)]

    monkeypatch.setattr(cancel_module, "refundable_unit_allocations", only_four_thousand_left)

    _cancel(booked, "share-capped-key")

    [entry] = _shares(booked.booking)
    assert (entry.gross_paise, entry.net_paise) == (4_000, 4_000)
    assert entry.commission_paise == 0


def test_a_share_written_on_a_held_booking_is_freed_when_the_hold_is_lifted(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booked = _booked("share-held", monkeypatch, minutes_ahead=30)
    Booking.objects.filter(id=booked.booking.id).update(payout_hold=True)
    booking = Booking.objects.get(id=booked.booking.id)

    share = record_cancellation_fee_share(
        booking=booking, unit=booked.unit, band_code="less-than-2-hours", fee_paise=FEE_PAISE
    )
    assert share is not None
    assert share.status == PartnerLedgerEntry.Status.PENDING

    release_payout_hold(booking_id=booking.id)

    share.refresh_from_db()
    assert share.status == PartnerLedgerEntry.Status.AVAILABLE


def test_a_hold_placed_after_the_share_freezes_it_too(monkeypatch: pytest.MonkeyPatch) -> None:
    booked = _booked("share-freeze", monkeypatch, minutes_ahead=30)
    share = record_cancellation_fee_share(
        booking=booked.booking,
        unit=booked.unit,
        band_code="less-than-2-hours",
        fee_paise=FEE_PAISE,
    )
    assert share is not None
    assert share.status == PartnerLedgerEntry.Status.AVAILABLE

    with transaction.atomic():
        _freeze_unpaid_earning(booking_id=booked.booking.id, rental_booking_id=None)

    share.refresh_from_db()
    assert share.status == PartnerLedgerEntry.Status.PENDING

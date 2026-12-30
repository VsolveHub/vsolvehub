"""On the road: more days, running late and calls for help."""

from datetime import time, timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.commerce.models import PaymentAttempt, Refund
from apps.payouts.models import PartnerLedgerEntry
from apps.rental.models import RentalBooking, RentalPickupDay
from apps.rental.vehicles import returns, road
from apps.rental.vehicles.models import (
    RentalExtension,
    RentalIncident,
    VehicleBooking,
)
from tests.rental.vehicles.booking_helpers import book
from tests.rental.vehicles.test_handover import (
    MINE,
    THEIRS,
    code_of,
    driver,
    paid,
    photo_storage,
    ready,
    told,
)
from tests.rental.vehicles.test_returns import Return, out

# Fixtures shared with the handover and the return.
__all__ = ["driver", "out", "paid", "photo_storage", "ready"]

pytestmark = pytest.mark.django_db

OPS = "/api/v1/ops/rentals/vehicles/cases"


@pytest.fixture(autouse=True)
def open_all_day(live: Any) -> None:
    """These rentals start "an hour ago", so their return time follows the clock.

    Open day and night here, or the tests would fail whenever they run outside opening hours.
    """
    RentalPickupDay.objects.filter(partner=live.asset.partner).update(
        opens_at=time(0), closes_at=time.max
    )


def mine(out: Return, path: str) -> str:
    return f"{MINE}/{out.booking.pk}{path}"


def theirs(out: Return, path: str) -> str:
    return f"{THEIRS}/{out.booking.pk}{path}"


def rental(out: Return) -> VehicleBooking:
    return VehicleBooking.objects.get(pk=out.booking.pk)


def ended(out: Return, ago: timedelta) -> None:
    """The return time was this long ago, with a late fee of 150 rupees an hour."""
    now = timezone.now()
    VehicleBooking.objects.filter(pk=out.booking.pk).update(
        starts_at=now - ago - timedelta(days=2),
        ends_at=now - ago,
        late_fee_per_hour_paise=15_000,
    )


def agreed(out: Return) -> RentalExtension:
    asked = out.customer.post(mine(out, "/extension"), {"days": 1}, format="json")
    assert asked.status_code == 200, asked.content
    extension = RentalExtension.objects.get()
    answer = out.partner.post(
        theirs(out, f"/extensions/{extension.pk}"), {"approve": True}, format="json"
    )
    assert answer.status_code == 200, answer.content
    return RentalExtension.objects.get()


def test_the_return_time_moves_only_when_the_extension_is_paid(out: Return) -> None:
    before = rental(out).ends_at
    # The extension is charged the platform fee the booking was made with.
    RentalBooking.objects.filter(pk=out.booking.pk).update(platform_fee_percent=5)
    extension = agreed(out)
    assert (extension.rent_paise, extension.fee_paise) == (250_000, 12_500)
    assert rental(out).ends_at == before
    held = RentalBooking.objects.get(pk=out.booking.pk).reservation
    assert held.ends_at == before + timedelta(days=1)

    paying = out.customer.post(mine(out, "/extension/pay"))
    assert paying.status_code == 200, paying.content
    attempt = PaymentAttempt.objects.get(pk=paying.json()["id"])
    assert attempt.amount_paise == 262_500
    road.complete_extension_payment(payment_attempt_id=attempt.pk)
    road.complete_extension_payment(payment_attempt_id=attempt.pk)

    assert rental(out).ends_at == before + timedelta(days=1)
    assert rental(out).days == 3
    out.inspect()
    assert out.earned(PartnerLedgerEntry.Kind.EARNING) == 750_000


def test_an_unpaid_extension_lapses_and_late_money_goes_back(out: Return) -> None:
    before = rental(out).ends_at
    agreed(out)
    attempt_id = out.customer.post(mine(out, "/extension/pay")).json()["id"]
    RentalExtension.objects.update(expires_at=timezone.now())

    assert road.lapse_extensions() == 1
    assert road.lapse_extensions() == 0
    assert RentalBooking.objects.get(pk=out.booking.pk).reservation.ends_at == before
    # Only collected money can go back, and a payment is marked collected before it is used.
    PaymentAttempt.objects.filter(pk=attempt_id).update(status=PaymentAttempt.Status.CAPTURED)
    road.complete_extension_payment(payment_attempt_id=attempt_id)

    assert rental(out).ends_at == before
    assert Refund.objects.filter(payment_attempt_id=attempt_id).exists()


def test_an_extension_into_the_next_booking_is_refused(out: Return, driver: Any, live: Any) -> None:
    # The start helper moved the rental's own times; move its hold on the calendar with them.
    held = RentalBooking.objects.get(pk=out.booking.pk).reservation
    type(held).objects.filter(pk=held.pk).update(
        starts_at=rental(out).starts_at, ends_at=rental(out).ends_at
    )
    # Pickups are on the hour or half hour; this rental was made to start "an hour ago".
    soon = (rental(out).ends_at + timedelta(hours=4)).replace(minute=0, second=0, microsecond=0)
    book(driver, live, starts_at=soon)
    refused = out.customer.post(mine(out, "/extension"), {"days": 1}, format="json")
    assert code_of(refused) == "extension_booked_next"
    assert not RentalExtension.objects.exists()


@pytest.mark.parametrize(
    ("late", "fee"),
    [
        (timedelta(minutes=59), 0),
        (timedelta(hours=2), 15_000),  # The first hour is free.
        (timedelta(hours=2, minutes=5), 30_000),
    ],
)
def test_only_the_time_after_the_free_hour_is_charged(
    out: Return, late: timedelta, fee: int
) -> None:
    ended(out, late - timedelta(seconds=30))
    booked = rental(out)
    assert returns.late_of(booked, booked.ends_at + late)["fee_paise"] == fee


def test_the_late_fee_is_added_to_the_charges(out: Return) -> None:
    ended(out, timedelta(hours=2))
    out.customer.post(out.mine())
    out.inspect(km=24600)

    charges = out.claim().json()["charges"]

    assert [(row["kind"], row["amount_paise"]) for row in charges] == [("LATE_FEE", 15_000)]


def test_a_late_vehicle_can_be_reported_once(out: Return) -> None:
    early = out.partner.post(theirs(out, "/overdue"))
    assert code_of(early) == "incident_not_late"
    ended(out, timedelta(hours=2))

    out.partner.post(theirs(out, "/overdue"))
    out.partner.post(theirs(out, "/overdue"))

    assert RentalIncident.objects.filter(kind="NOT_RETURNED").count() == 1


def test_an_accident_reaches_the_top_of_operations_list(out: Return, ops: Any) -> None:
    for kind in ("LOST_KEY", "ACCIDENT", "ACCIDENT"):
        body = {"kind": kind, "description": "At the signal"}
        assert out.customer.post(mine(out, "/cases"), body, format="json").status_code == 200

    listed = ops.get(OPS).json()

    assert [case["kind"] for case in listed] == ["ACCIDENT", "LOST_KEY"]
    assert told("rental_vehicle_incident_reported") == 2
    accident = listed[0]["id"]
    assert ops.post(f"{OPS}/{accident}/take").status_code == 204
    closing = {"resolution": "TOWED", "note": "Taken to the garage"}
    assert ops.post(f"{OPS}/{accident}/resolve", closing, format="json").status_code == 204
    again = ops.post(f"{OPS}/{accident}/resolve", closing, format="json")
    assert code_of(again) == "incident_resolved"


def test_a_vehicle_that_is_not_out_takes_no_report(paid: Any) -> None:
    body = {"kind": "BREAKDOWN", "description": "Will not start"}
    url = f"{MINE}/{paid.booking.pk}/cases"
    assert code_of(paid.customer.post(url, body, format="json")) == "road_not_on_rent"

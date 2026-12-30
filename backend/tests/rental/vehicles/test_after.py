"""After a rental: fines and tolls, ratings, the receipt and the dashboard."""

from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.payouts.models import PartnerLedgerEntry
from apps.rental.models import RentalBooking
from apps.rental.services import create_booking, handover_booking, return_booking
from apps.rental.vehicles import after, dashboard, receipts
from apps.rental.vehicles.models import RentalFine, RentalReview, VehicleBooking
from tests.rental.test_transport_flow import _asset as make_tool
from tests.rental.vehicles.booking_helpers import pay
from tests.rental.vehicles.test_handover import (
    MINE,
    THEIRS,
    code_of,
    driver,
    paid,
    photo_storage,
    ready,
)
from tests.rental.vehicles.test_returns import Return, out

__all__ = ["driver", "out", "paid", "photo_storage", "ready"]  # Shared fixtures.

pytestmark = pytest.mark.django_db


def back(out: Return) -> None:
    """Returned with nothing to ask for, an hour after it was collected."""
    VehicleBooking.objects.filter(pk=out.booking.pk).update(
        handed_over_at=timezone.now() - timedelta(hours=2)
    )
    out.inspect()
    out.claim()


def add_fine(out: Return, **changes: Any) -> Any:
    body = {
        "kind": "TRAFFIC",
        "occurred_at": (timezone.now() - timedelta(hours=1)).isoformat(),
        "place": "Madhapur Main Road",
        "amount_paise": 50_000,
        "photo_ids": out.photos(angles=("OTHER",)),
        **changes,
    }
    return out.partner.post(f"{THEIRS}/{out.booking.pk}/fines", body, format="json")


def mine(out: Return, path: str) -> str:
    return f"{MINE}/{out.booking.pk}/{path}"


def adjustments(out: Return) -> int:
    rows = PartnerLedgerEntry.objects.filter(
        partner=out.booking.asset.partner, idempotency_key__startswith="rental-fine:"
    )
    return sum(row.net_paise for row in rows)


def test_a_fine_is_dated_inside_the_rental_and_has_a_photo(out: Return) -> None:
    back(out)
    late = (timezone.now() + timedelta(days=1)).isoformat()
    assert code_of(add_fine(out, occurred_at=late)) == "fine_outside_rental"
    assert code_of(add_fine(out, photo_ids=[])) == "fine_proof_required"
    assert not RentalFine.objects.exists()


def test_no_fine_after_thirty_days(out: Return) -> None:
    back(out)
    VehicleBooking.objects.filter(pk=out.booking.pk).update(
        returned_at=timezone.now() - timedelta(days=31), return_reported_at=None
    )
    assert code_of(add_fine(out)) == "fine_closed"


def test_a_paid_fine_reaches_the_partner_once(out: Return) -> None:
    back(out)
    fine = add_fine(out).json()["fines"][0]
    add_fine(out, occurred_at=fine["occurred_at"])
    assert RentalFine.objects.count() == 1

    paying = out.customer.post(mine(out, f"fines/{fine['id']}/pay"))
    assert paying.status_code == 200, paying.content
    attempt = PaymentAttempt.objects.get(pk=paying.json()["id"])
    after.complete_fine_payment(payment_attempt_id=attempt.pk)
    after.complete_fine_payment(payment_attempt_id=attempt.pk)

    assert RentalFine.objects.get().status == "PAID"
    assert adjustments(out) == 50_000


def test_a_lowered_fine_opens_a_payment_for_the_new_amount(out: Return) -> None:
    back(out)
    fine = add_fine(out).json()["fines"][0]
    pay_it = mine(out, f"fines/{fine['id']}/pay")
    first = out.customer.post(pay_it).json()["id"]
    assert out.customer.post(pay_it).json()["id"] == first
    body = {"reason": "INCORRECT", "note": "The notice says 200"}
    out.customer.post(mine(out, f"fines/{fine['id']}/dispute"), body, format="json")
    url = f"/api/v1/ops/rentals/vehicles/fines/{fine['id']}/decision"
    assert out.ops.post(url, {"approved_paise": 20_000}, format="json").status_code == 204

    second = out.customer.post(pay_it).json()["id"]

    assert second != first
    assert PaymentAttempt.objects.get(pk=second).amount_paise == 20_000


def test_operations_decides_a_disputed_fine_and_never_more(out: Return) -> None:
    back(out)
    fine = add_fine(out).json()["fines"][0]
    body = {"reason": "INCORRECT", "note": "I was not there"}
    done = out.customer.post(mine(out, f"fines/{fine['id']}/dispute"), body, format="json")
    assert done.json()["fines"][0]["status"] == "DISPUTED"

    url = f"/api/v1/ops/rentals/vehicles/fines/{fine['id']}/decision"
    assert out.ops.post(url, {"approved_paise": 60_000}, format="json").status_code == 400
    assert out.ops.post(url, {"approved_paise": 0}, format="json").status_code == 204
    assert RentalFine.objects.get().status == "DISMISSED"
    assert out.customer.post(mine(out, f"fines/{fine['id']}/pay")).status_code == 400


def test_one_rating_a_side_only_once_complete_and_it_can_be_hidden(out: Return) -> None:
    stars = {"vehicle_score": 5, "partner_score": 4, "comment": "Clean car"}
    early = out.customer.post(mine(out, "review"), stars, format="json")
    assert code_of(early) == "review_not_open"

    back(out)
    out.customer.post(mine(out, "review"), stars, format="json")
    out.customer.post(mine(out, "review"), {**stars, "vehicle_score": 1}, format="json")
    review = RentalReview.objects.get()
    assert review.vehicle_score == 5
    assert after.rating_of(review.vehicle)["average"] == 5.0

    url = f"/api/v1/ops/rentals/vehicles/reviews/{review.pk}/visibility"
    assert out.ops.post(url, {"hidden": True}, format="json").status_code == 400
    body = {"hidden": True, "reason": "Abusive"}
    assert out.ops.post(url, body, format="json").status_code == 204
    assert after.rating_of(review.vehicle)["count"] == 0


def test_the_receipt_matches_the_payments(out: Return) -> None:
    out.inspect()
    charge = out.damage(120_000).json()["charges"][0]
    out.reply(charge["id"])
    booking = RentalBooking.objects.get(pk=out.booking.pk)
    data = receipts.receipt_data(booking)

    paid_now = booking.deposit.payment_attempt
    assert data["paid_paise"] == paid_now.gateway_amount_paise + paid_now.wallet_reserved_paise
    assert data["deposit_returned_paise"] == out.refunded()
    assert data["final_cost_paise"] == data["paid_paise"] - out.refunded()
    assert receipts.receipt_pdf(booking).startswith(b"%PDF")


def test_no_receipt_while_the_vehicle_is_out(out: Return) -> None:
    got = out.customer.get(mine(out, "receipt"))
    assert code_of(got) == "receipt_not_ready"


def test_the_dashboard_counts_match_the_bookings(out: Return) -> None:
    partner = out.booking.asset.partner
    data = dashboard.dashboard_of(partner)
    assert (data["on_rent"], data["reserved"], data["available"]) == (1, 0, data["vehicles"] - 1)

    back(out)
    data = dashboard.dashboard_of(partner)
    assert (data["on_rent"], data["attention"]) == (0, [])
    assert data["earned_paise"] > 0


def test_a_tool_has_no_fines_ratings_or_dashboard(rental_world: Any) -> None:
    tool = make_tool(rental_world)
    day = timezone.localdate() + timedelta(days=3)
    booking = pay(
        create_booking(
            customer=rental_world["customer"],
            asset_id=tool.pk,
            start_date=day,
            end_date=day + timedelta(days=1),
        )
    )
    owner = rental_world["partner"]
    handover_booking(booking=booking, partner=owner, pin=booking.handover_pin_hash)
    return_booking(booking=booking, partner=owner)

    data = dashboard.dashboard_of(owner)
    assert (data["vehicles"], data["attention"], data["today"]) == (0, [], [])
    assert data["earned_paise"] == 0
    assert not RentalFine.objects.exists() and not RentalReview.objects.exists()

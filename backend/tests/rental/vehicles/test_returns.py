"""Taking a vehicle back: the plan's money rows, the deadlines, and tools unchanged."""

from datetime import timedelta
from typing import Any

import pytest
from django.db.models import Sum
from django.utils import timezone

from apps.commerce.models import PaymentAttempt, Refund
from apps.payouts.models import PartnerLedgerEntry
from apps.rental.models import RentalBooking, RentalDeposit
from apps.rental.services import (
    RentalStateError,
    create_booking,
    dispute_deposit,
    handover_booking,
    release_deposit,
    return_booking,
)
from apps.rental.vehicles import bookings, conditions, returns
from apps.rental.vehicles.models import RentalCharge, VehicleBooking
from tests.rental.test_transport_flow import _asset as make_tool
from tests.rental.vehicles.booking_helpers import book, pay
from tests.rental.vehicles.test_handover import (
    CAR_ANGLES,
    MINE,
    PHOTO,
    THEIRS,
    Handover,
    code_of,
    driver,
    paid,
    photo_storage,
    ready,
    told,
)

__all__ = ["driver", "paid", "photo_storage", "ready"]  # Fixtures shared with the handover.

pytestmark = pytest.mark.django_db


class Return:
    """Both sides of one rental that is out, through the real addresses."""

    def __init__(self, handed: Handover, ops: Any) -> None:
        self.booking = handed.booking
        self.partner = handed.partner
        self.customer = handed.customer
        self.ops = ops

    def theirs(self, path: str = "") -> str:
        return f"{THEIRS}/{self.booking.pk}/return{path}"

    def mine(self, path: str = "") -> str:
        return f"{MINE}/{self.booking.pk}/return{path}"

    def photos(self, side: str = "PARTNER", angles: tuple[str, ...] = CAR_ANGLES) -> list[str]:
        booking = bookings.vehicle_bookings().get(pk=self.booking.pk)
        return [
            str(
                conditions.start_upload(
                    rental=booking.vehicle_rental, taken_by=side, angle=angle, **PHOTO
                ).photo.pk
            )
            for angle in angles
        ]

    def inspect(self, *, km: int = 24980, fuel: int = 100) -> Any:
        body = {"odometer_km": km, "fuel_percent": fuel, "photo_ids": self.photos()}
        return self.partner.post(self.theirs("/inspection"), body, format="json")

    def claim(self, *claims: dict[str, Any]) -> Any:
        return self.partner.post(self.theirs("/charges"), {"claims": list(claims)}, format="json")

    def damage(self, amount_paise: int) -> Any:
        return self.claim(
            {
                "kind": "DAMAGE",
                "amount_paise": amount_paise,
                "note": "Rear bumper scrape",
                "photo_ids": self.photos(angles=("OTHER",)),
            }
        )

    def reply(self, charge_id: str, *, accept: bool = True, **changes: Any) -> Any:
        body = {"accept": accept, **changes}
        return self.customer.post(self.mine(f"/charges/{charge_id}/reply"), body, format="json")

    def dispute(self, charge_id: str) -> Any:
        return self.reply(charge_id, accept=False, reason="ALREADY_PRESENT", note="It was there")

    def decide(self, charge_id: str, approved_paise: int) -> Any:
        return self.ops.post(
            f"/api/v1/ops/rentals/vehicles/charges/{charge_id}/decision",
            {"approved_paise": approved_paise},
            format="json",
        )

    def seen(self) -> Any:
        return self.customer.get(self.mine()).json()

    def deposit(self) -> RentalDeposit:
        return RentalBooking.objects.get(pk=self.booking.pk).deposit

    def refunded(self) -> int:
        rows = Refund.objects.filter(payment_attempt_id=self.deposit().payment_attempt_id)
        return rows.aggregate(total=Sum("amount_paise"))["total"] or 0

    def earned(self, kind: str) -> int:
        rows = PartnerLedgerEntry.objects.filter(partner=self.booking.asset.partner, kind=kind)
        return rows.aggregate(total=Sum("net_paise"))["total"] or 0

    def extra(self) -> int:
        return self.earned(PartnerLedgerEntry.Kind.ADJUSTMENT)


@pytest.fixture
def out(ready: Handover, ops: Any) -> Return:
    ready.check()
    ready.record()
    ready.enter(ready.answer().json()["code"])
    assert ready.status() == "HANDOVER"
    return Return(ready, ops)


def test_nothing_to_ask_gives_the_whole_deposit_back(out: Return) -> None:
    assert out.inspect().json()["step"] == "INSPECTION"
    assert out.earned(PartnerLedgerEntry.Kind.EARNING) == 500_000
    assert out.refunded() == 0  # Held until the partner says.

    done = out.claim().json()

    assert (done["step"], done["refund_paise"], done["deposit_used_paise"]) == (
        "SETTLED",
        300_000,
        0,
    )
    assert out.refunded() == 300_000
    assert out.deposit().status == RentalDeposit.Status.RELEASED
    # A second tap moves nothing.
    assert out.claim().status_code == 200
    assert out.refunded() == 300_000


def test_accepted_damage_comes_out_of_the_deposit(out: Return) -> None:
    out.inspect()
    charge = out.damage(120_000).json()["charges"][0]
    assert out.refunded() == 0
    assert told("rental_vehicle_charges_sent") == 1

    done = out.reply(charge["id"]).json()

    assert (done["step"], done["refund_paise"]) == ("SETTLED", 180_000)
    assert out.refunded() == 180_000
    assert out.extra() == 120_000
    # A retry of the same answer changes nothing.
    assert out.reply(charge["id"]).status_code == 200
    assert (out.refunded(), out.extra()) == (180_000, 120_000)


def test_operations_approves_part_of_a_disputed_claim_and_never_more(out: Return) -> None:
    out.inspect()
    charge = out.damage(120_000).json()["charges"][0]

    assert out.dispute(charge["id"]).json()["step"] == "REVIEW"
    assert out.refunded() == 0
    queue = out.ops.get("/api/v1/ops/rentals/vehicles/charges").json()
    assert [row["charge"]["id"] for row in queue] == [charge["id"]]
    assert code_of(out.decide(charge["id"], 120_001)) == "return_approved_above_claim"

    assert out.decide(charge["id"], 60_000).status_code == 204

    assert out.refunded() == 240_000
    assert out.extra() == 60_000
    assert out.deposit().status == RentalDeposit.Status.PARTIALLY_CONSUMED


def test_charges_above_the_deposit_leave_a_balance_paid_before_the_next_vehicle(
    out: Return, driver: Any, live: Any
) -> None:
    out.inspect()
    charge = out.damage(380_000).json()["charges"][0]

    done = out.reply(charge["id"]).json()

    assert (done["step"], done["refund_paise"], done["balance_paise"]) == ("BALANCE", 0, 80_000)
    assert (out.refunded(), out.extra()) == (0, 300_000)  # The rest only once it is paid.
    with pytest.raises(RentalStateError) as refused:
        book(driver, live, starts_at=timezone.now() + timedelta(days=10))
    assert refused.value.code == "vehicle_balance_due"

    paying = out.customer.post(out.mine("/pay"))
    assert paying.status_code == 200, paying.content
    attempt = PaymentAttempt.objects.get(pk=paying.json()["id"])
    assert attempt.amount_paise == 80_000
    assert out.customer.post(out.mine("/pay")).json()["id"] == str(attempt.pk)
    returns.complete_charge_payment(payment_attempt_id=attempt.pk)
    returns.complete_charge_payment(payment_attempt_id=attempt.pk)

    assert out.seen()["step"] == "SETTLED"
    assert out.extra() == 380_000


def test_extra_distance_is_worked_out_from_the_two_readings(out: Return) -> None:
    out.inspect(km=24580 + 650)  # 300 km a day for 2 days, at 12 rupees beyond.

    done = out.claim().json()

    assert done["step"] == "REPLY"
    assert [(row["kind"], row["amount_paise"]) for row in done["charges"]] == [
        ("EXTRA_KM", 50 * 1200)
    ]


def test_claims_are_checked_against_the_record(out: Return) -> None:
    assert code_of(out.claim()) == "return_inspect_first"
    assert code_of(out.inspect(km=100)) == "return_odometer_low"
    out.inspect(fuel=100)
    fuel = {"kind": "FUEL", "amount_paise": 40_000}
    assert code_of(out.claim(fuel)) == "return_fuel_not_short"
    bare = {"kind": "DAMAGE", "amount_paise": 40_000}
    assert code_of(out.claim(bare)) == "return_evidence_required"


def test_a_partner_who_does_nothing_in_time_asks_for_nothing(out: Return) -> None:
    out.customer.post(out.mine())
    assert returns.pass_return_deadlines() == 0
    VehicleBooking.objects.filter(pk=out.booking.pk).update(
        return_reported_at=timezone.now() - timedelta(hours=9)
    )

    assert returns.pass_return_deadlines() == 1
    assert returns.pass_return_deadlines() == 0

    assert out.seen()["step"] == "SETTLED"
    assert out.refunded() == 300_000


def test_a_vehicle_that_is_not_back_is_not_refunded_on_the_customers_word(out: Return) -> None:
    out.customer.post(out.mine())
    out.partner.post(out.theirs("/not-returned"))
    VehicleBooking.objects.filter(pk=out.booking.pk).update(
        starts_at=timezone.now() - timedelta(days=3), ends_at=timezone.now() - timedelta(days=1)
    )

    assert returns.pass_return_deadlines() == 0
    assert out.refunded() == 0


def test_an_unanswered_charge_goes_to_operations(out: Return) -> None:
    out.inspect()
    charge = out.damage(120_000).json()["charges"][0]
    VehicleBooking.objects.filter(pk=out.booking.pk).update(reply_due_at=timezone.now())

    assert returns.pass_return_deadlines() == 1

    row = RentalCharge.objects.get(pk=charge["id"])
    assert (row.status, row.dispute_reason) == ("DISPUTED", "NO_REPLY")
    assert out.refunded() == 0
    assert code_of(out.reply(charge["id"])) == "return_reply_closed"


def test_the_tools_deposit_actions_refuse_a_vehicle(out: Return) -> None:
    out.inspect()
    booking = RentalBooking.objects.get(pk=out.booking.pk)
    partner = booking.asset.partner
    for act in (
        lambda: release_deposit(booking=booking, partner=partner),
        lambda: dispute_deposit(booking=booking, partner=partner, reason="x", consume_paise=1),
    ):
        with pytest.raises(RentalStateError) as refused:
            act()
        assert refused.value.code == "rental_is_vehicle"
    assert out.refunded() == 0


def test_a_tool_keeps_its_own_return_and_deposit(rental_world: Any) -> None:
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

    assert returns.pass_return_deadlines() == 0
    assert release_deposit(booking=booking, partner=owner).status == RentalDeposit.Status.RELEASED

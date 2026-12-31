"""A completed visit priced with GST on top pays the Partner the whole job less one commission.

The earning is worked out from the quote's frozen snapshot. A visit booked under the new rule has
`tax_basis` EXCLUSIVE in it, so no GST comes out of the Partner's money: the ledger line's gross is
what was delivered, the commission is VSolveHub's 20% within its floor and cap, and the net is the
difference. The same visit under an old snapshot still has its GST taken out first.
"""

from typing import Any

import pytest
from django.core.management import call_command

from apps.carts.models import Quote, QuoteLine
from apps.commerce.models import Booking
from apps.fulfilment.completion import confirm_completion, submit_completion
from apps.payouts.models import PartnerLedgerEntry
from apps.payouts.services import estimated_booking_earning
from tests.carts.test_gst_on_top import _switch_to_gst_on_top
from tests.fulfilment import conftest as booked_helpers
from tests.fulfilment.test_completion import _in_progress_booking
from tests.fulfilment.test_completion_settles_earnings import _all_outcomes, _entries

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

NEW_RULE: dict[str, Any] = {
    "tax_basis": "EXCLUSIVE",
    "service_gst_basis_points": 500,
    "service_gst_base": "JOB_VALUE",
    "gst_rate_basis_points": 1_800,
    "commission_basis_points": 2_000,
    "commission_floor_paise": 2_000,
    "commission_cap_paise": 50_000,
}


def _completed(key_prefix: str, *, rule: dict[str, Any] | None) -> Booking:
    """A booking taken through to a confirmed completion.

    With `rule`, its quote's frozen snapshot is first set to it: settlement reads nothing but the
    snapshot, so that is what makes it a booking made under the new rule.
    """

    booked = _in_progress_booking(key_prefix)
    booking = booked.booking
    if rule is not None:
        quote = booking.fulfilment_unit.quote_unit.quote
        Quote.objects.filter(id=quote.id).update(
            pricing_policy_snapshot={**quote.pricing_policy_snapshot, **rule}
        )
    submit_completion(
        booking_id=booking.id,
        partner_id=booked.partner.id,
        notes="All done.",
        safety_damage_declared=False,
        outcomes=_all_outcomes(booking, "COMPLETED"),
        expected_version=booking.version,
    )
    booking.refresh_from_db()
    confirm_completion(
        booking_id=booking.id,
        customer_id=booking.customer_id,
        expected_version=booking.version,
    )
    booking.refresh_from_db()
    return booking


def _the_earning(booking: Booking) -> PartnerLedgerEntry:
    (entry,) = _entries(booking)
    return entry


def test_no_gst_comes_out_of_the_partners_money_when_it_is_on_top() -> None:
    booking = _completed("gst-top-earning", rule=NEW_RULE)

    entry = _the_earning(booking)
    delivered = entry.calculation_snapshot["delivered_including_gst_paise"]

    assert entry.gross_paise == delivered
    assert entry.calculation_snapshot["gst_paise"] == 0
    assert entry.calculation_snapshot["tax_basis"] == "EXCLUSIVE"


def test_the_commission_is_twenty_percent_within_the_floor_and_the_cap() -> None:
    entry = _the_earning(_completed("gst-top-commission", rule=NEW_RULE))

    expected = min(50_000, max(2_000, entry.gross_paise * 2_000 // 10_000), entry.gross_paise)

    assert entry.commission_paise == expected
    assert entry.net_paise == entry.gross_paise - entry.commission_paise


def test_the_estimate_shown_before_the_job_is_the_same_rule() -> None:
    booking = _completed("gst-top-estimate", rule=NEW_RULE)
    quote_unit = booking.fulfilment_unit.quote_unit

    estimate = estimated_booking_earning(booking)

    assert estimate is not None
    assert estimate.gross_paise == (
        quote_unit.task_subtotal_paise + quote_unit.minimum_visit_adjustment_paise
    )
    assert estimate.net_paise == estimate.gross_paise - estimate.commission_paise


@pytest.mark.parametrize("gst_on_top", [False, True], ids=["gst inside", "gst on top"])
def test_the_partner_is_paid_what_the_offer_promised(
    gst_on_top: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The platform fee and the GST are lines of the visit, and tasks in its completion report,
    but never the Partner's money. Both used to be paid out with the job."""

    if gst_on_top:

        def seed_then_switch(*args: Any, **kwargs: Any) -> None:
            call_command(*args, **kwargs)
            _switch_to_gst_on_top()

        monkeypatch.setattr(booked_helpers, "call_command", seed_then_switch)
    booking = _completed(f"pay-as-promised-{gst_on_top}", rule=None)
    kinds = set(booking.fulfilment_unit.lines.values_list("kind", flat=True))
    assert QuoteLine.Kind.PLATFORM_FEE_ALLOCATION in kinds
    assert (QuoteLine.Kind.TAX in kinds) is gst_on_top

    promised = estimated_booking_earning(booking)
    paid = _the_earning(booking)

    assert promised is not None
    assert (paid.gross_paise, paid.commission_paise, paid.net_paise) == (
        promised.gross_paise,
        promised.commission_paise,
        promised.net_paise,
    )


def test_a_visit_booked_the_old_way_still_has_its_gst_taken_out_first() -> None:
    entry = _the_earning(_completed("gst-old-earning", rule=None))

    assert entry.calculation_snapshot["tax_basis"] == "INCLUSIVE"
    assert entry.calculation_snapshot["gst_paise"] > 0
    assert entry.gross_paise == (
        entry.calculation_snapshot["delivered_including_gst_paise"]
        - entry.calculation_snapshot["gst_paise"]
    )

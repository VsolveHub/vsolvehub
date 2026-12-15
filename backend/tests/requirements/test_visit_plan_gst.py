"""The GST inside a visit plan, to the paisa (docs/pricing-gst-revamp/README.md, section 3).

The Customer pays ₹99, ₹199 or ₹299 with the taxes already in. Each professional gets 80% of their
share, rounded down. VSolveHub's taxable part and the two taxes come from `visit_share_tax`.
"""

import pytest

from apps.commerce.documents.sources import access_receipt_spec
from apps.requirements.pricing import share_amounts, split_share, visit_share_tax

VENDOR_BASIS_POINTS = 8_000


@pytest.mark.parametrize(
    ("share", "pro_gets", "vsolvehub_part", "gst_5", "gst_18"),
    [
        (9_900, 7_920, 1_288, 460, 232),
        (9_950, 7_960, 1_294, 463, 233),
        (9_968, 7_974, 1_297, 464, 233),
        (9_966, 7_972, 1_297, 464, 233),
    ],
    ids=["99", "199-each", "299-first", "299-others"],
)
def test_the_brief_rows(
    share: int, pro_gets: int, vsolvehub_part: int, gst_5: int, gst_18: int
) -> None:
    payout, _platform = split_share(
        amount_paise=share, vendor_payout_basis_points=VENDOR_BASIS_POINTS
    )
    tax = visit_share_tax(share_paise=share, vendor_payout_paise=payout)

    assert payout == pro_gets
    assert (tax.taxable_paise, tax.gst_5_paise, tax.gst_18_paise) == (vsolvehub_part, gst_5, gst_18)


@pytest.mark.parametrize("price", [9_900, 19_900, 29_900])
def test_the_plan_prices_split_into_the_brief_shares(price: int) -> None:
    sizes = {9_900: 1, 19_900: 2, 29_900: 3}
    shares = share_amounts(price_paise=price, plan_size=sizes[price])

    assert sum(shares) == price
    assert (
        shares
        == {
            9_900: [9_900],
            19_900: [9_950, 9_950],
            29_900: [9_968, 9_966, 9_966],
        }[price]
    )


def _tax_of(share: int) -> tuple[int, int, int, int]:
    payout, _platform = split_share(
        amount_paise=share, vendor_payout_basis_points=VENDOR_BASIS_POINTS
    )
    tax = visit_share_tax(share_paise=share, vendor_payout_paise=payout)
    return payout, tax.taxable_paise, tax.gst_18_paise, tax.gst_5_paise


@pytest.mark.parametrize("share", [9_900, 9_950, 9_968, 9_966])
def test_the_5_percent_is_within_a_paisa_on_the_real_plan_shares(share: int) -> None:
    payout, taxable, _gst_18, gst_5 = _tax_of(share)

    assert abs(gst_5 - (payout + taxable) * 5 / 100) <= 1


@pytest.mark.parametrize("share", range(9_000, 11_000, 7))
def test_the_parts_always_add_back_to_the_share(share: int) -> None:
    payout, taxable, gst_18, gst_5 = _tax_of(share)

    assert payout + taxable + gst_18 + gst_5 == share
    # The 5% is what is left after two roundings, so across other prices it can sit a hair over
    # one paisa from 5% of the work; it never drifts by two.
    assert abs(gst_5 - (payout + taxable) * 5 / 100) < 2


def test_the_receipt_says_what_gst_is_inside_only_when_the_issuer_is_registered(
    settings: object,
) -> None:
    note = "includes GST ₹6.92 (5% ₹4.60 · 18% ₹2.32)"

    settings.DOCUMENT_ISSUER_GSTIN = ""  # type: ignore[attr-defined]
    unregistered = access_receipt_spec(
        number="M2A-1",
        purpose="Your site visits",
        amount_paise=9_900,
        paid_at=None,
        buyer_name="A",
        tax_note=note,
    )
    settings.DOCUMENT_ISSUER_GSTIN = "36AAAAA0000A1Z5"  # type: ignore[attr-defined]
    registered = access_receipt_spec(
        number="M2A-1",
        purpose="Your site visits",
        amount_paise=9_900,
        paid_at=None,
        buyer_name="A",
        tax_note=note,
    )

    assert unregistered.lines[0].note == ""
    assert registered.lines[0].note == note
    assert registered.lines[0].amount == unregistered.lines[0].amount == "₹99.00"

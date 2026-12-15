"""GST added on top of a price: the rounding and the CGST / SGST split.

The rows are the brief's fixed-price table (docs/pricing-gst-revamp/README.md, section 3). Each
visit has two tax lines: 5% on the whole job price (GST section 9(5)), and 18% on VSolveHub's own
part, which is the commission plus the ₹29 platform fee. Every figure is in paise and has to match
to the paisa.
"""

import pytest

from apps.pricing.tax import exclusive_gst_paise, split_cgst_sgst

JOB_GST_BASIS_POINTS = 500
OUR_GST_BASIS_POINTS = 1_800
PLATFORM_FEE_PAISE = 2_900

# (job price, commission, 5% line, its CGST, SGST, 18% line, its CGST, SGST)
BRIEF_ROWS = [
    (4_900, 2_000, 245, 122, 123, 882, 441, 441),
    (9_900, 2_000, 495, 247, 248, 882, 441, 441),
    (14_900, 2_980, 745, 372, 373, 1_058, 529, 529),
    (49_900, 9_980, 2_495, 1_247, 1_248, 2_318, 1_159, 1_159),
    (129_900, 25_980, 6_495, 3_247, 3_248, 5_198, 2_599, 2_599),
    (399_900, 50_000, 19_995, 9_997, 9_998, 9_522, 4_761, 4_761),
]


@pytest.mark.parametrize("row", BRIEF_ROWS)
def test_the_two_tax_lines_of_a_visit_match_the_brief(row: tuple[int, ...]) -> None:
    job, commission, job_tax, job_cgst, job_sgst, our_tax, our_cgst, our_sgst = row

    assert exclusive_gst_paise(job, JOB_GST_BASIS_POINTS) == job_tax
    assert split_cgst_sgst(job_tax) == (job_cgst, job_sgst)
    our_part = commission + PLATFORM_FEE_PAISE
    assert exclusive_gst_paise(our_part, OUR_GST_BASIS_POINTS) == our_tax
    assert split_cgst_sgst(our_tax) == (our_cgst, our_sgst)


def test_an_exact_half_paisa_rounds_up() -> None:
    # 5% of 10 paise is 0.5 paise.
    assert exclusive_gst_paise(10, JOB_GST_BASIS_POINTS) == 1
    # 5% of 9 paise is 0.45 paise, which rounds down.
    assert exclusive_gst_paise(9, JOB_GST_BASIS_POINTS) == 0


def test_no_rate_or_no_amount_means_no_tax() -> None:
    assert exclusive_gst_paise(10_000, 0) == 0
    assert exclusive_gst_paise(0, OUR_GST_BASIS_POINTS) == 0
    assert exclusive_gst_paise(-100, OUR_GST_BASIS_POINTS) == 0


def test_an_even_line_splits_into_equal_halves() -> None:
    assert split_cgst_sgst(882) == (441, 441)


def test_an_odd_paisa_goes_to_sgst() -> None:
    assert split_cgst_sgst(245) == (122, 123)
    assert split_cgst_sgst(1) == (0, 1)


def test_the_halves_always_add_up_to_the_line() -> None:
    for tax in range(1_000):
        cgst, sgst = split_cgst_sgst(tax)
        assert cgst + sgst == tax
        assert sgst - cgst in (0, 1)

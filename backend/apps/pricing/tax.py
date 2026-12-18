"""The GST inside a home-visit price, and what is left of it for the work itself.

Home-visit prices are shown and charged *including* GST (`apps.carts.planning.pricing`). That
GST is owed to the government, not earned by anybody, so a Partner's earning and V Solve Hub's
commission are both worked out on the price *before* GST. Settling on the GST-inclusive amount
paid the tax away to the Partner and left V Solve Hub to fund it from its commission, which
lost money on every visit large enough to reach the commission cap.

Policies with `tax_basis = EXCLUSIVE` work the other way (docs/pricing-gst-revamp): the Partner
is paid the job price less one commission, GST is added on top, and VSolveHub pays it. Those
lines use `exclusive_gst_paise` and `split_cgst_sgst`; the inclusive helpers stay for old bookings,
which are never re-priced.
"""


def inclusive_gst_paise(gross_paise: int, gst_basis_points: int) -> int:
    """The GST contained in a GST-inclusive amount, rounded half-up as checkout rounds it."""

    if gst_basis_points <= 0 or gross_paise <= 0:
        return 0
    return (gross_paise * gst_basis_points + (10_000 + gst_basis_points) // 2) // (
        10_000 + gst_basis_points
    )


def pre_gst_paise(gross_paise: int, gst_basis_points: int) -> int:
    """A GST-inclusive amount with its GST taken out: the value of the work itself."""

    return gross_paise - inclusive_gst_paise(gross_paise, gst_basis_points)


def exclusive_gst_paise(base_paise: int, gst_basis_points: int) -> int:
    """The GST charged on top of `base_paise`, rounded half-up to the paisa."""

    if gst_basis_points <= 0 or base_paise <= 0:
        return 0
    return (base_paise * gst_basis_points + 5_000) // 10_000


def split_cgst_sgst(tax_paise: int) -> tuple[int, int]:
    """One tax line as (CGST, SGST): equal halves, and an odd paisa goes to SGST.

    Every visit is in Telangana, so the tax is always CGST + SGST, never IGST. The line is rounded
    first (see `exclusive_gst_paise`) and only then split, so the two halves always add up to it.
    """

    cgst = tax_paise // 2
    return cgst, tax_paise - cgst


def gst_kept_after_refund_paise(charged_paise: int, refunded_paise: int, gst_paise: int) -> int:
    """GST remaining after cumulative refunds, with integer half-up rounding."""
    if charged_paise <= 0 or gst_paise <= 0:
        return 0
    refunded = min(max(refunded_paise, 0), charged_paise)
    returned = (2 * gst_paise * refunded + charged_paise) // (2 * charged_paise)
    return gst_paise - returned

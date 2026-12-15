"""One visit's price when GST is added on top, and when it is still inside the price.

The fixed-price rows are the brief's table (docs/pricing-gst-revamp/README.md, section 3); every
figure is in paise and has to match to the paisa. The old way must not move: a policy with GST
inside, or a frozen snapshot from before the new fields existed, prices exactly as it did.
"""

from typing import Any

import pytest

from apps.pricing.models import PricingPolicy
from apps.pricing.snapshots import pricing_policy_snapshot
from apps.pricing.visit_price import commission_paise, earning_base_paise, price_visit

FEE_PAISE = 2_900
MINIMUM_PAISE = 4_900


def _policy(**overrides: object) -> PricingPolicy:
    values: dict[str, Any] = {
        "code": "m1-technician",
        "version": 2,
        "minimum_service_subtotal_paise": MINIMUM_PAISE,
        "tax_basis": PricingPolicy.TaxBasis.EXCLUSIVE,
        "service_gst_basis_points": 500,
        "gst_rate_basis_points": 1_800,
        "platform_fee_mode": PricingPolicy.PlatformFeeMode.FIXED,
        "platform_fee_value": FEE_PAISE,
        "commission_basis_points": 2_000,
        "commission_floor_paise": 2_000,
        "commission_cap_paise": 50_000,
    }
    values.update(overrides)
    return PricingPolicy(**values)


def _old_policy() -> PricingPolicy:
    """The policy every booking was made under before the switch: GST inside, 18% commission."""

    return _policy(
        version=1,
        tax_basis=PricingPolicy.TaxBasis.INCLUSIVE,
        service_gst_basis_points=0,
        commission_basis_points=1_800,
        commission_floor_paise=3_000,
    )


def _snapshot(policy: PricingPolicy, *, drop: tuple[str, ...] = ()) -> dict[str, Any]:
    """A policy as a quote froze it, less any fields an older snapshot did not have."""

    return {k: v for k, v in pricing_policy_snapshot(policy).items() if k not in drop}


# (job price, commission, partner gets, 5% line, 18% line, total taxes, customer pays)
BRIEF_ROWS = [
    (4_900, 2_000, 2_900, 245, 882, 1_127, 8_927),
    (9_900, 2_000, 7_900, 495, 882, 1_377, 14_177),
    (14_900, 2_980, 11_920, 745, 1_058, 1_803, 19_603),
    (49_900, 9_980, 39_920, 2_495, 2_318, 4_813, 57_613),
    (129_900, 25_980, 103_920, 6_495, 5_198, 11_693, 144_493),
    (399_900, 50_000, 349_900, 19_995, 9_522, 29_517, 432_317),
]


@pytest.mark.parametrize("row", BRIEF_ROWS)
def test_a_visit_matches_the_brief_to_the_paisa(row: tuple[int, ...]) -> None:
    job, commission, partner, job_tax, our_tax, taxes, customer_pays = row

    price = price_visit(task_subtotal_paise=job, policy=_policy())

    assert price.commission_paise == commission
    assert price.partner_share_paise == partner
    assert price.platform_fee_paise == FEE_PAISE
    assert price.service_tax_paise == job_tax
    assert price.platform_tax_paise == our_tax
    assert price.tax_paise == taxes
    assert price.total_paise == customer_pays
    assert not price.tax_inclusive


def test_a_job_below_the_minimum_is_topped_up_and_the_top_up_is_priced_as_job() -> None:
    price = price_visit(task_subtotal_paise=3_000, policy=_policy())

    assert price.minimum_adjustment_paise == 1_900
    assert price.total_paise == 8_927  # the same as a ₹49 job


def test_a_cart_of_two_visits_adds_up_with_a_fee_each() -> None:
    first = price_visit(task_subtotal_paise=49_900, policy=_policy())
    second = price_visit(task_subtotal_paise=14_900, policy=_policy())

    assert first.total_paise + second.total_paise == 77_216  # ₹772.16


def test_the_commission_is_never_more_than_the_job() -> None:
    price = price_visit(task_subtotal_paise=4_900, policy=_policy(commission_floor_paise=10_000))

    assert price.commission_paise == 4_900
    assert price.partner_share_paise == 0


def test_the_job_gst_can_be_worked_on_the_partners_share_instead() -> None:
    price = price_visit(
        task_subtotal_paise=49_900,
        policy=_policy(service_gst_base=PricingPolicy.ServiceGstBase.PARTNER_SHARE),
    )

    assert price.service_tax_paise == 1_996  # 5% of the partner's 39,920


def test_a_snapshot_prices_a_visit_the_same_as_its_policy() -> None:
    policy = _policy()

    assert price_visit(task_subtotal_paise=49_900, policy=_snapshot(policy)) == price_visit(
        task_subtotal_paise=49_900, policy=policy
    )


# --- The old way does not move ----------------------------------------------------------------


def test_a_policy_with_gst_inside_still_prices_the_old_way() -> None:
    price = price_visit(task_subtotal_paise=49_900, policy=_old_policy())

    assert price.tax_inclusive
    assert price.total_paise == 49_900 + FEE_PAISE
    assert price.tax_paise == 8_054  # 18% inside ₹528, rounded half-up
    assert (price.service_tax_paise, price.platform_tax_paise) == (0, 0)


def test_a_booking_from_before_the_switch_still_settles_the_old_way() -> None:
    # A snapshot with no `tax_basis` is an old booking: GST inside, none on the job.
    old = _snapshot(
        _old_policy(), drop=("tax_basis", "service_gst_basis_points", "service_gst_base")
    )

    price = price_visit(task_subtotal_paise=49_900, policy=old)

    assert price.tax_inclusive
    assert price.partner_share_paise == 34_677  # ₹346.77, not ₹399.20


def test_a_snapshot_missing_a_price_input_is_refused_not_guessed() -> None:
    broken = _snapshot(_policy(), drop=("commission_cap_paise",))

    with pytest.raises(KeyError):
        price_visit(task_subtotal_paise=49_900, policy=broken)


def test_work_worth_less_than_nothing_is_refused() -> None:
    with pytest.raises(ValueError, match="less than nothing"):
        price_visit(task_subtotal_paise=-1, policy=_policy())


# --- What a Partner earns: the base and the commission the offer and the settlement share -------


@pytest.mark.parametrize("row", BRIEF_ROWS)
def test_the_partner_is_paid_the_whole_job_less_one_commission_when_gst_is_on_top(
    row: tuple[int, ...],
) -> None:
    job, commission, partner, *_ = row
    rule = _snapshot(_policy())

    base = earning_base_paise(work_paise=job, policy=rule)

    assert base == job  # no GST comes out of the Partner's money
    assert commission_paise(base_paise=base, policy=rule) == commission
    assert base - commission == partner


def test_the_gst_inside_an_old_price_is_still_taken_out_before_the_partner_is_paid() -> None:
    rule = _snapshot(_old_policy())

    base = earning_base_paise(work_paise=49_900, policy=rule)

    assert base == 42_288  # ₹499 less the 18% GST inside it
    assert base - commission_paise(base_paise=base, policy=rule) == 34_677  # ₹346.77


def test_a_snapshot_with_no_tax_basis_is_an_old_booking() -> None:
    old = _snapshot(
        _old_policy(), drop=("tax_basis", "service_gst_basis_points", "service_gst_base")
    )

    assert earning_base_paise(work_paise=49_900, policy=old) == 42_288


def test_an_old_style_snapshot_without_a_gst_rate_is_refused_not_guessed() -> None:
    with pytest.raises(KeyError):
        earning_base_paise(work_paise=49_900, policy={"commission_basis_points": 1_800})


def test_the_commission_is_held_to_the_floor_the_cap_and_the_base() -> None:
    rule = _snapshot(_policy())

    assert commission_paise(base_paise=4_900, policy=rule) == 2_000  # ₹20 floor
    assert commission_paise(base_paise=399_900, policy=rule) == 50_000  # ₹500 cap
    assert commission_paise(base_paise=1_500, policy=rule) == 1_500  # never more than the base

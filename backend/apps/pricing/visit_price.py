"""What one professional visit costs: the single rule every home-visit price follows.

A *visit* is one professional's trip to the Customer. Everything the Customer pays for a home
visit is worked out per visit, in this order:

1. **The work** — the task rates of the lines that professional does.
2. **The minimum visit charge** — a top-up to `minimum_service_subtotal_paise` when the work is
   worth less, because a trip below that floor is not worth making.
3. **The platform fee** — `platform_fee_value` for every visit when the mode is `FIXED` (₹29 a
   visit: a carpenter and a plumber are two visits and two fees), or that many basis points of
   the visit's service value when it is `PERCENTAGE`.
4. **GST** — depends on the policy's `tax_basis`:
   - `INCLUSIVE` (every booking made before the switch): already inside the total, extracted
     with `inclusive_gst_paise` for the receipt.
   - `EXCLUSIVE`: added on top, as two lines. `service_tax_paise` is the rate on the job itself
     (GST section 9(5), 5%), and `platform_tax_paise` is the rate on VSolveHub's part (the
     commission plus the platform fee, 18%). The Partner's share never has GST taken from it.

The commission and the Partner's share are returned too, so the offer and the settlement can use
this one rule instead of repeating it.

## Why one function

The cart estimate (`carts.pricing_preview`) and the priced plan the Customer actually pays
(`carts.planning.pricing`) each used to do this arithmetic themselves, and they drifted: the cart
applied the minimum visit charge once to the whole basket while the plan applied it to every
visit, and the plan charged one platform fee for the whole booking and split it across the
visits. A two-professional cart therefore showed one price and charged another. Both now call
`price_visit`, so the only way the cart and the checkout can differ is a real difference — a
visit the planner had to split between two professionals, or a rate that changed in between.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from apps.pricing.models import PricingPolicy
from apps.pricing.tax import exclusive_gst_paise, inclusive_gst_paise, pre_gst_paise

__all__ = [
    "VisitPrice",
    "commission_paise",
    "earning_base_paise",
    "platform_fee_per_visit_paise",
    "policy_rule",
    "price_visit",
]

_BASIS_POINTS = 10_000

# The policy fields the rule reads. A frozen snapshot (`Quote.pricing_policy_snapshot`) carries
# these same names, so one function prices a visit from either.
_REQUIRED_FIELDS = (
    "minimum_service_subtotal_paise",
    "gst_rate_basis_points",
    "platform_fee_mode",
    "platform_fee_value",
    "commission_basis_points",
    "commission_floor_paise",
    "commission_cap_paise",
)


@dataclass(frozen=True, slots=True)
class VisitPrice:
    """One visit's money, every figure in paise. `total_paise` includes `tax_paise`.

    `tax_inclusive` says where the tax sits. When it is true the tax is already inside
    `task_subtotal + minimum + platform fee`, and `service_tax_paise` / `platform_tax_paise` are 0.
    When it is false the Customer pays the tax on top, and `tax_paise` is the sum of the two lines.
    `partner_share_paise` is what the Partner is owed for the visit: the job less the commission.
    """

    task_subtotal_paise: int
    minimum_adjustment_paise: int
    platform_fee_paise: int
    commission_paise: int
    partner_share_paise: int
    tax_inclusive: bool
    service_tax_paise: int
    platform_tax_paise: int
    tax_paise: int
    total_paise: int


def price_visit(
    *, task_subtotal_paise: int, policy: PricingPolicy | Mapping[str, Any]
) -> VisitPrice:
    """What one professional's visit costs under `policy`, a live policy or its frozen snapshot."""

    if task_subtotal_paise < 0:
        raise ValueError("A visit's work cannot be worth less than nothing.")
    rule = policy_rule(policy)
    minimum_adjustment = max(0, int(rule["minimum_service_subtotal_paise"]) - task_subtotal_paise)
    job_paise = task_subtotal_paise + minimum_adjustment
    fee_value = int(rule["platform_fee_value"])
    if rule["platform_fee_mode"] == PricingPolicy.PlatformFeeMode.FIXED:
        platform_fee = fee_value
    else:
        platform_fee = job_paise * fee_value // _BASIS_POINTS

    exclusive = rule["tax_basis"] == PricingPolicy.TaxBasis.EXCLUSIVE
    gst_basis_points = int(rule["gst_rate_basis_points"])
    commission_base = earning_base_paise(work_paise=job_paise, policy=rule)
    commission = commission_paise(base_paise=commission_base, policy=rule)
    partner_share = commission_base - commission

    if exclusive:
        job_tax_base = partner_share if rule["service_gst_base"] == "PARTNER_SHARE" else job_paise
        service_tax = exclusive_gst_paise(job_tax_base, int(rule["service_gst_basis_points"]))
        platform_tax = exclusive_gst_paise(commission + platform_fee, gst_basis_points)
        tax = service_tax + platform_tax
        total = job_paise + platform_fee + tax
    else:
        service_tax = platform_tax = 0
        total = job_paise + platform_fee
        tax = inclusive_gst_paise(total, gst_basis_points)
    return VisitPrice(
        task_subtotal_paise=task_subtotal_paise,
        minimum_adjustment_paise=minimum_adjustment,
        platform_fee_paise=platform_fee,
        commission_paise=commission,
        partner_share_paise=partner_share,
        tax_inclusive=not exclusive,
        service_tax_paise=service_tax,
        platform_tax_paise=platform_tax,
        tax_paise=tax,
        total_paise=total,
    )


def earning_base_paise(*, work_paise: int, policy: Mapping[str, Any]) -> int:
    """The value a Partner's earning and VSolveHub's commission are worked out on.

    Visit prices made the old way have their GST inside, and GST is owed to the government, not
    earned by anybody, so it is taken out first. When GST is added on top, the price has none in
    it and the base is the price itself: GST never comes out of the Partner's money.

    `policy` is a live policy's rule or a quote's frozen snapshot. A snapshot with no `tax_basis`
    is an old booking and works the old way; one that needs the GST rate and lacks it is refused.
    """

    if (
        policy.get("tax_basis", PricingPolicy.TaxBasis.INCLUSIVE)
        == PricingPolicy.TaxBasis.EXCLUSIVE
    ):
        return work_paise
    return pre_gst_paise(work_paise, int(policy["gst_rate_basis_points"]))


def commission_paise(*, base_paise: int, policy: Mapping[str, Any]) -> int:
    """VSolveHub's commission on `base_paise`: a share of it, within the floor and the cap.

    Never more than the base itself, so a Partner is never paid a negative amount.
    """

    return min(
        int(policy["commission_cap_paise"]),
        max(
            int(policy["commission_floor_paise"]),
            base_paise * int(policy["commission_basis_points"]) // _BASIS_POINTS,
        ),
        base_paise,
    )


def policy_rule(policy: PricingPolicy | Mapping[str, Any]) -> dict[str, Any]:
    """The fields the rule reads, from a live policy or a frozen snapshot.

    A snapshot taken before the GST-on-top fields existed has no `tax_basis`: that is an old
    booking, and it is priced the old way (GST inside, none on the job).
    """

    if isinstance(policy, PricingPolicy):
        return {
            name: getattr(policy, name)
            for name in (
                *_REQUIRED_FIELDS,
                "tax_basis",
                "service_gst_basis_points",
                "service_gst_base",
            )
        }
    rule: dict[str, Any] = {name: policy[name] for name in _REQUIRED_FIELDS}
    rule["tax_basis"] = policy.get("tax_basis", PricingPolicy.TaxBasis.INCLUSIVE)
    rule["service_gst_basis_points"] = policy.get("service_gst_basis_points", 0)
    rule["service_gst_base"] = policy.get(
        "service_gst_base", PricingPolicy.ServiceGstBase.JOB_VALUE
    )
    return rule


def platform_fee_per_visit_paise(policy: PricingPolicy) -> int | None:
    """The flat fee each visit carries, to say up front; `None` when the fee is a percentage."""

    if policy.platform_fee_mode == PricingPolicy.PlatformFeeMode.FIXED:
        return policy.platform_fee_value
    return None

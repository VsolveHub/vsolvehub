"""What one professional visit costs: the single rule every home-visit price follows.

A *visit* is one professional's trip to the Customer. Everything the Customer pays for a home
visit is worked out per visit, in this order:

1. **The work** — the task rates of the lines that professional does.
2. **The minimum visit charge** — a top-up to `minimum_service_subtotal_paise` when the work is
   worth less, because a trip below that floor is not worth making.
3. **The platform fee** — `platform_fee_value` for every visit when the mode is `FIXED` (₹29 a
   visit: a carpenter and a plumber are two visits and two fees), or that many basis points of
   the visit's service value when it is `PERCENTAGE`.
4. **GST** — already inside the total (prices are GST-inclusive), extracted with
   `inclusive_gst_paise` for the receipt.

## Why one function

The cart estimate (`carts.pricing_preview`) and the priced plan the Customer actually pays
(`carts.planning.pricing`) each used to do this arithmetic themselves, and they drifted: the cart
applied the minimum visit charge once to the whole basket while the plan applied it to every
visit, and the plan charged one platform fee for the whole booking and split it across the
visits. A two-professional cart therefore showed one price and charged another. Both now call
`price_visit`, so the only way the cart and the checkout can differ is a real difference — a
visit the planner had to split between two professionals, or a rate that changed in between.
"""

from dataclasses import dataclass

from apps.pricing.models import PricingPolicy
from apps.pricing.tax import inclusive_gst_paise

__all__ = ["VisitPrice", "platform_fee_per_visit_paise", "price_visit"]

_BASIS_POINTS = 10_000


@dataclass(frozen=True, slots=True)
class VisitPrice:
    """One visit's money, every figure in paise. `total_paise` includes `tax_paise`."""

    task_subtotal_paise: int
    minimum_adjustment_paise: int
    platform_fee_paise: int
    tax_paise: int
    total_paise: int


def price_visit(*, task_subtotal_paise: int, policy: PricingPolicy) -> VisitPrice:
    """What one professional's visit costs under `policy`."""

    if task_subtotal_paise < 0:
        raise ValueError("A visit's work cannot be worth less than nothing.")
    minimum_adjustment = max(0, policy.minimum_service_subtotal_paise - task_subtotal_paise)
    service_paise = task_subtotal_paise + minimum_adjustment
    if policy.platform_fee_mode == PricingPolicy.PlatformFeeMode.FIXED:
        platform_fee = policy.platform_fee_value
    else:
        platform_fee = service_paise * policy.platform_fee_value // _BASIS_POINTS
    total = service_paise + platform_fee
    return VisitPrice(
        task_subtotal_paise=task_subtotal_paise,
        minimum_adjustment_paise=minimum_adjustment,
        platform_fee_paise=platform_fee,
        tax_paise=inclusive_gst_paise(total, policy.gst_rate_basis_points),
        total_paise=total,
    )


def platform_fee_per_visit_paise(policy: PricingPolicy) -> int | None:
    """The flat fee each visit carries, to say up front; `None` when the fee is a percentage."""

    if policy.platform_fee_mode == PricingPolicy.PlatformFeeMode.FIXED:
        return policy.platform_fee_value
    return None

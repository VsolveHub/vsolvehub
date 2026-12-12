"""The pricing and cancellation rules a booking is frozen with.

A quote keeps a copy of the rules it was priced under, so a booking is never re-priced when the
live policy changes: the offer, the settlement and the invoice all read this copy. It is built
here, in one place, from the same fields `price_visit` reads (`visit_price.policy_rule`), so the
copy always holds everything the price rule needs and the cancellation fee ladder with each
band's Partner share.
"""

from typing import Any

from apps.pricing.models import CancellationPolicy, PricingPolicy
from apps.pricing.visit_price import policy_rule

__all__ = ["cancellation_policy_snapshot", "pricing_policy_snapshot"]


def pricing_policy_snapshot(policy: PricingPolicy) -> dict[str, Any]:
    return {
        "id": str(policy.id),
        "code": policy.code,
        "version": policy.version,
        **policy_rule(policy),
    }


def cancellation_policy_snapshot(policy: CancellationPolicy) -> dict[str, Any]:
    return {
        "id": str(policy.id),
        "code": policy.code,
        "version": policy.version,
        "bands": [
            {
                "code": band.code,
                "condition_text": band.condition_text,
                "fee_paise": band.fee_paise,
                "partner_share_paise": band.partner_share_paise,
            }
            for band in policy.bands.all()
        ],
    }

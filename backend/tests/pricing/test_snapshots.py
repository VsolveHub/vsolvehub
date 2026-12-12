"""What a booking is frozen with: the price rule's inputs and the cancellation fee ladder.

The copy has to hold every input the price rule reads, including the GST-on-top fields, and each
cancellation band's Partner share, because the offer, the settlement and the invoice read this copy
and never the live policy.
"""

import json
from typing import Any

import pytest

from apps.carts.planning.pricing import _policy_snapshot
from apps.pricing.models import CancellationPolicy, CancellationPolicyBand, PricingPolicy
from apps.pricing.snapshots import cancellation_policy_snapshot, pricing_policy_snapshot
from apps.pricing.visit_price import price_visit

pytestmark = pytest.mark.django_db


def _pricing(**overrides: object) -> PricingPolicy:
    values: dict[str, Any] = {
        "code": "m1-technician",
        "version": 2,
        "minimum_service_subtotal_paise": 4_900,
        "tax_basis": PricingPolicy.TaxBasis.EXCLUSIVE,
        "service_gst_basis_points": 500,
        "gst_rate_basis_points": 1_800,
        "platform_fee_mode": PricingPolicy.PlatformFeeMode.FIXED,
        "platform_fee_value": 2_900,
        "commission_basis_points": 2_000,
        "commission_floor_paise": 2_000,
        "commission_cap_paise": 50_000,
    }
    values.update(overrides)
    return PricingPolicy.objects.create(**values)


def _cancellation() -> CancellationPolicy:
    policy = CancellationPolicy.objects.create(code="m1-scheduled-today", version=2)
    bands = (
        ("less-than-24-hours", 4_900, 0),
        ("less-than-2-hours", 9_900, 5_000),
        ("verified-arrival", 14_900, 10_000),
    )
    for order, (code, fee, share) in enumerate(bands, start=1):
        CancellationPolicyBand.objects.create(
            policy=policy,
            code=code,
            condition_text=code,
            fee_paise=fee,
            partner_share_paise=share,
            display_order=order,
        )
    return policy


def test_the_pricing_snapshot_carries_the_gst_on_top_fields() -> None:
    snapshot = pricing_policy_snapshot(_pricing())

    assert snapshot["tax_basis"] == "EXCLUSIVE"
    assert snapshot["service_gst_basis_points"] == 500
    assert snapshot["service_gst_base"] == "JOB_VALUE"
    assert snapshot["gst_rate_basis_points"] == 1_800


def test_the_pricing_snapshot_names_the_policy_it_was_taken_from() -> None:
    policy = _pricing()

    snapshot = pricing_policy_snapshot(policy)

    assert snapshot["id"] == str(policy.id)
    assert (snapshot["code"], snapshot["version"]) == ("m1-technician", 2)


def test_a_snapshot_prices_a_visit_the_same_as_the_live_policy() -> None:
    policy = _pricing()

    assert price_visit(
        task_subtotal_paise=49_900, policy=pricing_policy_snapshot(policy)
    ) == price_visit(task_subtotal_paise=49_900, policy=policy)


def test_a_snapshot_made_for_an_old_style_policy_says_so() -> None:
    snapshot = pricing_policy_snapshot(
        _pricing(tax_basis=PricingPolicy.TaxBasis.INCLUSIVE, service_gst_basis_points=0)
    )

    assert snapshot["tax_basis"] == "INCLUSIVE"
    assert snapshot["service_gst_basis_points"] == 0


def test_the_cancellation_snapshot_carries_each_bands_partner_share() -> None:
    snapshot = cancellation_policy_snapshot(_cancellation())

    assert [
        (band["code"], band["fee_paise"], band["partner_share_paise"]) for band in snapshot["bands"]
    ] == [
        ("less-than-24-hours", 4_900, 0),
        ("less-than-2-hours", 9_900, 5_000),
        ("verified-arrival", 14_900, 10_000),
    ]


def test_both_snapshots_can_be_stored_as_json() -> None:
    both = _policy_snapshot(pricing=_pricing(), cancellation=_cancellation())

    assert json.loads(json.dumps(both)) == both


def test_the_planner_freezes_exactly_what_the_builders_produce() -> None:
    pricing, cancellation = _pricing(), _cancellation()

    assert _policy_snapshot(pricing=pricing, cancellation=cancellation) == {
        "pricing": pricing_policy_snapshot(pricing),
        "cancellation": cancellation_policy_snapshot(cancellation),
    }

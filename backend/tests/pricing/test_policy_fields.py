"""The pricing policy's GST-on-top fields and the cancellation partner share, and their bounds.

A policy made the old way must stay the old way (GST inside, no GST on the job), and the database
refuses nonsense even when code does not: a rate above 100%, an unknown basis, a job GST on a
GST-inside policy, or a partner share bigger than the fee it comes out of.
"""

from typing import Any

import pytest
from django.db import IntegrityError, transaction

from apps.pricing.models import CancellationPolicy, CancellationPolicyBand, PricingPolicy

pytestmark = pytest.mark.django_db


def _policy(**overrides: object) -> PricingPolicy:
    values: dict[str, Any] = {
        "code": "test",
        "version": 1,
        "minimum_service_subtotal_paise": 4_900,
        "gst_rate_basis_points": 1_800,
        "platform_fee_mode": PricingPolicy.PlatformFeeMode.FIXED,
        "platform_fee_value": 2_900,
        "commission_basis_points": 2_000,
        "commission_floor_paise": 2_000,
        "commission_cap_paise": 50_000,
    }
    values.update(overrides)
    return PricingPolicy(**values)


def _band(**overrides: object) -> CancellationPolicyBand:
    policy = CancellationPolicy.objects.create(code="test", version=1)
    values: dict[str, Any] = {
        "policy": policy,
        "code": "less-than-2-hours",
        "condition_text": "Less than 2 hours before",
        "fee_paise": 9_900,
        "display_order": 1,
    }
    values.update(overrides)
    return CancellationPolicyBand(**values)


def _refused(row: PricingPolicy | CancellationPolicyBand) -> bool:
    try:
        with transaction.atomic():
            row.save()
    except IntegrityError:
        return True
    return False


def test_a_policy_made_the_old_way_keeps_gst_inside_and_none_on_the_job() -> None:
    policy = _policy()
    policy.save()
    policy.refresh_from_db()

    assert policy.tax_basis == PricingPolicy.TaxBasis.INCLUSIVE
    assert policy.service_gst_basis_points == 0
    assert policy.service_gst_base == PricingPolicy.ServiceGstBase.JOB_VALUE


def test_a_gst_on_top_policy_holds_both_rates() -> None:
    policy = _policy(tax_basis=PricingPolicy.TaxBasis.EXCLUSIVE, service_gst_basis_points=500)
    policy.save()
    policy.refresh_from_db()

    assert policy.tax_basis == "EXCLUSIVE"
    assert policy.service_gst_basis_points == 500
    assert policy.gst_rate_basis_points == 1_800


def test_the_job_gst_cannot_pass_one_hundred_percent() -> None:
    assert _refused(_policy(tax_basis="EXCLUSIVE", service_gst_basis_points=10_001))


def test_the_job_gst_can_be_exactly_one_hundred_percent() -> None:
    assert not _refused(_policy(tax_basis="EXCLUSIVE", service_gst_basis_points=10_000))


def test_an_unknown_tax_basis_is_refused() -> None:
    assert _refused(_policy(tax_basis="UNKNOWN"))


def test_an_unknown_gst_base_is_refused() -> None:
    assert _refused(_policy(tax_basis="EXCLUSIVE", service_gst_base="EVERYTHING"))


def test_a_gst_inside_policy_cannot_also_charge_gst_on_the_job() -> None:
    assert _refused(_policy(tax_basis="INCLUSIVE", service_gst_basis_points=500))


def test_a_band_made_the_old_way_pays_the_partner_nothing() -> None:
    band = _band()
    band.save()
    band.refresh_from_db()

    assert band.partner_share_paise == 0


def test_the_partner_share_can_be_part_of_the_fee() -> None:
    assert not _refused(_band(fee_paise=9_900, partner_share_paise=5_000))


def test_the_partner_share_can_be_the_whole_fee() -> None:
    assert not _refused(_band(fee_paise=9_900, partner_share_paise=9_900))


def test_the_partner_share_cannot_be_more_than_the_fee() -> None:
    assert _refused(_band(fee_paise=9_900, partner_share_paise=9_901))

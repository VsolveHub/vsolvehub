"""Every professional visit is priced on its own: its own minimum and its own platform fee.

The regression these pin: a carpenter and a plumber in one cart were charged one ₹29 platform fee
between them (split across the two visits by value), and the cart applied the minimum visit charge
once to the whole basket while the checkout applied it per visit — so a two-professional cart could
show one price and charge another. Both now go through `apps.pricing.visit_price.price_visit`.
"""

from http import HTTPStatus
from typing import Any, cast

import pytest
from rest_framework.test import APIClient

from apps.pricing.models import PricingPolicy
from apps.pricing.visit_price import platform_fee_per_visit_paise, price_visit
from tests.carts.test_fulfilment_planning import _add_item, _customer_context, _partner, _plan

pytestmark = pytest.mark.django_db

FEE_PAISE = 2_900
MINIMUM_PAISE = 4_900
GST_BASIS_POINTS = 1_800
TWO_VISITS = 2


def _policy(**overrides: object) -> PricingPolicy:
    values: dict[str, Any] = {
        "code": "test",
        "version": 1,
        "minimum_service_subtotal_paise": MINIMUM_PAISE,
        "gst_rate_basis_points": GST_BASIS_POINTS,
        "platform_fee_mode": PricingPolicy.PlatformFeeMode.FIXED,
        "platform_fee_value": FEE_PAISE,
        "commission_basis_points": 1_800,
        "commission_floor_paise": 3_000,
        "commission_cap_paise": 50_000,
    }
    values.update(overrides)
    return PricingPolicy(**values)


# --- The rule itself ---------------------------------------------------------------------------


def test_a_visit_above_the_minimum_pays_its_work_plus_the_flat_fee() -> None:
    price = price_visit(task_subtotal_paise=12_900, policy=_policy())

    assert price.minimum_adjustment_paise == 0
    assert price.platform_fee_paise == FEE_PAISE
    assert price.total_paise == 12_900 + FEE_PAISE
    # 18% GST inside ₹158, rounded half-up: (15800 * 1800 + 5900) // 11800.
    assert price.tax_paise == 2_410


def test_a_visit_below_the_minimum_is_topped_up_before_the_fee() -> None:
    price = price_visit(task_subtotal_paise=2_000, policy=_policy())

    assert price.minimum_adjustment_paise == MINIMUM_PAISE - 2_000
    assert price.total_paise == MINIMUM_PAISE + FEE_PAISE


def test_a_percentage_fee_is_taken_on_the_visit_after_its_top_up() -> None:
    policy = _policy(
        platform_fee_mode=PricingPolicy.PlatformFeeMode.PERCENTAGE,
        platform_fee_value=500,  # 5%
    )

    price = price_visit(task_subtotal_paise=2_000, policy=policy)

    assert price.platform_fee_paise == MINIMUM_PAISE * 500 // 10_000
    assert platform_fee_per_visit_paise(policy) is None


def test_the_flat_fee_is_stated_per_visit() -> None:
    assert platform_fee_per_visit_paise(_policy()) == FEE_PAISE


def test_negative_work_is_refused() -> None:
    with pytest.raises(ValueError, match="less than nothing"):
        price_visit(task_subtotal_paise=-1, policy=_policy())


# --- The cart estimate -------------------------------------------------------------------------


def _estimate(client: APIClient) -> dict[str, Any]:
    response = client.get("/api/v1/cart/")
    assert response.status_code == HTTPStatus.OK
    estimate = response.json()["estimate"]
    assert estimate is not None
    return cast(dict[str, Any], estimate)


def test_two_professionals_in_the_cart_are_two_visits_and_two_fees() -> None:
    """switch-socket-repair and tap-repair share no professional: electrician and plumber."""

    client, _customer, _address_id, version = _customer_context()
    first = _add_item(client, slug="switch-socket-repair", cart_version=version)
    _add_item(client, slug="tap-repair", cart_version=int(first["version"]))

    estimate = _estimate(client)

    assert len(estimate["visits"]) == TWO_VISITS
    for visit in estimate["visits"]:
        assert visit["platform_fee"]["amount_paise"] == FEE_PAISE
        assert visit["label"]
        assert len(visit["cart_item_ids"]) == 1
        assert visit["total"]["amount_paise"] == (
            visit["subtotal"]["amount_paise"]
            + visit["minimum_visit_topup"]["amount_paise"]
            + FEE_PAISE
        )
    assert estimate["platform_fee"]["amount_paise"] == FEE_PAISE * TWO_VISITS
    assert estimate["platform_fee_per_visit"]["amount_paise"] == FEE_PAISE
    assert estimate["total"]["amount_paise"] == sum(
        visit["total"]["amount_paise"] for visit in estimate["visits"]
    )
    assert estimate["tax"]["amount_paise"] == sum(
        visit["tax"]["amount_paise"] for visit in estimate["visits"]
    )


def test_two_services_one_professional_does_together_are_one_visit_and_one_fee() -> None:
    """switch-socket-repair and fan-installation are SAME_PARTNER_SEQUENTIAL: one electrician."""

    client, _customer, _address_id, version = _customer_context()
    first = _add_item(client, slug="switch-socket-repair", cart_version=version)
    _add_item(client, slug="fan-installation", cart_version=int(first["version"]))

    estimate = _estimate(client)

    assert len(estimate["visits"]) == 1
    assert len(estimate["visits"][0]["cart_item_ids"]) == TWO_VISITS
    assert estimate["platform_fee"]["amount_paise"] == FEE_PAISE


def test_the_cart_visits_are_the_slot_pickers_visits() -> None:
    """Same key, same order: the cart and the checkout describe the same visits."""

    client, _customer, address_id, version = _customer_context()
    first = _add_item(client, slug="switch-socket-repair", cart_version=version)
    second = _add_item(client, slug="tap-repair", cart_version=int(first["version"]))

    estimate = _estimate(client)
    groups = client.post(
        "/api/v1/cart/scheduling-groups/",
        {"address_id": address_id, "expected_cart_version": int(second["version"])},
        format="json",
    ).json()["groups"]

    assert [visit["key"] for visit in estimate["visits"]] == [group["key"] for group in groups]


# --- The plan the Customer pays ----------------------------------------------------------------


def test_the_plan_charges_every_professional_their_own_fee() -> None:
    client, _customer, address_id, version = _customer_context()
    first = _add_item(client, slug="switch-socket-repair", cart_version=version)
    second = _add_item(client, slug="tap-repair", cart_version=int(first["version"]))
    _partner(suffix="11", variant_slugs=("switch-socket-repair",))
    _partner(suffix="12", variant_slugs=("tap-repair",))
    estimate = _estimate(client)

    plan = _plan(client, address_id=address_id, cart_version=int(second["version"]))["plans"][0]

    assert plan["professional_count"] == TWO_VISITS
    assert [unit["platform_fee_allocation"]["amount_paise"] for unit in plan["units"]] == [
        FEE_PAISE,
        FEE_PAISE,
    ]
    # Nothing real differs between the cart and this plan, so neither may the price.
    assert (
        sum(unit["total"]["amount_paise"] for unit in plan["units"])
        == (estimate["total"]["amount_paise"])
    )

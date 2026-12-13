"""A visit priced with GST on top: the plan, the quote and the lines all add up, to the paisa.

The numbers are the brief's ₹499 row (docs/pricing-gst-revamp/README.md, section 3): the job is
₹499.00, the platform fee ₹29.00, GST 5% on the job is ₹24.95 (CGST 12.47 / SGST 12.48) and 18% on
VSolveHub's part is ₹23.18 (CGST 11.59 / SGST 11.59), so the Customer pays ₹576.13.

A price made the old way keeps its GST inside the total and gets no tax lines, and the database
refuses any plan or quote whose total does not add up under its own `tax_inclusive` flag.
"""

from http import HTTPStatus
from typing import Any, cast

import pytest
from django.db import IntegrityError, transaction
from django.db.models import F
from rest_framework.test import APIClient

from apps.carts.models import FulfilmentPlan, PlanUnit, Quote, QuoteLine, QuoteUnit
from apps.carts.serializers import QuoteSerializer
from apps.pricing.models import PricingPolicy, TaskRate
from tests.carts.test_fulfilment_planning import _add_item, _customer_context, _partner, _plan

pytestmark = pytest.mark.django_db

JOB_PAISE = 49_900
FEE_PAISE = 2_900
SERVICE_TAX_PAISE = 2_495
PLATFORM_TAX_PAISE = 2_318
TOTAL_PAISE = 57_613


def _switch_to_gst_on_top() -> None:
    """The policy as the brief's go-live script leaves it, and a ₹499 job."""

    PricingPolicy.objects.filter(code="m1-technician").update(
        tax_basis=PricingPolicy.TaxBasis.EXCLUSIVE,
        service_gst_basis_points=500,
        gst_rate_basis_points=1_800,
        commission_basis_points=2_000,
        commission_floor_paise=2_000,
        commission_cap_paise=50_000,
    )
    TaskRate.objects.filter(variant__service__slug="switch-socket-repair").update(
        unit_price_paise=JOB_PAISE
    )


def _planned_quote() -> tuple[APIClient, dict[str, Any], dict[str, Any]]:
    client, _customer, address_id, version = _customer_context()
    return _plan_and_quote(client, address_id=address_id, version=version)


def _plan_and_quote(
    client: APIClient, *, address_id: str, version: int
) -> tuple[APIClient, dict[str, Any], dict[str, Any]]:
    item = _add_item(client, slug="switch-socket-repair", cart_version=version)
    _partner(suffix="11", variant_slugs=("switch-socket-repair",))
    plan_set = cast(
        dict[str, Any],
        _plan(client, address_id=address_id, cart_version=cast(int, item["version"])),
    )
    plan: dict[str, Any] = plan_set["plans"][0]
    response = client.post(
        "/api/v1/plan-quotes/",
        {"plan_id": plan["id"]},
        format="json",
        HTTP_IDEMPOTENCY_KEY="quote-gst-on-top",
    )
    assert response.status_code == HTTPStatus.CREATED, response.json()
    return client, plan, response.json()


def _gst_on_top_quote() -> tuple[dict[str, Any], dict[str, Any]]:
    client, _customer, address_id, version = _customer_context()
    _switch_to_gst_on_top()
    _client, plan, quote = _plan_and_quote(client, address_id=address_id, version=version)
    return plan, quote


def test_the_plan_and_the_quote_charge_the_tax_on_top() -> None:
    plan_data, quote_data = _gst_on_top_quote()

    plan = FulfilmentPlan.objects.get(id=plan_data["id"])
    quote = Quote.objects.get(id=quote_data["id"])
    unit = QuoteUnit.objects.get(quote=quote)

    for row in (plan, quote, unit):
        assert not row.tax_inclusive
        assert row.tax_paise == SERVICE_TAX_PAISE + PLATFORM_TAX_PAISE
        assert row.total_paise == TOTAL_PAISE
    assert PlanUnit.objects.get(plan=plan).total_paise == TOTAL_PAISE


def test_the_visit_has_its_work_its_fee_and_two_tax_lines_that_add_up_to_the_total() -> None:
    _plan_data, quote_data = _gst_on_top_quote()

    lines = list(
        QuoteLine.objects.filter(quote_unit__quote_id=quote_data["id"]).order_by("position")
    )

    assert [(line.kind, line.amount_paise) for line in lines] == [
        (QuoteLine.Kind.SERVICE, JOB_PAISE),
        (QuoteLine.Kind.PLATFORM_FEE_ALLOCATION, FEE_PAISE),
        (QuoteLine.Kind.TAX, SERVICE_TAX_PAISE),
        (QuoteLine.Kind.TAX, PLATFORM_TAX_PAISE),
    ]
    assert sum(line.amount_paise for line in lines) == TOTAL_PAISE


def test_each_tax_line_keeps_its_cgst_and_sgst_halves() -> None:
    _plan_data, quote_data = _gst_on_top_quote()

    tax = QuoteLine.objects.filter(quote_unit__quote_id=quote_data["id"], kind="TAX")
    halves = {line.code: (line.snapshot["cgst_paise"], line.snapshot["sgst_paise"]) for line in tax}
    rates = {line.code: line.snapshot["rate_basis_points"] for line in tax}

    assert halves == {"tax.service_gst": (1_247, 1_248), "tax.platform_gst": (1_159, 1_159)}
    assert rates == {"tax.service_gst": 500, "tax.platform_gst": 1_800}


def test_a_price_made_the_old_way_has_its_gst_inside_and_no_tax_lines() -> None:
    _client, plan_data, quote_data = _planned_quote()

    plan = FulfilmentPlan.objects.get(id=plan_data["id"])
    quote = Quote.objects.get(id=quote_data["id"])
    lines = QuoteLine.objects.filter(quote_unit__quote=quote)

    assert plan.tax_inclusive
    assert quote.tax_inclusive
    assert quote.total_paise == quote.task_subtotal_paise + quote.platform_fee_paise
    assert quote.tax_paise > 0
    assert not lines.filter(kind=QuoteLine.Kind.TAX).exists()


# --- What the API says about the tax ------------------------------------------------------------


def test_the_cart_estimate_says_the_tax_is_on_top_and_adds_it_to_the_total() -> None:
    client, _customer, _address_id, version = _customer_context()
    _switch_to_gst_on_top()
    _add_item(client, slug="switch-socket-repair", cart_version=version)

    estimate = client.get("/api/v1/cart/").json()["estimate"]

    assert estimate["tax_included"] is False
    assert estimate["visits"][0]["tax_included"] is False
    assert estimate["tax"]["amount_paise"] == SERVICE_TAX_PAISE + PLATFORM_TAX_PAISE
    assert estimate["total"]["amount_paise"] == TOTAL_PAISE


def test_the_cart_estimate_of_a_price_made_the_old_way_says_the_tax_is_inside() -> None:
    client, _customer, _address_id, version = _customer_context()
    _add_item(client, slug="switch-socket-repair", cart_version=version)

    estimate = client.get("/api/v1/cart/").json()["estimate"]

    assert estimate["tax_included"] is True
    assert estimate["visits"][0]["tax_included"] is True


def test_the_plan_and_the_quote_say_the_tax_is_on_top() -> None:
    plan, quote = _gst_on_top_quote()

    assert plan["tax_included"] is False
    assert [unit["tax_included"] for unit in plan["units"]] == [False]
    assert quote["tax_included"] is False
    assert [unit["tax_included"] for unit in quote["units"]] == [False]
    assert plan["total"]["amount_paise"] == quote["total"]["amount_paise"] == TOTAL_PAISE


def test_the_quote_lists_its_two_tax_lines() -> None:
    _plan_data, quote = _gst_on_top_quote()

    lines = quote["units"][0]["lines"]

    assert [line["amount"]["amount_paise"] for line in lines if line["kind"] == "TAX"] == [
        SERVICE_TAX_PAISE,
        PLATFORM_TAX_PAISE,
    ]


def test_the_plan_and_the_quote_of_a_price_made_the_old_way_say_the_tax_is_inside() -> None:
    _client, plan, quote = _planned_quote()

    assert plan["tax_included"] is True
    assert quote["tax_included"] is True
    assert all(line["kind"] != "TAX" for line in quote["units"][0]["lines"])


def test_a_single_visit_quote_reports_whether_its_tax_is_in_the_total() -> None:
    _plan_data, quote_data = _gst_on_top_quote()
    quote = Quote.objects.get(id=quote_data["id"])
    serializer = QuoteSerializer()

    assert serializer.get_tax(quote)["included_in_total"] is False
    Quote.objects.filter(id=quote.id).update(
        tax_inclusive=True, total_paise=F("total_paise") - F("tax_paise")
    )
    quote.refresh_from_db()
    assert serializer.get_tax(quote)["included_in_total"] is True


# --- The database refuses a total that does not add up -----------------------------------------


def _refused(change: dict[str, Any], *, plan: FulfilmentPlan) -> bool:
    try:
        with transaction.atomic():
            FulfilmentPlan.objects.filter(id=plan.id).update(**change)
    except IntegrityError:
        return True
    return False


def test_a_total_one_paisa_out_is_refused_in_either_mode() -> None:
    plan_data, _quote = _gst_on_top_quote()
    plan = FulfilmentPlan.objects.get(id=plan_data["id"])

    assert _refused({"total_paise": F("total_paise") + 1}, plan=plan)
    # Calling a GST-on-top total "inclusive" would charge the tax twice over: refused too.
    assert _refused({"tax_inclusive": True}, plan=plan)


def test_the_flag_and_total_can_be_changed_together_when_they_agree() -> None:
    plan_data, _quote = _gst_on_top_quote()
    plan = FulfilmentPlan.objects.get(id=plan_data["id"])

    assert not _refused(
        {"tax_inclusive": True, "total_paise": F("total_paise") - F("tax_paise")}, plan=plan
    )

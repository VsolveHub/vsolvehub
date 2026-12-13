"""What happens when a GST-on-top price meets a path that cannot carry it, or a price that moved."""

from http import HTTPStatus
from types import SimpleNamespace
from typing import Any, cast

import pytest
from django.db.models import F

from apps.carts.exceptions import FulfilmentPlanUnavailableApiError
from apps.carts.models import PlanUnit
from apps.carts.planning.commands import _shared_tax_basis
from tests.carts.test_checkout import seed_available_partner
from tests.carts.test_fulfilment_planning import _add_item, _customer_context, _partner, _plan
from tests.carts.test_gst_on_top import _switch_to_gst_on_top

pytestmark = pytest.mark.django_db


def test_the_one_item_quote_refuses_a_price_with_gst_on_top() -> None:
    """It writes no tax lines, so an invoice from it would show no tax for tax the customer paid."""

    client, _customer, address_id, version = _customer_context()
    seed_available_partner()
    _switch_to_gst_on_top()
    _add_item(client, slug="switch-socket-repair", cart_version=version)
    windows = client.post("/api/v1/booking/windows/", {"address_id": address_id}, format="json")
    window = next(
        window
        for day in windows.json()["days"]
        for window in day["windows"]
        if window["is_available"]
    )

    response = client.post(
        "/api/v1/quotes/", {"address_id": address_id, "window_id": window["id"]}, format="json"
    )

    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert "quote_invalid" in str(response.json())


def test_a_plan_whose_price_moved_before_booking_is_stale_not_a_server_error() -> None:
    client, _customer, address_id, version = _customer_context()
    _switch_to_gst_on_top()
    item = _add_item(client, slug="switch-socket-repair", cart_version=version)
    _partner(suffix="12", variant_slugs=("switch-socket-repair",))
    plan_set = cast(
        dict[str, Any],
        _plan(client, address_id=address_id, cart_version=cast(int, item["version"])),
    )
    plan = plan_set["plans"][0]
    # The policy was edited after the plan was made: its stored tax no longer matches the rule.
    PlanUnit.objects.filter(plan_id=plan["id"]).update(
        tax_paise=F("tax_paise") + 1, total_paise=F("total_paise") + 1
    )

    response = client.post(
        "/api/v1/plan-quotes/",
        {"plan_id": plan["id"]},
        format="json",
        HTTP_IDEMPOTENCY_KEY="quote-stale-price",
    )

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "fulfilment_plan_stale"


def test_a_plan_whose_visits_disagree_on_where_the_gst_sits_is_never_saved() -> None:
    inside = SimpleNamespace(tax_inclusive=True)
    on_top = SimpleNamespace(tax_inclusive=False)

    assert _shared_tax_basis([inside, inside]) is True  # type: ignore[list-item]
    assert _shared_tax_basis([on_top, on_top]) is False  # type: ignore[list-item]
    with pytest.raises(FulfilmentPlanUnavailableApiError):
        _shared_tax_basis([inside, on_top])  # type: ignore[list-item]

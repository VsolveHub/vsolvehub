import pytest
from rest_framework.test import APIClient

from apps.commerce.models import FinancialException
from apps.identity.models import AccessAuditEvent
from tests.test_list_pagination import _ops_client

pytestmark = pytest.mark.django_db


def test_alert_filters_and_audited_resolution():
    alert = FinancialException.objects.create(
        kind="REFUND_FAILED",
        code="provider_refund_failed",
        context={},
    )
    client = _ops_client()
    url = "/api/v1/operations/financial-exceptions/"
    response = client.get(url, {"status": "OPEN", "code": alert.code})
    assert response.status_code == 200
    assert response.json()["results"][0]["id"] == str(alert.id)
    assert client.get(url, {"kind": "AMOUNT_MISMATCH"}).json()["results"] == []
    resolve = f"{url}{alert.id}/resolve"
    assert client.post(resolve, {"note": "   "}, format="json").status_code == 400
    assert (
        client.post(resolve, {"note": "Provider confirmed refund"}, format="json").status_code
        == 200
    )
    alert.refresh_from_db()
    assert alert.resolved_by_id is not None
    assert alert.resolved_at is not None
    assert alert.resolution_note == "Provider confirmed refund"
    assert client.get(url, {"status": "OPEN"}).json()["results"] == []
    client.post(resolve, {"note": "Replay"}, format="json")
    assert (
        AccessAuditEvent.objects.filter(
            action="commerce.financial_exception_resolved",
            object_id=alert.id,
        ).count()
        == 1
    )


def test_alerts_require_operations():
    client = APIClient()
    assert client.get("/api/v1/operations/financial-exceptions/").status_code in (401, 403)
    from apps.identity.models import User  # noqa: PLC0415
    from tests.stay.test_stay_pricing import _client  # noqa: PLC0415

    customer = User.objects.create(phone_number="+919988771235", full_name="Customer")
    client = _client(customer, "customer")
    alert = FinancialException.objects.create(kind="REFUND_FAILED", code="provider_refund_failed")
    assert client.get("/api/v1/operations/financial-exceptions/").status_code == 403
    assert (
        client.post(
            f"/api/v1/operations/financial-exceptions/{alert.id}/resolve",
            {"note": "Attempt"},
            format="json",
        ).status_code
        == 403
    )


def test_every_known_code_has_an_explicit_title():
    import re  # noqa: PLC0415
    from pathlib import Path  # noqa: PLC0415

    from apps.commerce.financial_alerts import ALERT_TITLES  # noqa: PLC0415

    root = Path(__file__).resolve().parents[2] / "apps"
    codes = {"refund_after_partner_paid", "capture_after_funding_released"}
    for path in root.rglob("*.py"):
        if "migrations" in path.parts:
            continue
        codes.update(re.findall(r'code="([a-z0-9_]+)"', path.read_text(encoding="utf-8")))
    known = {
        code
        for code in codes
        if code in ALERT_TITLES or code.endswith(("_mismatch", "_failed", "_ambiguous"))
    }
    for code in (
        "rental_booking_not_cancellable_after_refund",
        "waived_fee_has_a_capture",
        "charged_fee_without_a_capture",
        "forfeit_split_does_not_reconcile",
        "refunded_fee_without_a_settled_refund",
        "unlock_without_a_capture",
        "refunded_unlock_without_a_settled_refund",
        "visit_plan_does_not_reconcile",
        "staged_total_does_not_reconcile",
        "refunded_more_than_funded",
        "rental_paid_after_cancellation",
    ):
        assert code in ALERT_TITLES, code
    assert known

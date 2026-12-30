"""Self-drive rules are versioned: scheduled with an approval, withdrawn before they start."""

from datetime import timedelta
from typing import Any

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.rental.vehicles.models import SelfDriveRulesVersion
from apps.rental.vehicles.rules import rules_in_force
from tests.rental.conftest import role_client

pytestmark = pytest.mark.django_db

RULES = "/api/v1/ops/rentals/vehicles/rules"
VALUES = {
    "grace_minutes": 90,
    "late_fee_per_hour_paise": 20_000,
    "free_cancel_hours": 24,
    "late_cancel_refund_percent": 50,
    "minimum_age_car": 23,
    "minimum_age_two_wheeler": 18,
    "booking_gap_minutes": 180,
    "inspection_hours": 12,
    "charge_reply_hours": 48,
}


@pytest.fixture
def ops() -> Any:
    user = get_user_model().objects.create(phone_number="+919800000071", full_name="Ops Rules")
    return role_client(user, "operations")


def next_week() -> str:
    return (timezone.now() + timedelta(days=7)).isoformat()


def test_the_planned_starting_rules_are_in_force(ops: Any) -> None:
    body = ops.get(RULES).json()

    assert body["upcoming"] == body["history"] == []
    current = body["current"]
    assert {key: current[key] for key in VALUES} == {
        "grace_minutes": 60,
        "late_fee_per_hour_paise": 15_000,
        "free_cancel_hours": 0,
        "late_cancel_refund_percent": 0,
        "minimum_age_car": 21,
        "minimum_age_two_wheeler": 18,
        "booking_gap_minutes": 120,
        "inspection_hours": 8,
        "charge_reply_hours": 24,
    }


def test_a_scheduled_version_starts_only_on_its_date(ops: Any) -> None:
    response = ops.post(
        RULES,
        {**VALUES, "approval_reference": "OPS-02", "effective_from": next_week()},
        format="json",
    )

    assert response.status_code == 201
    body = response.json()
    assert body["current"]["version"] == 1
    (upcoming,) = body["upcoming"]
    assert upcoming["version"] == 2
    assert upcoming["approval_reference"] == "OPS-02"
    assert upcoming["created_by_name"] == "Ops Rules"
    assert {key: upcoming[key] for key in VALUES} == VALUES

    now = rules_in_force()
    later = rules_in_force(timezone.now() + timedelta(days=8))
    assert now is not None and now.version == 1
    assert later is not None and later.version == 2


def test_without_a_date_the_rules_start_now_and_the_old_ones_are_kept(ops: Any) -> None:
    body = ops.post(RULES, {**VALUES, "approval_reference": "OPS-02"}, format="json").json()

    assert body["current"]["version"] == 2
    assert [version["version"] for version in body["history"]] == [1]


@pytest.mark.parametrize(
    "change",
    [
        {"approval_reference": "  "},
        {"late_cancel_refund_percent": 101},
        {"minimum_age_car": 17},
        {"minimum_age_two_wheeler": 17},
        {"inspection_hours": 0},
        {"charge_reply_hours": 0},
        {"grace_minutes": -1},
        {"grace_minutes": None},
        {"effective_from": "2020-01-01T00:00:00Z"},
    ],
)
def test_rules_that_make_no_sense_are_refused(ops: Any, change: dict[str, Any]) -> None:
    response = ops.post(RULES, {**VALUES, "approval_reference": "OPS-02", **change}, format="json")

    assert response.status_code == 400
    assert SelfDriveRulesVersion.objects.count() == 1


def test_a_version_must_start_after_the_latest_one(ops: Any) -> None:
    ops.post(
        RULES,
        {**VALUES, "approval_reference": "OPS-02", "effective_from": next_week()},
        format="json",
    )

    response = ops.post(RULES, {**VALUES, "approval_reference": "OPS-03"}, format="json")

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "self_drive_rules_out_of_order"


def test_only_a_version_that_has_not_started_can_be_withdrawn(ops: Any) -> None:
    body = ops.post(
        RULES,
        {**VALUES, "approval_reference": "OPS-02", "effective_from": next_week()},
        format="json",
    ).json()

    refused = ops.delete(f"{RULES}/{body['current']['id']}")
    withdrawn = ops.delete(f"{RULES}/{body['upcoming'][0]['id']}")

    assert refused.status_code == 400
    assert refused.json()["error"]["code"] == "self_drive_rules_version_in_force"
    assert withdrawn.status_code == 200
    assert withdrawn.json()["upcoming"] == []


def test_partners_and_customers_cannot_see_or_change_the_rules(rental_world: Any) -> None:
    for role in ("partner", "customer"):
        client = role_client(rental_world["owner"], role)
        assert client.get(RULES).status_code == 403
        assert client.post(RULES, VALUES, format="json").status_code == 403

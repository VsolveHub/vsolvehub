"""The Operations coupon API: create, edit, activate, pause, resume, end and list uses."""

import uuid
from datetime import timedelta
from http import HTTPStatus
from typing import Any

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.commerce.models import PaymentAttempt
from apps.identity.models import AccessAuditEvent, Role, User, UserRole, UserSession
from apps.loyalty.models import Coupon, CouponUse
from tests.helpers import force_role_client

pytestmark = pytest.mark.django_db

URL = "/api/v1/ops/coupons/"


def _ops(*, stepped_up: bool = True) -> APIClient:
    role, _ = Role.objects.get_or_create(
        code="operations", defaults={"name": "Operations", "is_system": True}
    )
    user = User.objects.create_user(phone_number=f"+9198761{uuid.uuid4().int % 100000:05d}")
    UserRole.objects.create(user=user, role=role)
    client = force_role_client(user=user, role_code="operations")
    if stepped_up:
        UserSession.objects.filter(user=user).update(stepped_up_at=timezone.now())
    return client


def _payload(**overrides: Any) -> dict[str, Any]:
    now = timezone.now()
    return {
        "code": "flat50",
        "title": "50 off",
        "customer_line": "50 off your booking",
        "discount_type": "FLAT",
        "flat_paise": 5_000,
        "starts_at": (now - timedelta(hours=1)).isoformat(),
        "ends_at": (now + timedelta(days=7)).isoformat(),
        "targets": [{"booking_type": "FIXED_PRICE", "payment_kinds": ["BOOKING"]}],
        **overrides,
    }


def _create(client: APIClient, **overrides: Any) -> str:
    response = client.post(URL, _payload(**overrides), format="json")
    assert response.status_code == HTTPStatus.CREATED, response.json()
    return str(response.json()["id"])


def _act(client: APIClient, coupon_id: str, action: str) -> Any:
    return client.post(f"{URL}{coupon_id}/{action}/")


def _edit(client: APIClient, coupon_id: str, **changes: Any) -> Any:
    return client.patch(f"{URL}{coupon_id}/", changes, format="json")


def _use(coupon_id: str, status: str = CouponUse.Status.USED) -> CouponUse:
    customer = User.objects.create_user(phone_number=f"+9198762{uuid.uuid4().int % 100000:05d}")
    attempt = PaymentAttempt.objects.create(
        checkout=None,
        purpose=PaymentAttempt.Purpose.M2_BOOKING_FEE,
        idempotency_key=str(uuid.uuid4()),
        provider="fake",
        amount_paise=60_000,
        coupon_discount_paise=5_000,
        currency="INR",
    )
    return CouponUse.objects.create(
        coupon_id=coupon_id,
        customer=customer,
        payment_attempt=attempt,
        booking_type="FIXED_PRICE",
        payment_kind="BOOKING",
        base_paise=49_900,
        discount_paise=5_000,
        status=status,
        rule_snapshot={},
    )


# --- create


def test_a_new_coupon_is_a_draft_with_its_code_in_capitals() -> None:
    response = _ops().post(URL, _payload(), format="json")

    assert response.status_code == HTTPStatus.CREATED
    body = response.json()
    assert body["code"] == "FLAT50"
    assert body["status"] == "DRAFT"
    assert body["uses_per_customer"] == 1
    assert body["show_in_offers"] is True
    assert body["targets"] == [
        {
            "booking_type": "FIXED_PRICE",
            "all_categories": True,
            "category_ids": [],
            "payment_kinds": ["BOOKING"],
        }
    ]


@pytest.mark.parametrize(
    "overrides",
    [
        {"code": "AB"},
        {"code": "HAS SPACE"},
        {"flat_paise": None},
        {"discount_type": "PERCENT", "flat_paise": None, "percent": 20},
        {"discount_type": "PERCENT", "flat_paise": None, "percent": 101, "max_discount_paise": 1},
        {"ends_at": (timezone.now() - timedelta(days=30)).isoformat()},
        {"uses_per_customer": 0},
        {"targets": []},
        {"targets": [{"booking_type": "CREW", "payment_kinds": ["RENT"]}]},
        {"targets": [{"booking_type": "STAYS", "payment_kinds": ["BOOKING"]}]},
        {
            "targets": [
                {
                    "booking_type": "FIXED_PRICE",
                    "all_categories": False,
                    "payment_kinds": ["BOOKING"],
                }
            ]
        },
        {
            "targets": [
                {"booking_type": "FIXED_PRICE", "payment_kinds": ["BOOKING"]},
                {"booking_type": "FIXED_PRICE", "payment_kinds": ["EXTRA_WORK"]},
            ]
        },
    ],
)
def test_bad_input_is_a_400(overrides: dict[str, Any]) -> None:
    response = _ops().post(URL, _payload(**overrides), format="json")

    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert not Coupon.objects.exists()


def test_a_code_can_only_be_created_once() -> None:
    client = _ops()
    _create(client)

    response = client.post(URL, _payload(code="FLAT50"), format="json")

    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert Coupon.objects.count() == 1


# --- permissions


def test_a_customer_cannot_see_coupons_here() -> None:
    client = APIClient()
    client.force_authenticate(User.objects.create_user(phone_number="+919876300001"))

    assert client.get(URL).status_code == HTTPStatus.FORBIDDEN


@pytest.mark.parametrize("action", ["activate", "resume"])
def test_starting_to_spend_needs_a_step_up(action: str) -> None:
    coupon_id = _create(_ops())

    assert _act(_ops(stepped_up=False), coupon_id, action).status_code == HTTPStatus.FORBIDDEN


def test_create_and_edit_need_a_step_up() -> None:
    coupon_id = _create(_ops())
    client = _ops(stepped_up=False)

    created = client.post(URL, _payload(code="OTHER"), format="json")

    assert created.status_code == HTTPStatus.FORBIDDEN
    assert _edit(client, coupon_id, title="New").status_code == HTTPStatus.FORBIDDEN


@pytest.mark.parametrize(("action", "expected"), [("pause", "PAUSED"), ("end", "ENDED")])
def test_stopping_needs_no_step_up(action: str, expected: str) -> None:
    client = _ops()
    coupon_id = _create(client)
    _act(client, coupon_id, "activate")

    response = _act(_ops(stepped_up=False), coupon_id, action)

    assert response.status_code == HTTPStatus.OK
    assert response.json()["status"] == expected


# --- status


def test_draft_active_paused_active_ended() -> None:
    client = _ops()
    coupon_id = _create(client)

    for action, expected in (
        ("activate", "ACTIVE"),
        ("pause", "PAUSED"),
        ("resume", "ACTIVE"),
        ("end", "ENDED"),
    ):
        assert _act(client, coupon_id, action).json()["status"] == expected


@pytest.mark.parametrize(
    ("status", "action"),
    [
        ("DRAFT", "pause"),
        ("DRAFT", "resume"),
        ("DRAFT", "end"),
        ("PAUSED", "activate"),
        ("ENDED", "activate"),
        ("ENDED", "resume"),
        ("ENDED", "pause"),
    ],
)
def test_a_move_that_is_not_allowed_is_a_409(status: str, action: str) -> None:
    client = _ops()
    coupon_id = _create(client)
    Coupon.objects.update(status=status)

    response = _act(client, coupon_id, action)

    assert response.status_code == HTTPStatus.CONFLICT
    assert Coupon.objects.get().status == status


def test_a_coupon_past_its_end_date_counts_as_ended() -> None:
    client = _ops()
    coupon_id = _create(client)
    now = timezone.now()
    Coupon.objects.update(starts_at=now - timedelta(days=9), ends_at=now - timedelta(days=1))

    assert client.get(f"{URL}{coupon_id}/").json()["status"] == "ENDED"
    assert _act(client, coupon_id, "activate").status_code == HTTPStatus.CONFLICT
    assert _edit(client, coupon_id, title="New").status_code == HTTPStatus.CONFLICT


def test_asking_twice_changes_nothing_and_records_once() -> None:
    client = _ops()
    coupon_id = _create(client)

    assert _act(client, coupon_id, "activate").status_code == HTTPStatus.OK
    assert _act(client, coupon_id, "activate").status_code == HTTPStatus.OK

    assert AccessAuditEvent.objects.filter(action="loyalty.coupon.activate").count() == 1


# --- editing


@pytest.mark.parametrize(
    "changes",
    [
        {"flat_paise": 9_000},
        {"min_amount_paise": 10_000},
        {"code": "NEWCODE"},
        {"targets": [{"booking_type": "CREW", "payment_kinds": ["BOOKING_FEE"]}]},
        {"targets": [{"booking_type": "FIXED_PRICE", "payment_kinds": ["EXTRA_WORK"]}]},
    ],
)
def test_g8_the_rules_of_a_used_coupon_cannot_change(changes: dict[str, Any]) -> None:
    client = _ops()
    coupon_id = _create(client)
    _use(coupon_id)

    response = _edit(client, coupon_id, **changes)

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "coupon_rules_locked"


def test_g8_dates_and_limits_of_a_used_coupon_can_change() -> None:
    client = _ops()
    coupon_id = _create(client)
    _use(coupon_id)

    response = _edit(
        client,
        coupon_id,
        ends_at=(timezone.now() + timedelta(days=30)).isoformat(),
        total_uses=500,
        show_in_offers=False,
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["total_uses"] == 500
    assert response.json()["show_in_offers"] is False


def test_sending_back_the_same_rules_is_not_a_change() -> None:
    client = _ops()
    coupon_id = _create(client)
    _use(coupon_id)

    response = _edit(
        client,
        coupon_id,
        flat_paise=5_000,
        targets=[{"booking_type": "FIXED_PRICE", "payment_kinds": ["BOOKING"]}],
        title="Renamed",
    )

    assert response.status_code == HTTPStatus.OK


def test_the_rules_of_an_unused_coupon_can_change() -> None:
    client = _ops()
    coupon_id = _create(client)

    response = _edit(
        client,
        coupon_id,
        discount_type="PERCENT",
        flat_paise=None,
        percent=10,
        max_discount_paise=10_000,
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["percent"] == 10


@pytest.mark.parametrize("changes", [{"total_uses": 1}, {"budget_paise": 9_000}])
def test_a_limit_cannot_go_below_what_is_used(changes: dict[str, Any]) -> None:
    client = _ops()
    coupon_id = _create(client)
    _use(coupon_id)
    _use(coupon_id, CouponUse.Status.HELD)

    response = _edit(client, coupon_id, **changes)

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "coupon_limit_below_used"


def test_uses_per_customer_cannot_go_below_what_one_customer_has_used() -> None:
    client = _ops()
    coupon_id = _create(client, uses_per_customer=3)
    first = _use(coupon_id)
    second = _use(coupon_id)
    CouponUse.objects.filter(id=second.id).update(customer_id=first.customer_id)

    response = _edit(client, coupon_id, uses_per_customer=1)

    assert response.status_code == HTTPStatus.CONFLICT


def test_who_changed_what_is_recorded() -> None:
    client = _ops()
    coupon_id = _create(client)

    _edit(client, coupon_id, title="Renamed")

    event = AccessAuditEvent.objects.get(action="loyalty.coupon.edited")
    assert event.actor is not None
    assert event.object_id == uuid.UUID(coupon_id)
    assert event.metadata["changed"] == {"title": ["50 off", "Renamed"]}


# --- reading


def test_the_list_counts_held_and_used_only() -> None:
    client = _ops()
    coupon_id = _create(client)
    for status in CouponUse.Status.values:
        _use(coupon_id, status)

    (row,) = client.get(URL).json()["results"]

    assert row["uses"] == 2
    assert row["spent_paise"] == 10_000


def test_the_uses_list_shows_every_use() -> None:
    client = _ops()
    coupon_id = _create(client)
    use = _use(coupon_id, CouponUse.Status.RELEASED)

    (row,) = client.get(f"{URL}{coupon_id}/uses/").json()["results"]

    assert row["id"] == str(use.id)
    assert row["status"] == "RELEASED"
    assert row["discount_paise"] == 5_000


def test_booking_types_show_stays_as_not_live() -> None:
    body = _ops().get(f"{URL}booking-types/").json()

    live = {row["booking_type"]: row["live"] for row in body}
    assert live == {
        "FIXED_PRICE": True,
        "CREW": True,
        "PROJECT": True,
        "RENTAL": True,
        "SHARED_TRIP": True,
        "STAYS": False,
    }


def test_booking_types_say_what_we_earn() -> None:
    body = _ops().get(f"{URL}booking-types/").json()

    earn = {row["booking_type"]: row["we_earn"] for row in body}
    assert earn["CREW"] == [
        "The whole booking fee (less the lead's travel compensation if it's forfeited)"
    ]
    assert earn["RENTAL"] == ["0% platform fee on the rent"]
    assert earn["STAYS"] == []


def test_earnings_say_so_when_no_policy_is_active() -> None:
    body = _ops().get(f"{URL}booking-types/").json()

    earn = {row["booking_type"]: row["we_earn"] for row in body}
    assert "Stages: no commercial policy is active." in earn["PROJECT"]
    assert "Visit plan: no price is active." in earn["PROJECT"]


def test_an_unknown_coupon_is_a_404() -> None:
    assert _act(_ops(), str(uuid.uuid4()), "pause").status_code == HTTPStatus.NOT_FOUND

"""`POST /api/v1/customer/payment-preview/`, and a payment start that checks what was shown.

Extra work on a booking is the payment under test: it has a coupon and V Coins, and starts through
`initiate_standalone_payment_attempt` like every other payment without a checkout.
"""

from datetime import timedelta
from http import HTTPStatus
from typing import Any
from uuid import uuid4

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.commerce.models import PaymentAttempt
from apps.fulfilment.models import ScopeAmendment
from apps.identity.models import User
from apps.loyalty.models import CoinGrant, CoinTransaction, Coupon, CouponUse
from tests.fulfilment.test_amendment_coupons import (
    COIN_DISCOUNT,
    COINS,
    DISCOUNT,
    _proposed,
)

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

PREVIEW_URL = "/api/v1/customer/payment-preview/"


@pytest.fixture(autouse=True)
def _fresh_throttle() -> None:
    cache.clear()


def _client(user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _preview(user: User, amendment: ScopeAmendment, **body: Any) -> Any:
    return _client(user).post(
        PREVIEW_URL,
        {"kind": "SCOPE_AMENDMENT", "reference_id": str(amendment.id), **body},
        format="json",
    )


def _approve(user: User, amendment: ScopeAmendment, **body: Any) -> Any:
    return _client(user).post(
        f"/api/v1/scope-amendments/{amendment.id}/approve/",
        body,
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid4()),
    )


def test_without_a_coupon_or_coins_the_whole_amount_is_to_pay() -> None:
    booked, amendment = _proposed("preview-plain")

    response = _preview(booked.customer, amendment)

    assert response.status_code == HTTPStatus.OK
    body = response.json()
    assert body["to_pay_paise"] == amendment.total_paise
    assert body["coupon"] is None
    assert body["coupon_error"] is None
    assert body["coins"]["applied_coins"] == 0
    assert body["coins"]["usable_coins"] == COINS
    assert body["coins"]["saving_paise"] == COIN_DISCOUNT
    assert body["wallet"] == {"allowed": False, "balance_paise": 0, "applied_paise": 0}


def test_the_coupon_and_the_coins_come_off_together() -> None:
    booked, amendment = _proposed("preview-both")

    response = _preview(booked.customer, amendment, coupon_code="extra10", use_coins=True)

    body = response.json()
    assert body["coupon"] == {"code": "EXTRA10", "discount_paise": DISCOUNT}
    assert body["coins"]["applied_coins"] == COINS
    assert body["to_pay_paise"] == amendment.total_paise - DISCOUNT - COIN_DISCOUNT


def test_a_preview_holds_nothing() -> None:
    booked, amendment = _proposed("preview-holds-nothing")

    _preview(booked.customer, amendment, coupon_code="EXTRA10", use_coins=True)

    assert not CouponUse.objects.exists()
    assert not CoinTransaction.objects.filter(status=CoinTransaction.Status.RESERVED).exists()


def test_a_refused_coupon_comes_back_with_its_message() -> None:
    booked, amendment = _proposed("preview-paused")
    Coupon.objects.update(status=Coupon.Status.PAUSED)

    response = _preview(booked.customer, amendment, coupon_code="EXTRA10")

    assert response.status_code == HTTPStatus.OK
    body = response.json()
    assert body["coupon"] is None
    assert body["coupon_error"] == {"code": "coupon_paused", "message": "This offer has ended."}
    assert body["to_pay_paise"] == amendment.total_paise


def test_coins_still_waiting_come_back_with_their_unlock_date() -> None:
    booked, amendment = _proposed("preview-pending")
    unlocks_at = timezone.now() + timedelta(days=3)
    CoinGrant.objects.filter(customer=booked.customer).update(
        status=CoinGrant.Status.PENDING,
        locked_coins=120,
        spendable_coins=0,
        available_at=unlocks_at,
    )

    coins = _preview(booked.customer, amendment).json()["coins"]

    assert coins["usable_coins"] == 0
    assert coins["pending_coins"] == 120
    assert coins["next_unlock_coins"] == 120
    assert coins["next_unlock_at"] is not None


def test_somebody_elses_payment_is_a_404() -> None:
    _booked, amendment = _proposed("preview-stranger")
    stranger = User.objects.create(phone_number="+919999900077")

    assert _preview(stranger, amendment).status_code == HTTPStatus.NOT_FOUND


def test_signing_in_is_required() -> None:
    response = APIClient().post(PREVIEW_URL, {}, format="json")

    assert response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN)


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"kind": "NOT_A_PAYMENT", "reference_id": str(uuid4())},
        {"kind": "SCOPE_AMENDMENT"},
        {"kind": "SELF_PICKUP_RENTAL", "asset_id": str(uuid4())},
        {
            "kind": "SELF_PICKUP_RENTAL",
            "asset_id": str(uuid4()),
            "start_date": "2030-01-05",
            "end_date": "2030-01-05",
        },
    ],
)
def test_bad_input_is_a_400(body: dict[str, Any]) -> None:
    booked, _amendment = _proposed("preview-bad-input")

    response = _client(booked.customer).post(PREVIEW_URL, body, format="json")

    assert response.status_code == HTTPStatus.BAD_REQUEST


def test_starting_the_payment_for_the_amount_shown_succeeds() -> None:
    booked, amendment = _proposed("preview-start")
    shown = _preview(booked.customer, amendment, coupon_code="EXTRA10", use_coins=True).json()

    response = _approve(
        booked.customer,
        amendment,
        coupon_code="EXTRA10",
        coin_burn_amount=shown["coins"]["applied_coins"],
        expected_to_pay_paise=shown["to_pay_paise"],
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["razorpay_amount_paise"] == shown["to_pay_paise"]


def test_a_coupon_paused_after_the_preview_is_a_409_with_the_fresh_preview() -> None:
    booked, amendment = _proposed("preview-start-paused")
    shown = _preview(booked.customer, amendment, coupon_code="EXTRA10").json()
    Coupon.objects.update(status=Coupon.Status.PAUSED)

    response = _approve(
        booked.customer,
        amendment,
        coupon_code="EXTRA10",
        expected_to_pay_paise=shown["to_pay_paise"],
    )

    assert response.status_code == HTTPStatus.CONFLICT
    error = response.json()["error"]
    assert error["code"] == "payment_preview_changed"
    assert error["details"]["preview"]["to_pay_paise"] == amendment.total_paise
    assert error["details"]["preview"]["coupon_error"]["code"] == "coupon_paused"
    assert not PaymentAttempt.objects.filter(
        purpose=PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION
    ).exists()


def test_a_different_amount_is_a_409_even_without_a_coupon() -> None:
    booked, amendment = _proposed("preview-start-amount")

    response = _approve(booked.customer, amendment, expected_to_pay_paise=amendment.total_paise - 1)

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "payment_preview_changed"
    amendment.refresh_from_db()
    assert amendment.status == ScopeAmendment.Status.PROPOSED


def test_coming_back_to_a_started_payment_shows_what_it_holds() -> None:
    """Regression: the customer's own held coupon used to count against them here.

    The coupon allows one use per customer, so checking it again refused it with
    `coupon_used_up`, showed the full price, and the resumed payment then failed with 409.
    """
    booked, amendment = _proposed("preview-resume")
    first = _approve(
        booked.customer, amendment, coupon_code="EXTRA10", coin_burn_amount=COINS
    ).json()

    shown = _preview(booked.customer, amendment, coupon_code="EXTRA10").json()

    assert shown["payment_attempt_id"] == first["payment_attempt_id"]
    assert shown["coupon_error"] is None
    assert shown["coupon"] == {"code": "EXTRA10", "discount_paise": DISCOUNT}
    assert shown["coins"]["applied_coins"] == COINS
    assert shown["to_pay_paise"] == amendment.total_paise - DISCOUNT - COIN_DISCOUNT

    resumed = _approve(
        booked.customer,
        amendment,
        coupon_code="EXTRA10",
        coin_burn_amount=COINS,
        expected_to_pay_paise=shown["to_pay_paise"],
    )
    assert resumed.status_code == HTTPStatus.OK
    assert resumed.json()["payment_attempt_id"] == first["payment_attempt_id"]


def test_a_payment_not_started_yet_has_no_attempt_id() -> None:
    booked, amendment = _proposed("preview-no-attempt")

    assert _preview(booked.customer, amendment).json()["payment_attempt_id"] is None


def test_resuming_with_an_amount_the_payment_is_not_for_is_refused() -> None:
    booked, amendment = _proposed("preview-start-resume")
    assert _approve(booked.customer, amendment).status_code == HTTPStatus.OK

    response = _approve(booked.customer, amendment, expected_to_pay_paise=amendment.total_paise - 1)

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "payment_already_started"

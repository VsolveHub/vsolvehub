"""A partner never learns how the customer paid: not the coupon, the V Coins or the wallet."""

import json
from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.commerce.models import PaymentAttempt
from apps.notifications.models import NotificationIntent
from tests.commerce.reference_booking import (
    BILL,
    COUPON_CODE,
    CUSTOMER_PAID,
    event,
    give_coins,
    give_wallet,
    offer_coupon,
    ready_to_pay,
    start,
)
from tests.fulfilment.test_fulfilment_api import _partner_client

pytestmark = pytest.mark.django_db(transaction=True)

#: Names that would say something about how the customer paid.
PRIVATE_KEYS = {
    "payment_summary",
    "pending_payment",
    "coupon_code",
    "coupon_discount_paise",
    "coupon_share_paise",
    "coins_used",
    "coins_burned",
    "coin_value_paise",
    "coin_discount_paise",
    "wallet_paise",
    "wallet_reserved_paise",
    "customer_paid_paise",
    "gateway_amount_paise",
}


def _keys(body: Any) -> set[str]:
    if isinstance(body, dict):
        return set(body) | {key for value in body.values() for key in _keys(value)}
    if isinstance(body, list):
        return {key for value in body for key in _keys(value)}
    return set()


def _assert_private(body: Any, *, where: str) -> None:
    assert not _keys(body) & PRIVATE_KEYS, where
    text = json.dumps(body)
    assert COUPON_CODE not in text, where
    # What the customer paid gives the discount away as surely as its code does.
    assert str(CUSTOMER_PAID) not in text, where


@pytest.fixture
def paid_booking(monkeypatch: pytest.MonkeyPatch) -> tuple[APIClient, PaymentAttempt]:
    ready = ready_to_pay(monkeypatch)
    offer_coupon(ready.customer)
    give_coins(ready.customer, 111)
    give_wallet(ready.customer, 2_345)
    attempt = start(ready, coupon=COUPON_CODE, coins=111, wallet=2_345)
    order = event(attempt)
    assert order is not None
    return _partner_client(order.bookings.get().partner), attempt


def test_no_partner_screen_shows_how_the_customer_paid(
    paid_booking: tuple[APIClient, PaymentAttempt],
) -> None:
    client, attempt = paid_booking
    order = attempt.funded_order
    booking = order.bookings.get()
    for path in (
        "/api/v1/partner/bookings/",
        f"/api/v1/partner/bookings/{booking.id}/",
        "/api/v1/partner/earnings/",
        "/api/v1/partner/ledger/",
        "/api/v1/partner/performance/",
    ):
        response = client.get(path)
        assert response.status_code == 200, (path, response.content)
        _assert_private(response.json(), where=path)


def test_no_partner_can_read_the_customers_booking_or_receipt(
    paid_booking: tuple[APIClient, PaymentAttempt],
) -> None:
    client, attempt = paid_booking
    for path in (
        f"/api/v1/booking-groups/{attempt.booking_group_id}/",
        f"/api/v1/booking-groups/{attempt.booking_group_id}/refund-summary/",
        f"/api/v1/payment-attempts/{attempt.id}/",
    ):
        assert client.get(path).status_code in (403, 404), path


def test_partner_messages_never_mention_the_payment(
    paid_booking: tuple[APIClient, PaymentAttempt],
) -> None:
    _client, attempt = paid_booking
    partner_user = attempt.funded_order.bookings.get().partner.user
    notices = NotificationIntent.objects.filter(recipient=partner_user)
    assert notices.exists()
    for notice in notices:
        _assert_private(notice.context, where=notice.template_code)


def test_the_customer_does_see_it(paid_booking: tuple[APIClient, PaymentAttempt]) -> None:
    _client, attempt = paid_booking
    client = APIClient()
    client.force_authenticate(user=attempt.funded_order.customer)
    body = client.get(f"/api/v1/booking-groups/{attempt.booking_group_id}/").json()[
        "payment_summary"
    ]
    assert body["bill_paise"] == BILL
    assert (body["coupon_code"], body["coins_used"], body["wallet_paise"]) == (
        COUPON_CODE,
        111,
        2_345,
    )

"""The ₹358.93 booking reads the same on every Operations screen, report and export."""

import csv
import io

import pytest
from django.utils import timezone

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.money_metrics import money_metrics
from apps.commerce.services import submit_refund
from tests.commerce.reference_booking import (
    BILL,
    COIN_PAISE,
    COUPON,
    COUPON_CODE,
    CUSTOMER_PAID,
    Ready,
    event,
    give_coins,
    give_wallet,
    offer_coupon,
    ready_to_pay,
    start,
)
from tests.commerce.refund_support import hold_refunds
from tests.commerce.test_money_invariants import _back
from tests.commerce.test_payment_capture import _refund_operator_client
from tests.test_list_pagination import _ops_client

pytestmark = pytest.mark.django_db(transaction=True)

COINS = 300
WALLET = 7_777
ONLINE = CUSTOMER_PAID - COINS * COIN_PAISE - WALLET


@pytest.fixture
def paid(monkeypatch: pytest.MonkeyPatch) -> tuple[Ready, PaymentAttempt]:
    hold_refunds(monkeypatch)
    ready = ready_to_pay(monkeypatch)
    offer_coupon(ready.customer)
    give_coins(ready.customer, COINS)
    give_wallet(ready.customer, WALLET)
    attempt = start(ready, coupon=COUPON_CODE, coins=COINS, wallet=WALLET)
    event(attempt)
    attempt.refresh_from_db()
    return ready, attempt


def test_the_metrics_add_up_before_and_after_a_refund(
    paid: tuple[Ready, PaymentAttempt],
) -> None:
    _ready, attempt = paid
    before = money_metrics()
    assert before.bill_value == BILL
    assert before.coupon_funded == COUPON
    assert before.customer_paid == CUSTOMER_PAID == before.net_customer_payment
    assert (before.coins_used, before.wallet_used, before.online_collected) == (
        COINS * COIN_PAISE,
        WALLET,
        ONLINE,
    )

    waiting = _back(attempt, 20_000, "part", submit=False)
    asked = money_metrics()
    assert asked.cash_refunded == 0
    assert asked.outstanding_refund == waiting.cash_paise > 0
    assert asked.net_customer_payment == CUSTOMER_PAID, "nothing has been returned yet"

    submit_refund(refund_id=waiting.id)
    after = money_metrics()
    assert after.outstanding_refund == 0
    assert after.gross_reversal == 20_000
    assert after.cash_refunded + after.coins_restored + after.coupon_reversed == 20_000
    assert after.net_customer_payment == CUSTOMER_PAID - after.cash_refunded - after.coins_restored
    assert after.customer_paid == CUSTOMER_PAID, "a refund never rewrites the payment"


def test_screen_and_every_export_show_the_same_row(paid: tuple[Ready, PaymentAttempt]) -> None:
    del paid
    client = _ops_client()
    today = timezone.localdate().isoformat()
    query = {"date_start": today, "date_end": today}

    body = client.get("/api/v1/ops/reports/payments/", query).json()
    row = next(row for row in body["rows"] if row["coupon_code"] == COUPON_CODE)
    money = {
        "bill_paise": BILL,
        "coupon_paise": COUPON,
        "coins_paise": COINS * COIN_PAISE,
        "wallet_paise": WALLET,
        "online_paise": ONLINE,
        "customer_paid_paise": CUSTOMER_PAID,
    }
    assert {key: row[key] for key in money} == money

    labels = {column["key"]: column["label"] for column in body["columns"]}
    text = client.get("/api/v1/ops/reports/payments.csv", query).content.decode("utf-8-sig")
    exported = next(
        line for line in csv.DictReader(io.StringIO(text)) if line["Coupon code"] == COUPON_CODE
    )
    for key, paise in money.items():
        assert exported[f"{labels[key]} (₹)"].replace(",", "") == f"{paise / 100:.2f}"

    for kind, start_bytes in (("xlsx", b"PK"), ("pdf", b"%PDF")):
        response = client.get(f"/api/v1/ops/reports/payments.{kind}", query)
        assert response.status_code == 200
        assert response.content.startswith(start_bytes)


def test_operations_send_a_refused_refund_again_once(
    paid: tuple[Ready, PaymentAttempt],
) -> None:
    _ready, attempt = paid
    refused = _back(attempt, 20_000, "part", submit=False)
    url = f"/api/v1/finance/refunds/{refused.id}/retry/"
    client, _operator = _refund_operator_client()
    assert client.post(url, HTTP_IDEMPOTENCY_KEY="too-early").status_code == 409

    Refund.objects.filter(id=refused.id).update(status=Refund.Status.FAILED)
    first = client.post(url, HTTP_IDEMPOTENCY_KEY="retry-1")
    again = client.post(url, HTTP_IDEMPOTENCY_KEY="retry-2")

    assert first.status_code == 202, first.json()
    assert again.json()["id"] == first.json()["id"]
    assert Refund.objects.filter(payment_attempt=attempt).count() == 2
    assert money_metrics().outstanding_refund == refused.cash_paise, "owed once, not twice"

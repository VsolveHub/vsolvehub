"""Coupon and V Coin cost in the payments report and the Operations money views."""

import uuid
from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.commerce.home_money import home_money_summary
from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.money_metrics import money_metrics
from apps.commerce.ops_money import Period
from apps.identity.models import User
from apps.loyalty.models import Coupon, CouponUse
from apps.rental.money import rental_money_summary
from apps.requirements.ops_money import workforce_money_summary
from tests.test_list_pagination import _ops_client

pytestmark = pytest.mark.django_db

ALL = Period("all", None, None)
URL = "/api/v1/ops/reports/payments/"


def _payment(
    purpose: str = PaymentAttempt.Purpose.M2_BOOKING_FEE, *, captured: bool = True, **funding: int
) -> PaymentAttempt:
    return PaymentAttempt.objects.create(
        checkout=None,
        purpose=purpose,
        idempotency_key=str(uuid.uuid4()),
        provider="fake",
        amount_paise=57_613,
        currency="INR",
        captured_at=timezone.now() if captured else None,
        **funding,
    )


def _refund(attempt: PaymentAttempt, status: str, **shares: int) -> None:
    Refund.objects.create(
        payment_attempt=attempt,
        amount_paise=20_000,
        reason_code="test",
        status=status,
        gateway_refund_paise=1,
        **shares,
    )


def _with_coupon(attempt: PaymentAttempt, code: str) -> None:
    customer = User.objects.create_user(phone_number=f"+9198765{uuid.uuid4().int % 100000:05d}")
    now = timezone.now()
    coupon = Coupon.objects.create(
        code=code,
        title=code,
        customer_line=code,
        discount_type=Coupon.DiscountType.FLAT,
        flat_paise=5_000,
        starts_at=now - timedelta(days=1),
        ends_at=now + timedelta(days=1),
        created_by=customer,
    )
    CouponUse.objects.create(
        coupon=coupon,
        customer=customer,
        payment_attempt=attempt,
        booking_type="CREW",
        payment_kind="BOOKING_FEE",
        base_paise=49_900,
        discount_paise=5_000,
        rule_snapshot={"code": code},
    )


def _totals(body: Any) -> dict[str, int]:
    return {row["key"]: row["value"] for row in body["totals"]}


def _costs() -> tuple[int, int]:
    metrics = money_metrics(PaymentAttempt.objects.all())
    return metrics.coupon_cost, metrics.coin_cost


def test_cost_is_what_was_given() -> None:
    _payment(coupon_discount_paise=5_000, coin_discount_paise=10_000, coins_burned=1_000)
    _payment(coupon_discount_paise=2_000)

    assert _costs() == (7_000, 10_000)


def test_an_unpaid_payment_costs_nothing() -> None:
    _payment(captured=False, coupon_discount_paise=5_000)

    assert _costs() == (0, 0)


def test_a_refunded_share_comes_off_the_cost() -> None:
    attempt = _payment(coupon_discount_paise=5_000, coin_discount_paise=10_000, coins_burned=1_000)
    _refund(attempt, Refund.Status.SUCCEEDED, coupon_share_paise=2_000, coin_share_paise=4_000)

    assert _costs() == (3_000, 6_000)


def test_a_refund_that_has_not_succeeded_changes_nothing() -> None:
    attempt = _payment(coupon_discount_paise=5_000)
    _refund(attempt, Refund.Status.FAILED, coupon_share_paise=2_000)

    assert _costs() == (5_000, 0)


def test_every_row_adds_up_to_its_amount() -> None:
    _payment()
    _payment(coupon_discount_paise=5_000, coin_discount_paise=10_000, coins_burned=1_000)
    _payment(wallet_reserved_paise=7_613, coupon_discount_paise=50_000)

    rows = _ops_client().get(URL).json()["rows"]

    assert len(rows) == 3
    for row in rows:
        parts = row["online_paise"] + row["wallet_paise"] + row["coupon_paise"] + row["coins_paise"]
        assert parts == row["bill_paise"]


def test_the_report_finds_one_coupons_payments_by_its_code() -> None:
    wanted = _payment(coupon_discount_paise=5_000)
    _with_coupon(wanted, "FLAT50")
    _with_coupon(_payment(coupon_discount_paise=5_000), "OTHER1")
    _payment()

    body = _ops_client().get(URL, {"q": "flat50"}).json()

    assert [row["id"] for row in body["rows"]] == [str(wanted.id)]
    assert body["rows"][0]["coupon_code"] == "FLAT50"
    assert _totals(body)["coupon_cost"] == 5_000


def test_the_report_totals_follow_the_payment_type_filter() -> None:
    _payment(coupon_discount_paise=5_000)
    _payment(PaymentAttempt.Purpose.M2_VISIT_PLAN, coupon_discount_paise=2_000)

    body = _ops_client().get(URL, {"purpose": "M2_VISIT_PLAN"}).json()

    assert _totals(body)["coupon_cost"] == 2_000


def test_the_report_totals_follow_the_day() -> None:
    today = _payment(coupon_discount_paise=5_000)
    older = _payment(coupon_discount_paise=2_000)
    long_ago = timezone.now() - timedelta(days=5)
    PaymentAttempt.objects.filter(id=older.id).update(created_at=long_ago, captured_at=long_ago)
    day = timezone.localtime(today.created_at).date().isoformat()

    body = _ops_client().get(URL, {"date_start": day, "date_end": day}).json()

    assert _totals(body)["coupon_cost"] == 5_000


@pytest.mark.parametrize(
    ("summary", "purpose"),
    [
        (home_money_summary, PaymentAttempt.Purpose.SCOPE_AMENDMENT_REVISION),
        (workforce_money_summary, PaymentAttempt.Purpose.M2_BOOKING_FEE),
        (rental_money_summary, PaymentAttempt.Purpose.A7_RENTAL_BOOKING),
    ],
)
def test_each_money_view_counts_its_own_payments(summary: Any, purpose: str) -> None:
    _payment(purpose, coupon_discount_paise=5_000, coin_discount_paise=10_000, coins_burned=1_000)
    _payment(PaymentAttempt.Purpose.M2_QUOTE_UNLOCK, captured=False, coin_discount_paise=999)

    totals = _totals(summary(ALL))

    assert totals["coupon_cost"] == 5_000
    assert totals["coin_cost"] == 10_000

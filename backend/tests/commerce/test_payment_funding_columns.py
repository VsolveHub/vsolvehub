"""Coupon and coin amounts on payments and refunds, and the constraints that guard them."""

from typing import Any

import pytest
from django.db import IntegrityError, transaction

from apps.commerce.models import PaymentAttempt, Refund


def _attempt(**funding: int) -> PaymentAttempt:
    return PaymentAttempt.objects.create(
        purpose=PaymentAttempt.Purpose.M2_BOOKING_FEE,
        provider="fake",
        amount_paise=60_000,
        **funding,
    )


@pytest.mark.parametrize(
    ("coupon", "coins", "wallet", "to_pay"),
    [
        (5_000, 0, 0, 55_000),
        (10_000, 10_000, 0, 40_000),
        (10_000, 10_000, 40_000, 0),
        (60_000, 0, 0, 0),
    ],
)
def test_the_provider_collects_what_is_left(
    coupon: int, coins: int, wallet: int, to_pay: int
) -> None:
    attempt = PaymentAttempt(
        amount_paise=60_000,
        coupon_discount_paise=coupon,
        coin_discount_paise=coins,
        wallet_reserved_paise=wallet,
    )
    assert attempt.gateway_amount_paise == to_pay


@pytest.mark.django_db
def test_coupon_coins_and_wallet_may_add_up_to_the_whole_amount() -> None:
    attempt = _attempt(
        coupon_discount_paise=10_000, coin_discount_paise=10_000, wallet_reserved_paise=40_000
    )
    assert attempt.gateway_amount_paise == 0


@pytest.mark.django_db
@pytest.mark.parametrize(
    "funding",
    [
        {"coupon_discount_paise": 60_001},
        {"coupon_discount_paise": 50_000, "coin_discount_paise": 10_001},
        {
            "coupon_discount_paise": 10_000,
            "coin_discount_paise": 10_000,
            "wallet_reserved_paise": 40_001,
        },
    ],
)
def test_funding_above_the_amount_is_refused(funding: dict[str, int]) -> None:
    with pytest.raises(IntegrityError), transaction.atomic():
        _attempt(**funding)


@pytest.mark.django_db
def test_a_refund_may_be_all_coupon_with_no_cash() -> None:
    refund = Refund.objects.create(
        payment_attempt=_attempt(coupon_discount_paise=60_000),
        amount_paise=30_000,
        gateway_refund_paise=0,
        coupon_share_paise=30_000,
        reason_code="test",
    )
    assert refund.coin_share_paise == 0
    assert refund.coins_returned == 0


@pytest.mark.django_db
@pytest.mark.parametrize(
    "shares",
    [
        # The parts add up to more than the refund.
        {"gateway_refund_paise": 5_000, "coupon_share_paise": 3_000, "coin_share_paise": 2_001},
        {"gateway_refund_paise": 5_000, "wallet_credit_paise": 5_001},
        # A null gateway share means all cash, so no coupon or coin share may sit beside it.
        {"coupon_share_paise": 1},
        {"coin_share_paise": 1},
        # Coins cannot come back from a refund that has no coin share.
        {"gateway_refund_paise": 10_000, "coins_returned": 1},
    ],
)
def test_refund_shares_that_do_not_fit_are_refused(shares: dict[str, Any]) -> None:
    attempt = _attempt()
    with pytest.raises(IntegrityError), transaction.atomic():
        Refund.objects.create(
            payment_attempt=attempt, amount_paise=10_000, reason_code="test", **shares
        )

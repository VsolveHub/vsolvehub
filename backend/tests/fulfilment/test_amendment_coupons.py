"""A coupon and V Coins on a payment with no checkout, from payment start to capture.

Extra work on a booking stands in for every purpose that starts through
`initiate_standalone_payment_attempt`.
"""

from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.commerce.providers import ProviderPayment
from apps.commerce.serializers import funding_from_request
from apps.commerce.services import complete_if_nothing_to_pay, create_provider_order
from apps.commerce.services.customer_payments import FundingRequest
from apps.foundation.models import OutboxEvent
from apps.fulfilment.amendments import (
    approve_scope_amendment,
    propose_scope_amendment,
)
from apps.fulfilment.models import PriceRevision, ScopeAmendment
from apps.loyalty.exceptions import CouponError
from apps.loyalty.models import (
    CoinBurnPolicy,
    CoinGrant,
    CoinTransaction,
    Coupon,
    CouponTarget,
    CouponUse,
)
from tests.fulfilment.amendment_support import capture_extra_work
from tests.fulfilment.test_amendments import _in_progress_booking

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

DISCOUNT = 1_000
COINS = 100
COIN_DISCOUNT = 1_000


def _proposed(key: str) -> tuple[Any, ScopeAmendment]:
    booked: Any = _in_progress_booking(key)
    amendment = propose_scope_amendment(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="One more unit of work.",
        task_quantity=2,
        expected_version=booked.booking.version,
    )
    CoinBurnPolicy.objects.update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=20, coin_value_paise=10, is_active=True)
    CoinGrant.objects.create(
        customer=booked.customer,
        coins_amount=COINS,
        locked_coins=0,
        spendable_coins=COINS,
        status=CoinGrant.Status.UNLOCKED,
    )
    now = timezone.now()
    coupon = Coupon.objects.create(
        code="EXTRA10",
        title="10 off extra work",
        customer_line="10 off extra work",
        status=Coupon.Status.ACTIVE,
        discount_type=Coupon.DiscountType.FLAT,
        flat_paise=DISCOUNT,
        starts_at=now - timedelta(days=1),
        ends_at=now + timedelta(days=7),
        created_by=booked.customer,
    )
    CouponTarget.objects.create(
        coupon=coupon, booking_type="FIXED_PRICE", payment_kinds=["EXTRA_WORK"]
    )
    return booked, amendment


def _approve(booked: Any, amendment: ScopeAmendment, funding: FundingRequest) -> PaymentAttempt:
    _approved, attempt = approve_scope_amendment(
        amendment_id=amendment.id,
        customer_id=booked.customer.id,
        idempotency_key=f"approve:{amendment.id}",
        funding=funding,
    )
    return attempt


BOTH = FundingRequest(coupon_code="EXTRA10", coin_burn_amount=COINS)


def test_the_attempt_carries_the_discounts_and_holds_both() -> None:
    booked, amendment = _proposed("coupon-hold")
    attempt = _approve(booked, amendment, BOTH)

    assert attempt.amount_paise == amendment.total_paise
    assert attempt.coupon_discount_paise == DISCOUNT
    assert attempt.coin_discount_paise == COIN_DISCOUNT
    assert attempt.gateway_amount_paise == amendment.total_paise - DISCOUNT - COIN_DISCOUNT
    assert CouponUse.objects.get(payment_attempt=attempt).status == CouponUse.Status.HELD
    assert CoinTransaction.objects.filter(
        payment_attempt=attempt, status=CoinTransaction.Status.RESERVED
    ).exists()


def test_the_provider_order_is_for_what_is_left() -> None:
    booked, amendment = _proposed("coupon-order")
    attempt = _approve(booked, amendment, BOTH)
    attempt = create_provider_order(attempt_id=attempt.id)
    assert attempt.provider_order_id


def test_capturing_the_discounted_amount_uses_the_coupon_and_burns_the_coins() -> None:
    booked, amendment = _proposed("coupon-capture")
    attempt = create_provider_order(attempt_id=_approve(booked, amendment, BOTH).id)

    outcome = capture_extra_work(
        attempt,
        ProviderPayment(
            provider_payment_id="fake_coupon_payment",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.gateway_amount_paise,
            currency=attempt.currency,
            status="captured",
        ),
    )

    assert outcome.amendment.status == ScopeAmendment.Status.AUTHORIZED
    assert CouponUse.objects.get(payment_attempt=attempt).status == CouponUse.Status.USED
    assert CoinTransaction.objects.filter(
        payment_attempt=attempt, kind=CoinTransaction.Kind.BURN
    ).exists()


def test_a_capture_of_the_full_price_does_not_match_a_discounted_payment() -> None:
    booked, amendment = _proposed("coupon-mismatch")
    attempt = create_provider_order(attempt_id=_approve(booked, amendment, BOTH).id)
    paid = capture_extra_work(
        attempt,
        ProviderPayment(
            provider_payment_id="fake_full_price",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.amount_paise,
            currency=attempt.currency,
            status="captured",
        ),
    )

    assert paid.amendment.status == ScopeAmendment.Status.PAYMENT_PENDING
    assert paid.work_tasks == []
    attempt.refresh_from_db()
    assert attempt.captured_at is None
    assert attempt.reconciliation_state == PaymentAttempt.ReconciliationState.NEEDS_ATTENTION


def test_a_refused_coupon_leaves_nothing_behind() -> None:
    booked, amendment = _proposed("coupon-refused")
    Coupon.objects.update(status=Coupon.Status.PAUSED)

    with pytest.raises(CouponError) as refused:
        _approve(booked, amendment, BOTH)

    assert refused.value.error_code == "coupon_paused"
    amendment.refresh_from_db()
    assert amendment.status == ScopeAmendment.Status.PROPOSED
    assert not PriceRevision.objects.filter(amendment=amendment).exists()
    assert not CouponUse.objects.exists()
    assert not CoinTransaction.objects.filter(status=CoinTransaction.Status.RESERVED).exists()


def test_too_many_coins_is_refused_with_a_stable_code() -> None:
    booked, amendment = _proposed("coupon-too-many-coins")
    with pytest.raises(CouponError) as refused:
        _approve(booked, amendment, FundingRequest(coin_burn_amount=COINS + 1))
    assert refused.value.error_code == "payment_funding_refused"


def test_a_payment_that_comes_to_zero_is_paid_at_once_with_no_provider_order() -> None:
    booked, amendment = _proposed("coupon-zero")
    Coupon.objects.update(flat_paise=amendment.total_paise)

    attempt = _approve(booked, amendment, FundingRequest(coupon_code="EXTRA10"))

    attempt.refresh_from_db()
    assert attempt.gateway_amount_paise == 0
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    assert attempt.captured_at is not None
    assert attempt.provider_order_id == ""
    assert not OutboxEvent.objects.filter(
        aggregate_id=attempt.id, event_type="payment_attempt.order_requested"
    ).exists()
    assert CouponUse.objects.get(payment_attempt=attempt).status == CouponUse.Status.USED
    amendment.refresh_from_db()
    assert amendment.status == ScopeAmendment.Status.AUTHORIZED
    assert PriceRevision.objects.get(amendment=amendment).authorized_at is not None


def test_a_payment_with_something_left_to_pay_is_not_completed() -> None:
    booked, amendment = _proposed("coupon-not-zero")
    attempt = _approve(booked, amendment, BOTH)

    # The provider order is created on commit here, so put the status back to the one
    # `complete_if_nothing_to_pay` acts on. Otherwise the amount is never what stops it.
    attempt.status = PaymentAttempt.Status.PROVIDER_PENDING
    assert not complete_if_nothing_to_pay(attempt=attempt)

    attempt.refresh_from_db()
    assert attempt.status != PaymentAttempt.Status.CAPTURED
    assert attempt.captured_at is None
    assert CouponUse.objects.get(payment_attempt=attempt).status == CouponUse.Status.HELD


@pytest.mark.parametrize("funding", [FundingRequest(), BOTH])
def test_resuming_with_nothing_new_returns_the_same_payment(funding: FundingRequest) -> None:
    booked, amendment = _proposed("coupon-resume")
    first = _approve(booked, amendment, BOTH)
    assert _approve(booked, amendment, funding).id == first.id


@pytest.mark.parametrize(
    "funding",
    [
        FundingRequest(coupon_code="OTHER10", coin_burn_amount=COINS),
        FundingRequest(coupon_code="EXTRA10"),
        FundingRequest(coin_burn_amount=COINS),
    ],
)
def test_resuming_with_a_different_coupon_or_coins_is_refused(funding: FundingRequest) -> None:
    booked, amendment = _proposed("coupon-resume-changed")
    _approve(booked, amendment, BOTH)
    with pytest.raises(CouponError) as refused:
        _approve(booked, amendment, funding)
    assert refused.value.error_code == "payment_already_started"


def test_adding_a_coupon_to_a_payment_started_without_one_is_refused() -> None:
    booked, amendment = _proposed("coupon-resume-added")
    _approve(booked, amendment, FundingRequest())
    with pytest.raises(CouponError) as refused:
        _approve(booked, amendment, BOTH)
    assert refused.value.error_code == "payment_already_started"


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({}, FundingRequest()),
        ({"coupon_code": " extra10 "}, FundingRequest(coupon_code="EXTRA10")),
        ({"coin_burn_amount": 25}, FundingRequest(coin_burn_amount=25)),
    ],
)
def test_the_request_fields_are_optional(body: dict[str, Any], expected: FundingRequest) -> None:
    assert funding_from_request(body) == expected


def test_a_request_without_funding_adds_nothing_to_the_idempotency_payload() -> None:
    assert FundingRequest().idempotency_payload() == {}

"""Refunds of payments made with a coupon or V Coins, to the paisa.

Case ids (F1, F2, ...) are the rows of `docs/coupons-vcoins/README.md` section 3.
"""

from datetime import datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from django.db import transaction
from django.utils import timezone

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.providers import FakePaymentProvider
from apps.commerce.services import (
    _request_automatic_refund,
    request_standalone_refund,
    submit_refund,
)
from apps.commerce.services.loyalty_funding import split_refund_amounts
from apps.fulfilment.refunds import (
    cash_back_paise,
    create_partial_refunds,
    refundable_unit_allocations,
)
from apps.identity.models import User
from apps.loyalty.models import CoinGrant, CoinTransaction, Coupon, CouponUse
from apps.loyalty.services.coins import capture_coins, reserve_coins
from tests.fulfilment.test_amendments import _in_progress_booking

P = PaymentAttempt.Purpose


def _customer() -> User:
    return User.objects.create(phone_number="+919876500601")


def _grant(customer: User, coins: int, expires_at: datetime | None = None) -> CoinGrant:
    return CoinGrant.objects.create(
        customer=customer,
        coins_amount=coins,
        locked_coins=0,
        spendable_coins=coins,
        expires_at=expires_at,
        status=CoinGrant.Status.UNLOCKED,
    )


def _paid(purpose: str, amount: int, *, coupon: int = 0, coins: int = 0) -> PaymentAttempt:
    """A captured payment. One coin is worth 10 paise. No provider payment when it came to ₹0."""
    attempt = PaymentAttempt.objects.create(
        purpose=purpose,
        provider="fake",
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        amount_paise=amount,
        coupon_discount_paise=coupon,
        coins_burned=coins,
        coin_discount_paise=coins * 10,
    )
    if attempt.gateway_amount_paise:
        attempt.provider_payment_id = f"fake_paid_{attempt.id.hex}"
        attempt.save(update_fields=("provider_payment_id",))
    return attempt


def _burn(customer: User, attempt: PaymentAttempt) -> None:
    reserve_coins(customer=customer, coins_amount=attempt.coins_burned, payment_attempt=attempt)
    capture_coins(payment_attempt_id=attempt.id)


def _use(customer: User, attempt: PaymentAttempt, booking_type: str, kind: str) -> CouponUse:
    now = timezone.now()
    coupon = Coupon.objects.create(
        code=f"R{uuid4().hex[:10].upper()}",
        title="Refund test",
        customer_line="Refund test",
        status=Coupon.Status.ACTIVE,
        discount_type=Coupon.DiscountType.FLAT,
        flat_paise=attempt.coupon_discount_paise,
        starts_at=now - timedelta(days=1),
        ends_at=now + timedelta(days=7),
        created_by=customer,
    )
    return CouponUse.objects.create(
        coupon=coupon,
        customer=customer,
        payment_attempt=attempt,
        booking_type=booking_type,
        payment_kind=kind,
        base_paise=attempt.amount_paise,
        discount_paise=attempt.coupon_discount_paise,
        status=CouponUse.Status.USED,
        rule_snapshot={},
    )


def _refund(attempt: PaymentAttempt, amount: int) -> Refund:
    refund = request_standalone_refund(
        payment_attempt_id=attempt.id,
        amount_paise=amount,
        reason_code="test",
        idempotency_key=str(uuid4()),
    )
    return submit_refund(refund_id=refund.id)


@pytest.fixture
def provider_refunds(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """The amount of every refund the provider was asked for."""
    asked: list[int] = []
    original = FakePaymentProvider.create_refund

    def create_refund(self: FakePaymentProvider, **kwargs: Any) -> Any:
        asked.append(kwargs["amount_paise"])
        return original(self, **kwargs)

    monkeypatch.setattr(FakePaymentProvider, "create_refund", create_refund)
    return asked


# --- the split -----------------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("refund_paise", "cash", "coupon"),
    [
        pytest.param(57_613, 52_613, 5_000, id="F1 cancelled free"),
        pytest.param(47_713, 43_573, 4_140, id="F2 fee of 99 kept"),
    ],
)
def test_f1_f2_the_coupon_share_is_not_cash(refund_paise: int, cash: int, coupon: int) -> None:
    attempt = PaymentAttempt(amount_paise=57_613, coupon_discount_paise=5_000)

    split = split_refund_amounts(attempt=attempt, refund_paise=refund_paise)

    assert (split.cash_paise, split.coupon_paise, split.coin_paise) == (cash, coupon, 0)


@pytest.mark.django_db
def test_partial_refunds_add_up_to_exactly_what_was_paid() -> None:
    attempt = PaymentAttempt.objects.create(
        purpose=P.M2_BOOKING_FEE,
        provider="fake",
        amount_paise=100,
        coupon_discount_paise=33,
        coins_burned=33,
        coin_discount_paise=33,
    )
    for part in (33, 33, 34):
        split = split_refund_amounts(attempt=attempt, refund_paise=part)
        assert min(split.cash_paise, split.coupon_paise, split.coin_paise) >= 0
        assert split.cash_paise + split.coupon_paise + split.coin_paise == part
        Refund.objects.create(
            payment_attempt=attempt,
            amount_paise=part,
            reason_code="test",
            idempotency_key=str(uuid4()),
            **split.refund_fields(),
        )

    refunds = list(attempt.refunds.all())
    assert sum(refund.cash_paise for refund in refunds) == 34
    assert sum(refund.coupon_share_paise for refund in refunds) == 33
    assert sum(refund.coin_share_paise for refund in refunds) == 33


@pytest.mark.django_db
def test_a_refund_from_before_the_split_was_stored_counts_as_cash() -> None:
    attempt = _paid(P.M2_BOOKING_FEE, 10_000)
    Refund.objects.create(payment_attempt=attempt, amount_paise=4_000, reason_code="old")

    assert split_refund_amounts(attempt=attempt, refund_paise=6_000).gateway_paise == 6_000
    with pytest.raises(ValueError, match="exceeds"):
        split_refund_amounts(attempt=attempt, refund_paise=6_001)


# --- the whole way to the provider ---------------------------------------------------------------


@pytest.mark.django_db
def test_f3_one_visit_share_returns_cash_and_coins(provider_refunds: list[int]) -> None:
    customer = _customer()
    expires_at = timezone.now() + timedelta(days=40)
    grant = _grant(customer, 500, expires_at)
    attempt = _paid(P.M2_VISIT_PLAN, 12_900, coins=258)
    _burn(customer, attempt)

    refund = _refund(attempt, 6_450)

    assert provider_refunds == [5_160]
    assert refund.cash_paise == 5_160
    assert refund.coin_share_paise == 1_290
    refund.refresh_from_db()
    assert refund.coins_returned == 129
    grant.refresh_from_db()
    assert (grant.spendable_coins, grant.burned_coins) == (242 + 129, 129)
    assert grant.expires_at == expires_at
    returned = CoinTransaction.objects.get(kind=CoinTransaction.Kind.RETURN)
    assert (returned.amount, returned.payment_attempt_id) == (129, attempt.id)


@pytest.mark.django_db
def test_f4_a_free_visit_plan_refunds_nothing_and_never_calls_the_provider(
    provider_refunds: list[int],
) -> None:
    attempt = _paid(P.M2_VISIT_PLAN, 12_900, coupon=12_900)
    use = _use(_customer(), attempt, "PROJECT", "VISIT_PLAN")

    refund = _refund(attempt, 6_450)

    assert refund.status == Refund.Status.SUCCEEDED
    assert (refund.cash_paise, refund.coupon_share_paise) == (0, 6_450)
    assert provider_refunds == []
    use.refresh_from_db()
    assert use.status == CouponUse.Status.USED


@pytest.mark.django_db
def test_f5_a_deposit_comes_back_in_full_as_cash(provider_refunds: list[int]) -> None:
    customer = _customer()
    _grant(customer, 2_000)
    attempt = _paid(P.A7_RENTAL_BOOKING, 310_000, coupon=10_000, coins=2_000)
    _burn(customer, attempt)

    refund = _request_automatic_refund(
        attempt=attempt, reason_code="test", amount_paise=200_000, deposit_only=True
    )
    refund = submit_refund(refund_id=refund.id)

    assert provider_refunds == [200_000]
    assert (refund.coupon_share_paise, refund.coin_share_paise) == (0, 0)
    refund.refresh_from_db()
    assert refund.coins_returned == 0


# --- the coupon ----------------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_coupon_is_returned_only_once_nothing_is_kept() -> None:
    attempt = _paid(P.M2_BOOKING_FEE, 60_000, coupon=10_000)
    use = _use(_customer(), attempt, "CREW", "BOOKING_FEE")

    _refund(attempt, 30_000)
    use.refresh_from_db()
    assert use.status == CouponUse.Status.USED

    _refund(attempt, 30_000)
    use.refresh_from_db()
    assert use.status == CouponUse.Status.RETURNED


# --- the coins -----------------------------------------------------------------------------------


@pytest.mark.django_db
def test_coins_go_back_to_the_grant_that_expires_last_first() -> None:
    customer = _customer()
    sooner = _grant(customer, 100, timezone.now() + timedelta(days=5))
    later = _grant(customer, 100, timezone.now() + timedelta(days=50))
    attempt = _paid(P.M2_BOOKING_FEE, 10_000, coins=200)
    _burn(customer, attempt)

    _refund(attempt, 7_500)

    sooner.refresh_from_db()
    later.refresh_from_db()
    assert later.spendable_coins == 100
    assert later.status == CoinGrant.Status.UNLOCKED
    assert sooner.spendable_coins == 50


@pytest.mark.django_db
def test_coins_of_an_expired_grant_are_not_returned() -> None:
    customer = _customer()
    sooner = _grant(customer, 100, timezone.now() + timedelta(days=5))
    later = _grant(customer, 100, timezone.now() + timedelta(days=50))
    attempt = _paid(P.M2_BOOKING_FEE, 10_000, coins=200)
    _burn(customer, attempt)
    CoinGrant.objects.filter(id=sooner.id).update(expires_at=timezone.now())

    refund = _refund(attempt, 10_000)

    refund.refresh_from_db()
    assert refund.coin_share_paise == 2_000
    assert refund.coins_returned == 100
    sooner.refresh_from_db()
    later.refresh_from_db()
    assert (sooner.spendable_coins, later.spendable_coins) == (0, 100)


@pytest.mark.django_db
def test_submitting_a_refund_twice_returns_the_coins_once() -> None:
    customer = _customer()
    grant = _grant(customer, 100)
    attempt = _paid(P.M2_BOOKING_FEE, 10_000, coins=100)
    _burn(customer, attempt)

    refund = _refund(attempt, 10_000)
    submit_refund(refund_id=refund.id)

    grant.refresh_from_db()
    assert grant.spendable_coins == 100


# --- booking cancellations -----------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
@pytest.mark.usefixtures("partner_gates_open")
def test_a_booking_refund_does_not_pay_out_the_coupon() -> None:
    """Regression: this path stored no split, so the provider was asked for the full price."""
    booked: Any = _in_progress_booking("coupon-refund")
    unit = booked.booking.fulfilment_unit
    attempt = PaymentAttempt.objects.filter(allocations__fulfilment_unit=unit).distinct().get()
    PaymentAttempt.objects.filter(id=attempt.id).update(coupon_discount_paise=1_000)
    parts = refundable_unit_allocations(unit=unit, for_update=False)
    total = sum(available for _allocation, available in parts)
    promised = cash_back_paise(parts, total)

    with transaction.atomic():
        (refund,) = create_partial_refunds(
            booking=booked.booking,
            unit=unit,
            refund_amount_paise=total,
            reason_code="test",
            requested_by_id=booked.customer.id,
            idempotency_key="coupon-refund",
        )

    assert refund.amount_paise == total
    assert refund.coupon_share_paise == 1_000
    assert refund.gateway_refund_paise == total - 1_000
    assert promised == refund.cash_paise == total - 1_000

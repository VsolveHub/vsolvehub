"""Database constraints on coupons, their targets and their uses (brief section 2.4)."""

from datetime import timedelta
from typing import Any

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.identity.models import User
from apps.loyalty.models import Coupon, CouponTarget, CouponUse

pytestmark = pytest.mark.django_db


@pytest.fixture
def user() -> User:
    return User.objects.create(phone_number="+919876500301")


def _coupon(user: User, **overrides: Any) -> Coupon:
    now = timezone.now()
    fields: dict[str, Any] = {
        "code": "FLAT50",
        "title": "50 off",
        "customer_line": "Save 50 on your booking",
        "discount_type": Coupon.DiscountType.FLAT,
        "flat_paise": 5_000,
        "starts_at": now,
        "ends_at": now + timedelta(days=7),
        "created_by": user,
    }
    fields.update(overrides)
    return Coupon.objects.create(**fields)


def test_a_new_coupon_is_a_listed_draft_with_one_use_per_customer(user: User) -> None:
    coupon = _coupon(user)
    assert coupon.status == Coupon.Status.DRAFT
    assert coupon.uses_per_customer == 1
    assert coupon.show_in_offers
    assert not coupon.first_booking_only


def test_a_percent_coupon_with_a_maximum_is_allowed(user: User) -> None:
    _coupon(user, discount_type="PERCENT", flat_paise=None, percent=20, max_discount_paise=10_000)


@pytest.mark.parametrize(
    "overrides",
    [
        {"code": "ABC"},
        {"code": "flat50"},
        {"code": "FLAT-50"},
        {"title": ""},
        {"customer_line": ""},
        {"status": "UNKNOWN"},
        {"flat_paise": None},
        {"flat_paise": 0},
        {"percent": 10},
        {"discount_type": "PERCENT", "flat_paise": None, "percent": 20},
        {"discount_type": "PERCENT", "flat_paise": None, "max_discount_paise": 10_000},
        {"discount_type": "PERCENT", "flat_paise": None, "percent": 0, "max_discount_paise": 1},
        {"discount_type": "PERCENT", "flat_paise": None, "percent": 101, "max_discount_paise": 1},
        {"discount_type": "PERCENT", "flat_paise": None, "percent": 20, "max_discount_paise": 0},
        {"min_amount_paise": 0},
        {"uses_per_customer": 0},
        {"total_uses": 0},
        {"budget_paise": 0},
    ],
)
def test_a_coupon_outside_its_bounds_is_refused(user: User, overrides: dict[str, Any]) -> None:
    with pytest.raises(IntegrityError), transaction.atomic():
        _coupon(user, **overrides)


def test_a_coupon_must_end_after_it_starts(user: User) -> None:
    now = timezone.now()
    with pytest.raises(IntegrityError), transaction.atomic():
        _coupon(user, starts_at=now, ends_at=now)


def test_a_code_is_unique(user: User) -> None:
    _coupon(user)
    with pytest.raises(IntegrityError), transaction.atomic():
        _coupon(user)


@pytest.mark.parametrize(
    ("booking_type", "kinds"),
    [("CREW", []), ("CREW", ["RENT"]), ("RENTAL", ["RENT", "BOOKING"]), ("STAYS", ["BOOKING"])],
)
def test_a_target_needs_payments_that_belong_to_its_type(
    user: User, booking_type: str, kinds: list[str]
) -> None:
    coupon = _coupon(user)
    with pytest.raises(IntegrityError), transaction.atomic():
        CouponTarget.objects.create(coupon=coupon, booking_type=booking_type, payment_kinds=kinds)


def test_a_coupon_has_one_target_per_booking_type(user: User) -> None:
    coupon = _coupon(user)
    target = CouponTarget.objects.create(
        coupon=coupon, booking_type="CREW", payment_kinds=["BOOKING_FEE"]
    )
    assert target.all_categories
    with pytest.raises(IntegrityError), transaction.atomic():
        CouponTarget.objects.create(
            coupon=coupon, booking_type="CREW", payment_kinds=["BOOKING_FEE"]
        )


def _use(coupon: Coupon, attempt: PaymentAttempt, **overrides: Any) -> CouponUse:
    fields: dict[str, Any] = {
        "coupon": coupon,
        "customer": coupon.created_by,
        "payment_attempt": attempt,
        "booking_type": "CREW",
        "payment_kind": "BOOKING_FEE",
        "base_paise": 60_000,
        "discount_paise": 5_000,
        "rule_snapshot": {},
    }
    fields.update(overrides)
    return CouponUse.objects.create(**fields)


@pytest.fixture
def attempt() -> PaymentAttempt:
    return PaymentAttempt.objects.create(
        purpose=PaymentAttempt.Purpose.M2_BOOKING_FEE, provider="fake", amount_paise=60_000
    )


def test_a_new_use_is_held(user: User, attempt: PaymentAttempt) -> None:
    assert _use(_coupon(user), attempt).status == CouponUse.Status.HELD


@pytest.mark.parametrize(
    "overrides",
    [
        {"discount_paise": 0},
        {"discount_paise": 60_001},
        {"payment_kind": "RENT"},
        {"status": "UNKNOWN"},
    ],
)
def test_a_use_outside_its_bounds_is_refused(
    user: User, attempt: PaymentAttempt, overrides: dict[str, Any]
) -> None:
    coupon = _coupon(user)
    with pytest.raises(IntegrityError), transaction.atomic():
        _use(coupon, attempt, **overrides)


def test_one_payment_takes_one_coupon(user: User, attempt: PaymentAttempt) -> None:
    coupon = _coupon(user)
    _use(coupon, attempt)
    with pytest.raises(IntegrityError), transaction.atomic():
        _use(coupon, attempt)

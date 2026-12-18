"""Coupon, then V Coins, then wallet: the split and the hold, to the paisa.

Case ids (A1, G2, ...) are the rows of `docs/coupons-vcoins/README.md` section 3.
"""

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from typing import Any
from uuid import UUID, uuid4

import pytest
from django.db import close_old_connections, transaction
from django.utils import timezone

from apps.catalog.models import Category
from apps.commerce.models import PaymentAttempt
from apps.commerce.services.customer_payments import CustomerPayment, DiscountPart
from apps.commerce.services.loyalty_funding import (
    PaymentFunding,
    capture_payment_funding,
    quote_payment_funding,
    release_payment_funding,
    reserve_payment_funding,
)
from apps.identity.models import User
from apps.loyalty.exceptions import CouponError
from apps.loyalty.models import (
    PAYMENT_KINDS_BY_BOOKING_TYPE,
    BookingType,
    CoinBurnPolicy,
    CoinGrant,
    Coupon,
    CouponTarget,
    CouponUse,
    CustomerCompletion,
    PaymentKind,
)

pytestmark = pytest.mark.django_db

P = PaymentAttempt.Purpose
PARTNER_PHONE = "+919876500499"


@pytest.fixture(autouse=True)
def _coin_rule() -> None:
    CoinBurnPolicy.objects.update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=20, coin_value_paise=10, is_active=True)


def _customer(coins: int = 0, phone: str = "+919876500401") -> User:
    user = User.objects.create(phone_number=phone)
    if coins:
        CoinGrant.objects.create(
            customer=user,
            coins_amount=coins,
            locked_coins=0,
            spendable_coins=coins,
            status=CoinGrant.Status.UNLOCKED,
        )
    return user


def _category(name: str) -> UUID:
    category, _ = Category.objects.get_or_create(
        slug=f"coupon-test-{name}", defaults={"name": name}
    )
    return category.id


def _coupon(
    *booking_types: BookingType,
    kinds: list[str] | None = None,
    categories: list[UUID] | None = None,
    **fields: Any,
) -> Coupon:
    now = timezone.now()
    values: dict[str, Any] = {
        "code": "FLAT50",
        "title": "Test coupon",
        "customer_line": "Test coupon",
        "status": Coupon.Status.ACTIVE,
        "discount_type": Coupon.DiscountType.FLAT,
        "flat_paise": 5_000,
        "starts_at": now - timedelta(days=1),
        "ends_at": now + timedelta(days=7),
    }
    values.update(fields)
    if values["discount_type"] == Coupon.DiscountType.PERCENT:
        values["flat_paise"] = None
    creator, _ = User.objects.get_or_create(phone_number="+919876500400")
    coupon = Coupon.objects.create(created_by=creator, **values)
    for booking_type in booking_types or (BookingType.FIXED_PRICE,):
        target = CouponTarget.objects.create(
            coupon=coupon,
            booking_type=booking_type,
            all_categories=categories is None,
            payment_kinds=kinds or list(PAYMENT_KINDS_BY_BOOKING_TYPE[booking_type]),
        )
        if categories:
            target.categories.set(Category.objects.filter(id__in=categories))
    return coupon


def _payment(
    purpose: str,
    amount: int,
    bases: dict[str, int],
    deposit: int = 0,
    partner_phones: frozenset[str] = frozenset(),
) -> CustomerPayment:
    return CustomerPayment(
        purpose=purpose,
        amount_paise=amount,
        deposit_paise=deposit,
        discount_parts=tuple(
            DiscountPart(frozenset({_category(name)}), base) for name, base in bases.items()
        ),
        partner_phones=partner_phones,
    )


def _job(amount: int = 57_613, price: int = 49_900) -> CustomerPayment:
    return _payment(P.BOOKING_GROUP, amount, {"cleaning": price})


def _visit_plan() -> CustomerPayment:
    return _payment(P.M2_VISIT_PLAN, 12_900, {"construction": 12_900})


def _crew_fee() -> CustomerPayment:
    return _payment(P.M2_BOOKING_FEE, 60_000, {"construction": 60_000})


def _stage() -> CustomerPayment:
    return _payment(P.M2_STAGE_FUNDING, 2_000_000, {"construction": 2_000_000})


def _split(funding: PaymentFunding) -> tuple[int, int, int, int]:
    """`(coupon paise, coins, coin paise, to pay)`."""
    to_pay = (
        funding.payment.amount_paise
        - funding.coupon_discount_paise
        - funding.coin_discount_paise
        - funding.wallet_paise
    )
    return funding.coupon_discount_paise, funding.coins, funding.coin_discount_paise, to_pay


def _percent(percent: int, maximum: int) -> dict[str, Any]:
    return {"discount_type": "PERCENT", "percent": percent, "max_discount_paise": maximum}


# --- the split -----------------------------------------------------------------------------------


def test_a1_flat_coupon_on_a_fixed_price_job() -> None:
    _coupon()
    funding = quote_payment_funding(customer=_customer(), payment=_job(), coupon_code="FLAT50")
    assert _split(funding) == (5_000, 0, 0, 52_613)


def test_a2_coins_come_after_the_coupon() -> None:
    _coupon()
    funding = quote_payment_funding(
        customer=_customer(coins=1_000),
        payment=_job(),
        coupon_code="FLAT50",
        coin_burn_amount=1_000,
    )
    assert _split(funding) == (5_000, 1_000, 10_000, 42_613)


def test_a2_the_coin_maximum_is_worked_out_after_the_coupon() -> None:
    _coupon()
    customer = _customer(coins=5_000)
    funding = quote_payment_funding(
        customer=customer, payment=_job(), coupon_code="FLAT50", coin_burn_amount=1_052
    )
    assert funding.coins == 1_052
    with pytest.raises(ValueError, match="coin burn exceeds"):
        quote_payment_funding(
            customer=customer, payment=_job(), coupon_code="FLAT50", coin_burn_amount=1_053
        )


@pytest.mark.parametrize(
    ("amount", "price", "discount", "to_pay"),
    [(57_613, 49_900, 9_980, 47_633), (144_493, 129_900, 10_000, 134_493)],
)
def test_a3_percent_with_a_maximum(amount: int, price: int, discount: int, to_pay: int) -> None:
    _coupon(**_percent(20, 10_000))
    funding = quote_payment_funding(
        customer=_customer(), payment=_job(amount, price), coupon_code="FLAT50"
    )
    assert _split(funding) == (discount, 0, 0, to_pay)


def test_percent_rounds_down_to_the_paisa() -> None:
    _coupon(**_percent(15, 100_000))
    funding = quote_payment_funding(
        customer=_customer(), payment=_job(price=49_999), coupon_code="FLAT50"
    )
    assert funding.coupon_discount_paise == 7_499


def _cart() -> CustomerPayment:
    return _payment(P.BOOKING_GROUP, 77_216, {"cleaning": 49_900, "electrical": 14_900})


def test_a4_only_the_covered_category_is_discounted() -> None:
    _coupon(categories=[_category("cleaning")], **_percent(10, 100_000))
    funding = quote_payment_funding(customer=_customer(), payment=_cart(), coupon_code="FLAT50")
    assert _split(funding) == (4_990, 0, 0, 72_226)


def test_a5_the_minimum_is_checked_on_the_covered_category() -> None:
    _coupon(categories=[_category("cleaning")], min_amount_paise=50_000, **_percent(10, 100_000))
    with pytest.raises(CouponError) as refused:
        quote_payment_funding(customer=_customer(), payment=_cart(), coupon_code="FLAT50")
    assert refused.value.error_code == "coupon_min_amount"
    assert refused.value.safe_message == "Add ₹1 more to use this code."


def test_b1_a_full_coupon_leaves_nothing_to_pay() -> None:
    _coupon(BookingType.PROJECT, **_percent(100, 19_900))
    funding = quote_payment_funding(
        customer=_customer(), payment=_visit_plan(), coupon_code="FLAT50"
    )
    assert _split(funding) == (12_900, 0, 0, 0)


def test_b2_coins_alone_on_a_visit_plan() -> None:
    funding = quote_payment_funding(
        customer=_customer(coins=500), payment=_visit_plan(), coin_burn_amount=258
    )
    assert _split(funding) == (0, 258, 2_580, 10_320)


def test_c1_coupon_on_a_crew_fee() -> None:
    _coupon(BookingType.CREW, flat_paise=10_000)
    funding = quote_payment_funding(customer=_customer(), payment=_crew_fee(), coupon_code="FLAT50")
    assert _split(funding) == (10_000, 0, 0, 50_000)


def test_c2_coupon_and_coins_on_a_crew_fee() -> None:
    _coupon(BookingType.CREW, flat_paise=10_000)
    funding = quote_payment_funding(
        customer=_customer(coins=1_000),
        payment=_crew_fee(),
        coupon_code="FLAT50",
        coin_burn_amount=1_000,
    )
    assert _split(funding) == (10_000, 1_000, 10_000, 40_000)


def test_d1_coupon_on_a_stage_payment() -> None:
    _coupon(
        BookingType.PROJECT,
        kinds=[PaymentKind.STAGE_PAYMENT],
        flat_paise=100_000,
        min_amount_paise=1_000_000,
    )
    funding = quote_payment_funding(customer=_customer(), payment=_stage(), coupon_code="FLAT50")
    assert _split(funding) == (100_000, 0, 0, 1_900_000)


def test_d2_a_payment_that_is_not_ticked_is_refused() -> None:
    _coupon(BookingType.PROJECT, kinds=[PaymentKind.STAGE_PAYMENT], flat_paise=100_000)
    with pytest.raises(CouponError) as refused:
        quote_payment_funding(customer=_customer(), payment=_visit_plan(), coupon_code="FLAT50")
    assert refused.value.error_code == "coupon_not_for_payment"


def test_e1_rental_the_deposit_takes_neither_coupon_nor_coins() -> None:
    _coupon(BookingType.RENTAL, **_percent(10, 50_000))
    rental = _payment(P.A7_RENTAL_BOOKING, 310_000, {"tools": 100_000}, deposit=200_000)
    funding = quote_payment_funding(
        customer=_customer(coins=5_000),
        payment=rental,
        coupon_code="FLAT50",
        coin_burn_amount=2_000,
    )
    assert _split(funding) == (10_000, 2_000, 20_000, 280_000)


def test_coins_are_refused_on_a_payment_that_does_not_take_them() -> None:
    top_up = _payment(P.WALLET_TOP_UP, 50_000, {})
    with pytest.raises(ValueError, match="V Coins cannot be used"):
        quote_payment_funding(customer=_customer(coins=500), payment=top_up, coin_burn_amount=10)


def test_the_wallet_is_for_fixed_price_only() -> None:
    with pytest.raises(ValueError, match="wallet cannot be used"):
        quote_payment_funding(customer=_customer(), payment=_crew_fee(), wallet_amount_paise=100)


# --- the checks ----------------------------------------------------------------------------------


def _refusal(customer: User, payment: CustomerPayment, code: str = "FLAT50") -> str:
    with pytest.raises(CouponError) as refused:
        quote_payment_funding(customer=customer, payment=payment, coupon_code=code)
    return str(refused.value.error_code)


def test_an_unknown_code_is_not_found() -> None:
    assert _refusal(_customer(), _job(), "NOSUCH") == "coupon_not_found"


def test_a_code_is_not_case_sensitive() -> None:
    _coupon()
    funding = quote_payment_funding(customer=_customer(), payment=_job(), coupon_code="flat50")
    assert funding.coupon_discount_paise == 5_000


@pytest.mark.parametrize(
    ("fields", "code"),
    [
        ({"status": "DRAFT"}, "coupon_not_found"),
        ({"status": "PAUSED"}, "coupon_paused"),
        ({"status": "ENDED"}, "coupon_expired"),
        (
            {"starts_at": timezone.now() - timedelta(days=9), "ends_at": timezone.now()},
            "coupon_expired",
        ),
        ({"starts_at": timezone.now() + timedelta(days=2)}, "coupon_not_started"),
    ],
)
def test_status_and_dates(fields: dict[str, Any], code: str) -> None:
    _coupon(**fields)
    assert _refusal(_customer(), _job()) == code


def test_a_booking_type_that_is_not_ticked_is_refused() -> None:
    _coupon(BookingType.CREW)
    assert _refusal(_customer(), _job()) == "coupon_not_for_service"


def test_g2_the_budget_counts_held_and_used() -> None:
    coupon = _coupon(budget_paise=100_000, uses_per_customer=5)
    customer = _customer()
    for status, spent in ((CouponUse.Status.HELD, 50_000), (CouponUse.Status.USED, 48_000)):
        CouponUse.objects.create(
            coupon=coupon,
            customer=customer,
            payment_attempt=_crew_attempt(),
            booking_type=BookingType.CREW,
            payment_kind=PaymentKind.BOOKING_FEE,
            base_paise=60_000,
            discount_paise=spent,
            status=status,
            rule_snapshot={},
        )
    assert _refusal(customer, _job()) == "coupon_ended"


def test_g4_a_completed_rental_is_not_a_first_booking() -> None:
    _coupon(first_booking_only=True)
    customer = _customer()
    CustomerCompletion.objects.create(
        customer=customer,
        source_type=CustomerCompletion.SourceType.RENTAL_COMPLETED,
        source_id=uuid4(),
        completed_at=timezone.now(),
    )
    assert _refusal(customer, _job()) == "coupon_first_booking_only"


def test_a_second_first_booking_code_is_refused_while_one_is_held() -> None:
    _coupon(first_booking_only=True)
    _coupon(code="WELCOME", first_booking_only=True)
    customer = _customer()
    _hold(customer, _crew_attempt(), _job())
    assert _refusal(customer, _job(), "WELCOME") == "coupon_first_booking_only"


def test_g5_booking_yourself_refuses_the_coupon_but_not_the_coins() -> None:
    _coupon()
    customer = _customer(coins=500, phone=PARTNER_PHONE)
    own_job = _payment(
        P.BOOKING_GROUP, 57_613, {"cleaning": 49_900}, partner_phones=frozenset({PARTNER_PHONE})
    )
    assert _refusal(customer, own_job) == "coupon_self_booking"
    funding = quote_payment_funding(customer=customer, payment=own_job, coin_burn_amount=500)
    assert funding.coins == 500


def test_g6_all_categories_covers_a_category_added_later() -> None:
    _coupon()
    later = _payment(P.BOOKING_GROUP, 57_613, {"added-later": 49_900})
    funding = quote_payment_funding(customer=_customer(), payment=later, coupon_code="FLAT50")
    assert funding.coupon_discount_paise == 5_000


def test_g7_chosen_categories_do_not_cover_a_new_one() -> None:
    _coupon(categories=[_category("cleaning")])
    later = _payment(P.BOOKING_GROUP, 57_613, {"added-later": 49_900})
    assert _refusal(_customer(), later) == "coupon_not_for_service"


# --- hold, use, release --------------------------------------------------------------------------


def _crew_attempt() -> PaymentAttempt:
    return PaymentAttempt.objects.create(
        purpose=P.M2_BOOKING_FEE, provider="fake", amount_paise=60_000
    )


def _hold(customer: User, attempt: PaymentAttempt, payment: CustomerPayment) -> None:
    funding = quote_payment_funding(customer=customer, payment=payment, coupon_code="FLAT50")
    with transaction.atomic():
        reserve_payment_funding(attempt=attempt, customer=customer, funding=funding)


def test_a_quote_holds_nothing() -> None:
    _coupon()
    quote_payment_funding(customer=_customer(), payment=_job(), coupon_code="FLAT50")
    assert not CouponUse.objects.exists()


def test_a_hold_stores_the_amounts_and_the_rules_it_was_given() -> None:
    _coupon()
    attempt = _crew_attempt()
    _hold(_customer(), attempt, _job())
    use = CouponUse.objects.get(payment_attempt=attempt)
    assert use.status == CouponUse.Status.HELD
    assert (use.base_paise, use.discount_paise) == (49_900, 5_000)
    assert use.rule_snapshot["code"] == "FLAT50"
    assert use.rule_snapshot["flat_paise"] == 5_000


@pytest.mark.parametrize(
    ("steps", "expected"),
    [
        ((capture_payment_funding, capture_payment_funding), CouponUse.Status.USED),
        ((release_payment_funding, release_payment_funding), CouponUse.Status.RELEASED),
        ((capture_payment_funding, release_payment_funding), CouponUse.Status.USED),
        ((release_payment_funding, capture_payment_funding), CouponUse.Status.USED),
    ],
)
def test_capture_and_release_are_safe_to_repeat(
    steps: tuple[Callable[..., None], ...], expected: str
) -> None:
    _coupon()
    attempt = _crew_attempt()
    _hold(_customer(), attempt, _job())
    for step in steps:
        step(attempt=attempt)
    assert CouponUse.objects.get(payment_attempt=attempt).status == expected


def test_g3_a_failed_payment_gives_the_use_back() -> None:
    _coupon()
    customer = _customer()
    attempt = _crew_attempt()
    _hold(customer, attempt, _job())
    assert _refusal(customer, _job()) == "coupon_used_up"
    release_payment_funding(attempt=attempt)
    _hold(customer, _crew_attempt(), _job())


def test_a_coupon_paused_between_quote_and_hold_is_not_held() -> None:
    coupon = _coupon()
    customer = _customer()
    funding = quote_payment_funding(customer=customer, payment=_job(), coupon_code="FLAT50")
    Coupon.objects.filter(id=coupon.id).update(status=Coupon.Status.PAUSED)
    with pytest.raises(CouponError), transaction.atomic():
        reserve_payment_funding(attempt=_crew_attempt(), customer=customer, funding=funding)
    assert not CouponUse.objects.exists()


def test_a_discount_that_changed_between_quote_and_hold_is_not_held() -> None:
    coupon = _coupon()
    customer = _customer()
    funding = quote_payment_funding(customer=customer, payment=_job(), coupon_code="FLAT50")
    Coupon.objects.filter(id=coupon.id).update(flat_paise=4_000)
    with pytest.raises(ValueError, match="coupon changed"), transaction.atomic():
        reserve_payment_funding(attempt=_crew_attempt(), customer=customer, funding=funding)
    assert not CouponUse.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_g1_two_customers_cannot_both_take_the_last_use() -> None:
    coupon = _coupon(total_uses=100)
    earlier = _customer(phone="+919876500410")
    for _ in range(99):
        CouponUse.objects.create(
            coupon=coupon,
            customer=earlier,
            payment_attempt=_crew_attempt(),
            booking_type=BookingType.CREW,
            payment_kind=PaymentKind.BOOKING_FEE,
            base_paise=60_000,
            discount_paise=5_000,
            status=CouponUse.Status.USED,
            rule_snapshot={},
        )
    customers = [_customer(phone="+919876500411"), _customer(phone="+919876500412")]
    payment = _job()
    both_quoted = Barrier(2)

    def pay(customer: User) -> str:
        close_old_connections()
        try:
            funding = quote_payment_funding(
                customer=customer, payment=payment, coupon_code="FLAT50"
            )
            both_quoted.wait(timeout=10)
            with transaction.atomic():
                reserve_payment_funding(attempt=_crew_attempt(), customer=customer, funding=funding)
        except CouponError as exc:
            return str(exc.error_code)
        else:
            return "held"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(pay, customers))
    assert results == ["coupon_ended", "held"]

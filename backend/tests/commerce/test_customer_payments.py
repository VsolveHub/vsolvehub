"""Which payments may take a coupon or V Coins (brief §2.10)."""

from uuid import UUID, uuid4

import pytest

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.customer_payments import (
    CustomerPayment,
    DiscountPart,
    coins_allowed,
    coupon_allowed,
    customer_payment_rule,
)
from apps.loyalty.models import PAYMENT_KINDS_BY_BOOKING_TYPE, BookingType, PaymentKind

P = PaymentAttempt.Purpose

COUPON_AND_COINS = {
    P.BOOKING_GROUP: (BookingType.FIXED_PRICE, PaymentKind.BOOKING),
    P.SCOPE_AMENDMENT_REVISION: (BookingType.FIXED_PRICE, PaymentKind.EXTRA_WORK),
    P.M2_BOOKING_FEE: (BookingType.CREW, PaymentKind.BOOKING_FEE),
    P.M2_VISIT_PLAN: (BookingType.PROJECT, PaymentKind.VISIT_PLAN),
    P.M2_STAGE_FUNDING: (BookingType.PROJECT, PaymentKind.STAGE_PAYMENT),
    P.M2_MATERIAL_ADVANCE: (BookingType.PROJECT, PaymentKind.MATERIAL_ADVANCE),
    P.M2_SCOPE_AMENDMENT: (BookingType.PROJECT, PaymentKind.EXTRA_WORK),
    P.A7_RENTAL_BOOKING: (BookingType.RENTAL, PaymentKind.RENT),
    P.SHARED_TRIP: (BookingType.SHARED_TRIP, PaymentKind.PLATFORM_FEE),
}

# Never a coupon and never coins: top-ups would turn coins into cash, deposits come back as
# cash, and the rest are paid by partners or employers, to captains, or not online yet.
NEVER = (
    P.WALLET_TOP_UP,
    # Owner plans and contact plans are bought outside the customer pay box.
    P.A9_STAY_CONTACT_PLAN,
    P.A9_STAY_FEATURED_SLOT,
    P.A7_RENTAL_DEPOSIT,
    P.RIDE_CAPTAIN_PASS,
    P.RIDE_DAILY_FEE,
    P.A10_VENDOR_SUBSCRIPTION,
    P.A10_PREMIUM_LISTING,
    P.A9_STAY_RESERVATION,
    P.A9_STAY_SUBSCRIPTION,
    P.M2_SITE_VISIT_FEE,
    P.A7_RENTAL_CHARGE,
    P.A7_RENTAL_EXTENSION,
)


@pytest.mark.parametrize(("purpose", "expected"), COUPON_AND_COINS.items())
def test_listed_payment_takes_a_coupon_and_coins(
    purpose: str, expected: tuple[BookingType, PaymentKind]
) -> None:
    rule = customer_payment_rule(purpose)
    assert rule is not None
    assert (rule.booking_type, rule.kind) == expected
    assert coupon_allowed(purpose)
    assert coins_allowed(purpose)


def test_the_list_and_the_coupon_tables_agree_on_which_payments_a_type_has() -> None:
    listed = set(COUPON_AND_COINS.values())
    stored = {
        (booking_type, kind)
        for booking_type, kinds in PAYMENT_KINDS_BY_BOOKING_TYPE.items()
        for kind in kinds
    }
    assert listed == stored


def test_quote_unlock_takes_coins_but_no_coupon() -> None:
    assert coins_allowed(P.M2_QUOTE_UNLOCK)
    assert not coupon_allowed(P.M2_QUOTE_UNLOCK)


@pytest.mark.parametrize("purpose", NEVER)
def test_other_payments_take_neither(purpose: str) -> None:
    assert customer_payment_rule(purpose) is None
    assert not coupon_allowed(purpose)
    assert not coins_allowed(purpose)


def test_every_purpose_is_decided() -> None:
    """A purpose added later must be put in the list or in `NEVER`, not forgotten."""
    decided = set(COUPON_AND_COINS) | set(NEVER) | {P.M2_QUOTE_UNLOCK}
    assert decided == set(PaymentAttempt.Purpose.values)


CLEANING = uuid4()
ELECTRICAL = uuid4()


def _payment(amount_paise: int, *parts: DiscountPart, deposit_paise: int = 0) -> CustomerPayment:
    return CustomerPayment(
        purpose=P.BOOKING_GROUP,
        amount_paise=amount_paise,
        deposit_paise=deposit_paise,
        discount_parts=parts,
        partner_phones=frozenset(),
    )


def test_a4_a5_only_the_covered_category_counts() -> None:
    """The cart is 772.16, but a Cleaning-only coupon and its minimum see only 499."""
    cart = _payment(
        77_216,
        DiscountPart(frozenset({CLEANING}), 49_900),
        DiscountPart(frozenset({ELECTRICAL}), 14_900),
    )
    assert cart.discount_base_paise({CLEANING}) == 49_900


def test_all_categories_covers_every_service() -> None:
    cart = _payment(
        77_216,
        DiscountPart(frozenset({CLEANING}), 49_900),
        DiscountPart(frozenset({ELECTRICAL}), 14_900),
    )
    assert cart.discount_base_paise(None) == 64_800


@pytest.mark.parametrize(
    ("covered", "expected"),
    [({CLEANING}, 2_000), ({ELECTRICAL}, 1_000), ({CLEANING, ELECTRICAL}, 3_900)],
)
def test_a_visit_top_up_counts_only_when_the_whole_visit_is_covered(
    covered: set[UUID], expected: int
) -> None:
    visit = _payment(
        3_900,
        DiscountPart(frozenset({CLEANING}), 2_000),
        DiscountPart(frozenset({ELECTRICAL}), 1_000),
        DiscountPart(frozenset({CLEANING, ELECTRICAL}), 900),
    )
    assert visit.discount_base_paise(covered) == expected


def test_e1_coins_leave_out_the_deposit_and_the_coupon_sees_only_the_rent() -> None:
    rental = _payment(310_000, DiscountPart(frozenset({CLEANING}), 100_000), deposit_paise=200_000)
    assert rental.coin_base_paise == 110_000
    assert rental.discount_base_paise(None) == 100_000

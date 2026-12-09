"""Regression: who an earn rule is for is judged on bookings *before* the one that earns.

Before the fix the booking's own `CustomerCompletion` row was counted, so "new customer" rules
never fired on a finished booking, "existing customer" rules fired on the first one, and
"reactivated" rules never fired.
"""

import uuid
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.foundation.models import OutboxEvent
from apps.identity.models import User
from apps.loyalty.models import CoinGrant, CoinGrantRule, CustomerCompletion
from apps.loyalty.services.completion import record_completion_for_customer

pytestmark = pytest.mark.django_db(transaction=True)


def _user(suffix: str) -> User:
    return User.objects.create_user(phone_number=f"+9197655{suffix.zfill(5)}")


def _rule(eligibility: str, coins: int, **extra: object) -> CoinGrantRule:
    return CoinGrantRule.objects.create(
        name=f"{eligibility} {coins}",
        earn_mode=CoinGrantRule.EarnMode.FLAT,
        coins_amount=coins,
        completions_required=0,
        grant_trigger=CoinGrantRule.GrantTrigger.BOOKING_COMPLETED,
        customer_eligibility=eligibility,
        **extra,
    )


def _complete(customer: User) -> uuid.UUID:
    booking_id = uuid.uuid4()
    record_completion_for_customer(
        OutboxEvent(
            id=uuid.uuid4(),
            aggregate_type="booking",
            aggregate_id=booking_id,
            event_type="customer.fulfilment.completed",
            payload={
                "event_version": 1,
                "customer_id": str(customer.id),
                "booking_id": str(booking_id),
                "completed_at": timezone.now().isoformat(),
            },
        )
    )
    return booking_id


def _coins_for(customer: User, booking_id: uuid.UUID) -> int:
    return sum(
        CoinGrant.objects.filter(customer=customer, source_id=booking_id).values_list(
            "coins_amount", flat=True
        )
    )


def test_new_customer_rule_pays_on_the_first_booking_only() -> None:
    _rule(CoinGrantRule.CustomerEligibility.NEW_CUSTOMER, 100)
    customer = _user("1")

    first = _complete(customer)
    second = _complete(customer)

    assert _coins_for(customer, first) == 100
    assert _coins_for(customer, second) == 0


def test_existing_customer_rule_starts_from_the_second_booking() -> None:
    _rule(CoinGrantRule.CustomerEligibility.EXISTING_CUSTOMER, 30)
    customer = _user("2")

    first = _complete(customer)
    second = _complete(customer)

    assert _coins_for(customer, first) == 0
    assert _coins_for(customer, second) == 30


def test_reactivated_rule_pays_after_a_long_gap_only() -> None:
    _rule(CoinGrantRule.CustomerEligibility.REACTIVATED_CUSTOMER, 70, reactivation_inactive_days=90)
    customer = _user("3")
    CustomerCompletion.objects.create(
        customer=customer,
        source_type="BOOKING",
        source_id=uuid.uuid4(),
        completed_at=timezone.now() - timedelta(days=120),
    )

    back_after_120_days = _complete(customer)
    again_next_day = _complete(customer)

    assert _coins_for(customer, back_after_120_days) == 70
    assert _coins_for(customer, again_next_day) == 0


def test_all_customers_rule_pays_every_booking_the_same() -> None:
    _rule(CoinGrantRule.CustomerEligibility.ALL_CUSTOMERS, 50)
    customer = _user("4")

    assert [_coins_for(customer, _complete(customer)) for _ in range(3)] == [50, 50, 50]


def test_a_rule_past_its_end_date_stops_earning() -> None:
    """Regression: an ended rule used to keep granting coins that were born expired."""
    _rule(
        CoinGrantRule.CustomerEligibility.ALL_CUSTOMERS,
        40,
        expires_at=timezone.now() - timedelta(minutes=1),
    )
    _rule(
        CoinGrantRule.CustomerEligibility.ALL_CUSTOMERS,
        20,
        expires_at=timezone.now() + timedelta(days=30),
    )
    customer = _user("5")

    booking_id = _complete(customer)

    assert _coins_for(customer, booking_id) == 20

"""`coins_reward` on the Customer's visit: what it earned, from that Customer's grants only."""

import uuid
from datetime import datetime, timedelta
from http import HTTPStatus

import pytest
from django.utils import timezone

from apps.identity.models import User
from apps.loyalty.models import CoinBurnPolicy, CoinGrant
from apps.loyalty.selectors import coins_reward_for_booking
from apps.loyalty.services.holds import cancel_pending_rewards_for_source
from tests.fulfilment.conftest import create_booked_group

pytestmark = pytest.mark.django_db(transaction=True)


def _user(suffix: str) -> User:
    return User.objects.create_user(phone_number=f"+9197655{suffix.zfill(5)}")


def _grant(
    customer: User,
    booking_id: uuid.UUID,
    *,
    coins: int = 50,
    status: str = CoinGrant.Status.PENDING,
    available_at: datetime | None = None,
) -> CoinGrant:
    unlocked = status == CoinGrant.Status.UNLOCKED
    return CoinGrant.objects.create(
        customer=customer,
        coins_amount=coins,
        locked_coins=0 if unlocked else coins,
        spendable_coins=coins if unlocked else 0,
        status=status,
        source_type=CoinGrant.SourceType.BOOKING,
        source_id=booking_id,
        available_at=available_at,
    )


def test_no_grant_is_null() -> None:
    customer = _user("1")

    assert coins_reward_for_booking(customer_id=customer.id, booking_id=uuid.uuid4()) is None


def test_waiting_coins_carry_the_day_they_can_be_used() -> None:
    customer = _user("2")
    booking_id = uuid.uuid4()
    usable = timezone.now() + timedelta(days=7)
    _grant(customer, booking_id, coins=50, available_at=usable)
    _grant(customer, booking_id, coins=20, available_at=usable + timedelta(days=1))

    reward = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)

    assert reward is not None
    assert (reward.coins, reward.status, reward.usable_from) == (70, "WAITING", usable)


def test_coins_are_ready_while_some_can_still_be_spent() -> None:
    customer = _user("3")
    booking_id = uuid.uuid4()
    _grant(customer, booking_id, coins=50, status=CoinGrant.Status.UNLOCKED)
    _grant(customer, booking_id, coins=10, status=CoinGrant.Status.EXHAUSTED)

    reward = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)

    assert reward is not None
    assert (reward.coins, reward.status, reward.usable_from) == (60, "READY", None)


def test_spent_or_expired_coins_are_earned_not_ready() -> None:
    customer = _user("10")
    booking_id = uuid.uuid4()
    _grant(customer, booking_id, coins=50, status=CoinGrant.Status.EXHAUSTED)
    _grant(customer, booking_id, coins=10, status=CoinGrant.Status.EXPIRED)

    reward = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)

    assert reward is not None
    assert (reward.coins, reward.status, reward.usable_from) == (60, "EARNED", None)


def test_coins_operations_reversed_are_not_called_a_refund() -> None:
    customer = _user("11")
    booking_id = uuid.uuid4()
    _grant(customer, booking_id, coins=100, status=CoinGrant.Status.REVERSED)

    assert coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id) is None


def test_a_refund_in_the_waiting_period_cancels_them() -> None:
    customer = _user("4")
    booking_id = uuid.uuid4()
    _grant(customer, booking_id, coins=50, available_at=timezone.now() + timedelta(days=7))

    cancel_pending_rewards_for_source(source_type="BOOKING", source_id=booking_id)
    reward = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)

    assert reward is not None
    assert (reward.coins, reward.status, reward.usable_from) == (50, "CANCELLED", None)


def test_cancelled_or_reversed_grants_do_not_count_while_others_live() -> None:
    customer = _user("5")
    booking_id = uuid.uuid4()
    _grant(customer, booking_id, coins=50, status=CoinGrant.Status.UNLOCKED)
    _grant(customer, booking_id, coins=30, status=CoinGrant.Status.REVERSED)
    _grant(customer, booking_id, coins=20, status=CoinGrant.Status.CANCELLED)

    reward = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)

    assert reward is not None
    assert (reward.coins, reward.status) == (50, "READY")


def test_coins_that_can_be_spent_are_ready_even_while_others_are_locked() -> None:
    customer = _user("12")
    booking_id = uuid.uuid4()
    _grant(customer, booking_id, coins=50, status=CoinGrant.Status.UNLOCKED)
    _grant(customer, booking_id, coins=20, status=CoinGrant.Status.PROMISED)

    reward = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)

    assert reward is not None
    assert (reward.coins, reward.status, reward.usable_from) == (70, "READY", None)


def test_the_server_says_what_the_coins_are_worth() -> None:
    customer = _user("13")
    booking_id = uuid.uuid4()
    _grant(customer, booking_id, coins=50, status=CoinGrant.Status.UNLOCKED)

    # No coin value set yet: the worth is unknown, never guessed.
    before = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)
    assert before is not None
    assert before.worth_paise is None

    CoinBurnPolicy.objects.create(max_burn_percent=20, coin_value_paise=10, is_active=True)
    reward = coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id)

    assert reward is not None
    assert reward.worth_paise == 500


def test_another_customers_grant_never_shows() -> None:
    customer = _user("6")
    someone_else = _user("7")
    booking_id = uuid.uuid4()
    _grant(someone_else, booking_id, coins=50)

    assert coins_reward_for_booking(customer_id=customer.id, booking_id=booking_id) is None


def test_the_visit_read_carries_the_customers_own_coins_only() -> None:
    booked = create_booked_group(key_prefix="coins-reward")
    booking = booked.booking
    url = f"/api/v1/bookings/{booking.id}/"

    assert booked.client.get(url).json()["coins_reward"] is None

    # A grant on the same booking id for someone else stays invisible.
    _grant(_user("8"), booking.id, coins=99)
    assert booked.client.get(url).json()["coins_reward"] is None

    usable = timezone.now() + timedelta(days=7)
    _grant(booked.customer, booking.id, coins=50, available_at=usable)
    response = booked.client.get(url)

    assert response.status_code == HTTPStatus.OK
    reward = response.json()["coins_reward"]
    assert reward["coins"] == 50
    assert reward["status"] == "WAITING"
    assert reward["usable_from"] is not None
    assert "worth_paise" in reward

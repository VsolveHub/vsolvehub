"""Operations > V Coins and Referrals: totals, who has coins, and finding one referral."""

from datetime import timedelta
from http import HTTPStatus
from typing import Any

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.identity.models import Role, User, UserRole
from apps.identity.services import provision_login_user
from apps.loyalty.models import CoinGrant, CoinTransaction, ReferralAttribution, ReferralReward
from apps.loyalty.services.coins import adjust_coins
from apps.loyalty.services.referral import get_active_referral_program
from tests.helpers import force_role_client

pytestmark = pytest.mark.django_db

COINS_URL = "/api/v1/operations/coins/"
REFERRALS_URL = "/api/v1/operations/referrals/summary/"
Status = ReferralAttribution.Status


def _customer(phone: str, name: str) -> User:
    user, _created = provision_login_user(canonical_phone=phone)
    user.full_name = name
    user.save(update_fields=("full_name",))
    return user


def _grant(customer: User, **fields: Any) -> CoinGrant:
    values = {"coins_amount": 0, "locked_coins": 0, "spendable_coins": 0, **fields}
    return CoinGrant.objects.create(customer=customer, **values)


@pytest.fixture
def ops() -> APIClient:
    user = User.objects.create_user(phone_number="+919900000001", full_name="Ops Person")
    role, _created = Role.objects.get_or_create(code="operations", defaults={"name": "Operations"})
    UserRole.objects.create(user=user, role=role)
    return force_role_client(user=user, role_code="operations")


@pytest.fixture
def asha() -> User:
    """100 usable (40 used) expiring next week, 30 waiting, and 50 taken back."""
    user = _customer("+919812345601", "Asha Reddy")
    used = _grant(
        user,
        coins_amount=140,
        spendable_coins=100,
        burned_coins=40,
        status=CoinGrant.Status.UNLOCKED,
        expires_at=timezone.now() + timedelta(days=7),
    )
    CoinTransaction.objects.create(
        customer=user, grant=used, amount=-40, kind=CoinTransaction.Kind.BURN
    )
    _grant(user, coins_amount=30, locked_coins=30, status=CoinGrant.Status.PENDING)
    _grant(user, coins_amount=50, status=CoinGrant.Status.REVERSED)
    return user


def _referral(number: int, status: str) -> ReferralAttribution:
    return ReferralAttribution.objects.create(
        referrer=_customer(f"+91981000{number:04d}", f"Inviter {number}"),
        referee=_customer(f"+91982000{number:04d}", f"Friend {number}"),
        program_version=get_active_referral_program(),
        status=status,
    )


@pytest.mark.usefixtures("asha")
def test_coin_totals_count_each_coin_once(ops: APIClient) -> None:
    response = ops.get(f"{COINS_URL}summary/")
    assert response.status_code == HTTPStatus.OK
    assert response.json() == {
        "usable_coins": 100,
        "usable_customers": 1,
        "usable_value_paise": 1000,
        "waiting_coins": 30,
        "waiting_customers": 1,
        "expiring_coins": 100,
        "expiring_customers": 1,
        # 140 + 30. The 50 that were taken back were not given in the end.
        "given_this_month_coins": 170,
        "given_this_month_customers": 1,
        "used_this_month_coins": 40,
        "used_this_month_customers": 1,
    }


def test_coin_list_shows_each_customer_once_with_their_totals(ops: APIClient, asha: User) -> None:
    ravi = _customer("+919812345602", "Ravi Kumar")
    adjust_coins(customer=ravi, amount=500, reason="Goodwill")
    _customer("+919812345603", "Never Had Coins")

    rows = ops.get(COINS_URL).json()["results"]

    assert [row["full_name"] for row in rows] == ["Ravi Kumar", "Asha Reddy"]
    assert rows[1] == {
        "customer_id": str(asha.id),
        "full_name": "Asha Reddy",
        "phone_number": "+919812345601",
        "usable_coins": 100,
        "waiting_coins": 30,
        "used_coins": 40,
        "expired_coins": 0,
        "expiring_coins": 100,
    }


@pytest.mark.usefixtures("asha")
def test_coin_list_filters_and_search(ops: APIClient) -> None:
    ravi = _customer("+919812345602", "Ravi Kumar")
    adjust_coins(customer=ravi, amount=500, reason="Goodwill")

    def names(**params: str) -> list[str]:
        return [row["full_name"] for row in ops.get(COINS_URL, params).json()["results"]]

    assert names(state="usable") == ["Ravi Kumar", "Asha Reddy"]
    assert names(state="waiting") == ["Asha Reddy"]
    assert names(state="expiring") == ["Asha Reddy"]
    assert names(q="98123 45602") == ["Ravi Kumar"]
    assert ops.get(COINS_URL, {"state": "junk"}).status_code == HTTPStatus.BAD_REQUEST


def test_referral_totals_do_not_count_reversed_rewards_as_paid(ops: APIClient) -> None:
    for number, status in enumerate(
        (Status.PENDING, Status.QUALIFIED, Status.REWARDED, Status.INELIGIBLE, Status.REVERSED)
    ):
        referral = _referral(number, status)
        if status in (Status.REWARDED, Status.REVERSED):
            ReferralReward.objects.create(
                attribution=referral,
                program_version=referral.program_version,
                recipient=referral.referrer,
                reward_side=ReferralReward.RewardSide.REFERRER,
                payout_sequence_n=1,
                coins_amount=100,
            )

    assert ops.get(REFERRALS_URL).json() == {
        "joined": 5,
        "waiting": 1,
        "on_the_way": 1,
        "paid": 1,
        "paid_coins": 100,
        "paid_wallet_paise": 0,
        "rejected": 1,
        "reversed": 1,
    }


def test_referrals_are_found_by_either_persons_name_or_number(ops: APIClient) -> None:
    wanted = _referral(1, Status.PENDING)
    _referral(2, Status.PENDING)

    for query in ("inviter 1", "Friend 1", "98200 00001"):
        rows = ops.get("/api/v1/ops/referral/attributions/", {"q": query}).json()["results"]
        assert [row["id"] for row in rows] == [str(wanted.id)], query
    assert rows[0]["referrer_name"] == "Inviter 1"
    assert rows[0]["referee_name"] == "Friend 1"


@pytest.mark.parametrize("url", [COINS_URL, f"{COINS_URL}summary/", REFERRALS_URL])
def test_customers_cannot_read_operations_totals(url: str) -> None:
    customer = _customer("+919812345609", "Nosy")
    client = force_role_client(user=customer, role_code="customer")
    assert client.get(url).status_code == HTTPStatus.FORBIDDEN

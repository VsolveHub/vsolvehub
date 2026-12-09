"""Booking coins: a random amount within the visit's bill band (owner decision, 9 December 2026).

- Each band has the fewest and most coins; a finished visit gets a random whole number in that
  range, picked once.
- The band is matched on that visit's own price, never the order's total.
- Only home-service visits earn booking coins, from one booking rule at a time.
"""

import uuid
from http import HTTPStatus

import pytest
from django.core.cache import cache
from django.utils import timezone

from apps.commerce.models import Order
from apps.identity.models import Role, User, UserRole, UserSession
from apps.loyalty.models import CoinEarnTier, CoinGrant, CoinGrantRule
from apps.loyalty.services.coins import grant_coins, random_coins
from apps.loyalty.services.completion import _visit_bill_paise
from tests.fulfilment.conftest import create_booked_group
from tests.helpers import force_role_client

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

BOOKING = CoinGrantRule.GrantTrigger.BOOKING_COMPLETED


@pytest.fixture(autouse=True)
def clear_rate_limit_cache() -> None:
    cache.clear()


def _user(suffix: str) -> User:
    return User.objects.create_user(phone_number=f"+9197656{suffix.zfill(5)}")


def _bill_rule(
    *bands: tuple[int, int | None, int, int | None], name: str = "By bill"
) -> CoinGrantRule:
    """Bands of (bill from paise, bill to paise or None, fewest coins, most coins or None)."""
    rule = CoinGrantRule.objects.create(
        name=name,
        earn_mode=CoinGrantRule.EarnMode.TIERED_ORDER_VALUE,
        grant_trigger=BOOKING,
    )
    for index, (low, high, fewest, most) in enumerate(bands):
        CoinEarnTier.objects.create(
            grant_rule=rule,
            tier_kind=CoinEarnTier.TierKind.ORDER_VALUE,
            min_order_paise=low,
            max_order_paise=high,
            coins_amount=fewest,
            max_coins_amount=most,
            sort_order=index,
        )
    return rule


def _earn(customer: User, bill_paise: int, source_type: str = "BOOKING") -> int:
    grants = grant_coins(
        customer=customer,
        trigger=BOOKING,
        order_payable_paise=bill_paise,
        source_type=source_type,
        source_id=uuid.uuid4(),
    )
    return sum(grant.coins_amount for grant in grants)


# --- the random amount --------------------------------------------------------------------


def test_random_coins_cover_the_range_and_never_leave_it() -> None:
    draws = [random_coins(5, 20) for _ in range(400)]
    assert min(draws) >= 5
    assert max(draws) <= 20
    assert len(set(draws)) > 1
    assert random_coins(7, 7) == 7


def test_each_visit_gets_a_random_amount_within_its_band() -> None:
    _bill_rule((0, 49_999, 5, 20), (50_000, None, 40, 120))
    customer = _user("1")

    small = [_earn(customer, 30_000) for _ in range(40)]
    large = [_earn(customer, 150_000) for _ in range(40)]

    assert all(5 <= coins <= 20 for coins in small)
    assert all(40 <= coins <= 120 for coins in large)
    assert len(set(small)) > 1
    # Saved once per visit: the grant holds the number that was picked.
    assert CoinGrant.objects.filter(customer=customer).count() == 80


def test_a_band_without_a_range_gives_exactly_its_coins() -> None:
    _bill_rule((0, None, 25, None))
    assert _earn(_user("2"), 10_000) == 25


def test_a_bill_outside_every_band_earns_nothing() -> None:
    _bill_rule((50_000, None, 10, 20))
    assert _earn(_user("3"), 49_999) == 0


# --- which jobs and which rule ------------------------------------------------------------


@pytest.mark.parametrize("source_type", ["RENTAL_COMPLETED", "STAY_CHECKED_OUT", "ENGAGEMENT"])
def test_only_home_service_visits_earn_booking_coins(source_type: str) -> None:
    _bill_rule((0, None, 10, 20))
    assert _earn(_user("4"), 100_000, source_type=source_type) == 0


def test_only_the_newest_booking_rule_pays() -> None:
    _bill_rule((0, None, 100, 100), name="Old")
    newer = _bill_rule((0, None, 7, 7), name="New")
    customer = _user("5")

    assert _earn(customer, 10_000) == 7
    assert CoinGrant.objects.get(customer=customer).rule == newer


def test_an_old_flat_booking_rule_still_pays_until_a_bill_rule_replaces_it() -> None:
    CoinGrantRule.objects.create(
        name="Old flat",
        earn_mode=CoinGrantRule.EarnMode.FLAT,
        coins_amount=50,
        grant_trigger=BOOKING,
    )
    customer = _user("6")
    assert _earn(customer, 10_000) == 50

    _bill_rule((0, None, 3, 3))
    assert _earn(customer, 10_000) == 3


# --- the bill is the visit's own price ------------------------------------------------------


def test_the_bill_is_the_visits_own_price_not_the_orders_total() -> None:
    booked = create_booked_group(key_prefix="bill-size-visit")
    visit_price = booked.unit.total_paise
    # As if the order also held other visits: its total is now bigger than this visit.
    Order.objects.filter(id=booked.order.id).update(total_paise=visit_price + 250_000)

    assert _visit_bill_paise("BOOKING", booked.booking.id) == visit_price
    assert _visit_bill_paise("RENTAL_COMPLETED", booked.booking.id) is None
    assert _visit_bill_paise("BOOKING", uuid.uuid4()) is None


# --- Operations: bill size only, one booking rule at a time ---------------------------------


def _ops_client() -> object:
    role, _ = Role.objects.get_or_create(
        code="operations", defaults={"name": "Operations", "is_system": True}
    )
    user = User.objects.create_user(phone_number="+919876548888")
    UserRole.objects.create(user=user, role=role)
    client = force_role_client(user=user, role_code="operations")
    session = UserSession.objects.get(user=user, active_role=role)
    session.stepped_up_at = timezone.now()
    session.save(update_fields=("stepped_up_at",))
    return client


def _band(low: int, high: int | None, fewest: int, most: int | None) -> dict[str, object]:
    return {
        "min_order_paise": low,
        "max_order_paise": high,
        "coins_amount": fewest,
        "max_coins_amount": most,
    }


def test_ops_booking_rules_are_bill_size_ranges_only() -> None:
    client = _ops_client()
    url = "/api/v1/ops/loyalty/grant-rules/"

    flat = client.post(  # type: ignore[attr-defined]
        url,
        {
            "name": "Flat",
            "grant_trigger": "BOOKING_COMPLETED",
            "earn_mode": "FLAT",
            "coins_amount": 50,
        },
        format="json",
    )
    assert flat.status_code == HTTPStatus.BAD_REQUEST

    no_most = client.post(  # type: ignore[attr-defined]
        url,
        {
            "name": "No most",
            "grant_trigger": "BOOKING_COMPLETED",
            "earn_mode": "TIERED_ORDER_VALUE",
            "tiers": [_band(0, None, 10, None)],
        },
        format="json",
    )
    assert no_most.status_code == HTTPStatus.BAD_REQUEST

    upside_down = client.post(  # type: ignore[attr-defined]
        url,
        {
            "name": "Upside down",
            "grant_trigger": "BOOKING_COMPLETED",
            "earn_mode": "TIERED_ORDER_VALUE",
            "tiers": [_band(0, None, 30, 10)],
        },
        format="json",
    )
    assert upside_down.status_code == HTTPStatus.BAD_REQUEST

    # Sign-up coins have no bill: they stay one fixed amount.
    signup = client.post(  # type: ignore[attr-defined]
        url,
        {"name": "Welcome", "grant_trigger": "SIGNUP", "earn_mode": "FLAT", "coins_amount": 20},
        format="json",
    )
    assert signup.status_code == HTTPStatus.CREATED, signup.json()


def test_ops_saving_a_booking_rule_switches_the_old_one_off() -> None:
    client = _ops_client()
    old_flat = CoinGrantRule.objects.create(
        name="Old flat",
        earn_mode=CoinGrantRule.EarnMode.FLAT,
        coins_amount=50,
        grant_trigger=BOOKING,
    )
    signup = CoinGrantRule.objects.create(
        name="Welcome",
        earn_mode=CoinGrantRule.EarnMode.FLAT,
        coins_amount=20,
        grant_trigger=CoinGrantRule.GrantTrigger.SIGNUP,
    )

    created = client.post(  # type: ignore[attr-defined]
        "/api/v1/ops/loyalty/grant-rules/",
        {
            "name": "By bill",
            "grant_trigger": "BOOKING_COMPLETED",
            "earn_mode": "TIERED_ORDER_VALUE",
            "is_active": True,
            "tiers": [_band(0, 49_999, 5, 20), _band(50_000, None, 15, 50)],
        },
        format="json",
    )
    assert created.status_code == HTTPStatus.CREATED, created.json()
    assert [t["max_coins_amount"] for t in created.json()["tiers"]] == [20, 50]
    old_flat.refresh_from_db()
    signup.refresh_from_db()
    assert old_flat.is_active is False
    assert signup.is_active is True  # sign-up rules are left alone

    # The old flat booking rule cannot come back on; switching rules off is always allowed.
    detail = f"/api/v1/ops/loyalty/grant-rules/{old_flat.id}/"
    back_on = client.patch(detail, {"is_active": True}, format="json")  # type: ignore[attr-defined]
    assert back_on.status_code == HTTPStatus.BAD_REQUEST
    new_id = created.json()["id"]
    off = client.patch(  # type: ignore[attr-defined]
        f"/api/v1/ops/loyalty/grant-rules/{new_id}/", {"is_active": False}, format="json"
    )
    assert off.status_code == HTTPStatus.OK

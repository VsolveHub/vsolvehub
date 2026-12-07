"""The Customer's coin history says what the coins were for, never Operations' rule names."""

import uuid
from http import HTTPStatus

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.identity.models import User
from apps.loyalty.models import CoinGrant, CoinGrantRule, CoinTransaction
from tests.fulfilment.conftest import create_booked_group

pytestmark = pytest.mark.django_db(transaction=True)

URL = "/api/v1/customer/coins/transactions/"
RULE_NAME = "Q4 internal earn rule (do not show)"


def _user(suffix: str) -> User:
    return User.objects.create_user(phone_number=f"+9197656{suffix.zfill(5)}")


def _client(user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user)
    return client


def _rule() -> CoinGrantRule:
    return CoinGrantRule.objects.create(name=RULE_NAME, coins_amount=50)


def _grant(customer: User, source_type: str, source_id: uuid.UUID | None = None) -> CoinGrant:
    return CoinGrant.objects.create(
        customer=customer,
        rule=_rule(),
        coins_amount=50,
        locked_coins=50,
        spendable_coins=0,
        status=CoinGrant.Status.PENDING,
        source_type=source_type,
        source_id=source_id,
    )


def _txn(customer: User, grant: CoinGrant | None, kind: str, amount: int = 50) -> CoinTransaction:
    return CoinTransaction.objects.create(
        customer=customer,
        grant=grant,
        amount=amount,
        kind=kind,
        notes=f"Granted via rule: {RULE_NAME}",
    )


def _descriptions(client: APIClient) -> dict[str, str]:
    response = client.get(URL)
    assert response.status_code == HTTPStatus.OK
    return {row["id"]: row["description"] for row in response.json()["results"]}


def test_a_booking_reward_names_the_service_and_day() -> None:
    booked = create_booked_group(key_prefix="coin-history")
    booking = booked.booking
    txn = _txn(
        booked.customer,
        _grant(booked.customer, CoinGrant.SourceType.BOOKING, booking.id),
        CoinTransaction.Kind.EARN_PROMISE,
    )
    unit = booking.fulfilment_unit
    assert unit is not None
    service = unit.lines.filter(kind="SERVICE").order_by("position").first()
    assert service is not None
    day = timezone.localtime(booking.scheduled_start)

    described = _descriptions(booked.client)

    assert described[str(txn.id)] == f"{service.label}, {day.day} {day:%b}"


def test_other_sources_and_movements_have_plain_words() -> None:
    customer = _user("1")
    sources = CoinGrant.SourceType
    cases = [
        (_grant(customer, sources.REFERRAL), "UNLOCK", 50, "Referral reward"),
        (_grant(customer, sources.SIGNUP), "UNLOCK", 50, "Welcome coins"),
        (_grant(customer, sources.MANUAL_OPS), "UNLOCK", 50, "From V Solve Hub"),
        (None, "BURN", -20, "Used on a booking"),
        (_grant(customer, sources.SIGNUP), "EXPIRE", -5, "Expired"),
        (
            _grant(customer, sources.BOOKING, uuid.uuid4()),
            "CANCEL",
            -50,
            "Cancelled (booking refunded)",
        ),
        (_grant(customer, sources.MANUAL_OPS), "ADJUSTMENT", 30, "From V Solve Hub"),
        (_grant(customer, sources.MANUAL_OPS), "ADJUSTMENT", -30, "Removed by V Solve Hub"),
    ]
    expected = {
        _txn(customer, grant, kind, amount).id: words for grant, kind, amount, words in cases
    }

    described = _descriptions(_client(customer))

    assert {uuid.UUID(key): value for key, value in described.items()} == expected


def test_rule_names_never_reach_the_description() -> None:
    customer = _user("2")
    for source in CoinGrant.SourceType.values:
        _txn(customer, _grant(customer, source, uuid.uuid4()), CoinTransaction.Kind.EARN_PROMISE)

    response = _client(customer).get(URL)

    rows = response.json()["results"]
    assert rows
    assert all(RULE_NAME not in row["description"] for row in rows)
    # `notes` stays as it was, for apps that still read it.
    assert all(RULE_NAME in row["notes"] for row in rows)


def test_one_page_costs_the_same_queries_however_many_bookings_it_names() -> None:
    customer = _user("3")
    client = _client(customer)
    _txn(customer, _grant(customer, CoinGrant.SourceType.BOOKING, uuid.uuid4()), "EARN_PROMISE")
    with CaptureQueriesContext(connection) as one:
        client.get(URL)

    for _ in range(5):
        _txn(customer, _grant(customer, CoinGrant.SourceType.BOOKING, uuid.uuid4()), "EARN_PROMISE")
    with CaptureQueriesContext(connection) as six:
        client.get(URL)

    assert len(six.captured_queries) == len(one.captured_queries)

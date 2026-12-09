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


def _txn(
    customer: User,
    grant: CoinGrant | None,
    kind: str,
    amount: int = 50,
    status: str = CoinTransaction.Status.CAPTURED,
) -> CoinTransaction:
    return CoinTransaction.objects.create(
        customer=customer,
        grant=grant,
        amount=amount,
        kind=kind,
        status=status,
        notes=f"Granted via rule: {RULE_NAME}",
    )


def _descriptions(client: APIClient) -> dict[str, str]:
    response = client.get(URL)
    assert response.status_code == HTTPStatus.OK
    return {row["id"]: row["description"] for row in response.json()["results"]}


def test_a_booking_reward_names_the_service_and_day() -> None:
    booked = create_booked_group(key_prefix="coin-history")
    booking = booked.booking
    grant = _grant(booked.customer, CoinGrant.SourceType.BOOKING, booking.id)
    txn = _txn(booked.customer, grant, CoinTransaction.Kind.EARN_PROMISE)
    unlock = _txn(booked.customer, grant, CoinTransaction.Kind.UNLOCK)
    unit = booking.fulfilment_unit
    assert unit is not None
    service = unit.lines.filter(kind="SERVICE").order_by("position").first()
    assert service is not None
    day = timezone.localtime(booking.scheduled_start)

    described = _descriptions(booked.client)

    assert described[str(txn.id)] == f"{service.label}, {day.day} {day:%b}"
    # The same reward unlocking later never reads as a second reward.
    assert described[str(unlock.id)] == f"Ready to use · {service.label}, {day.day} {day:%b}"


def test_other_sources_and_movements_have_plain_words() -> None:
    customer = _user("1")
    sources = CoinGrant.SourceType
    cases = [
        (_grant(customer, sources.REFERRAL), "EARN_PROMISE", 50, "Referral reward", "CAPTURED"),
        (_grant(customer, sources.SIGNUP), "EARN_PROMISE", 50, "Welcome coins", "CAPTURED"),
        (
            _grant(customer, sources.SIGNUP),
            "UNLOCK",
            50,
            "Ready to use · Welcome coins",
            "CAPTURED",
        ),
        (_grant(customer, sources.MANUAL_OPS), "EARN_PROMISE", 50, "From V Solve Hub", "CAPTURED"),
        (None, "BURN", -20, "Used on a booking", "CAPTURED"),
        # A checkout hold says "used" only once it was captured (then it is a BURN row).
        (None, "RESERVE", -20, "Held for a booking", "RESERVED"),
        (None, "RESERVE", -20, "Held, then returned to your balance", "RELEASED"),
        (_grant(customer, sources.SIGNUP), "EXPIRE", -5, "Expired", "CAPTURED"),
        (
            _grant(customer, sources.BOOKING, uuid.uuid4()),
            "CANCEL",
            -50,
            "Cancelled (booking refunded)",
            "CAPTURED",
        ),
        (_grant(customer, sources.MANUAL_OPS), "ADJUSTMENT", 30, "From V Solve Hub", "CAPTURED"),
        (
            _grant(customer, sources.MANUAL_OPS),
            "ADJUSTMENT",
            -30,
            "Removed by V Solve Hub",
            "CAPTURED",
        ),
    ]
    expected = {
        _txn(customer, grant, kind, amount, status).id: words
        for grant, kind, amount, words, status in cases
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
    # Real bookings with service lines, so the batch read is actually used.
    bookings = [create_booked_group(key_prefix=f"coin-history-q{n}").booking for n in range(6)]

    first = _txn(
        customer, _grant(customer, CoinGrant.SourceType.BOOKING, bookings[0].id), "EARN_PROMISE"
    )
    with CaptureQueriesContext(connection) as one:
        described_one = _descriptions(client)

    for booking in bookings[1:]:
        _txn(customer, _grant(customer, CoinGrant.SourceType.BOOKING, booking.id), "EARN_PROMISE")
    with CaptureQueriesContext(connection) as six:
        described_six = _descriptions(client)

    assert described_one[str(first.id)] != "Booking reward", "The booking's own words were found."
    assert len(described_six) == 6
    assert len(six.captured_queries) == len(one.captured_queries)

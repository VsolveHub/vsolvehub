"""Messages, the booking assistant and the booking list say what the customer really paid."""

from uuid import uuid4

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.assistant.progress import describe
from apps.carts.models import BookingGroup, CheckoutSession, FulfilmentUnit, Quote
from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services.payment_summary import payment_summary
from apps.fulfilment.cancellation.cancel import cancel_booking
from apps.fulfilment.visit_notices import rupees
from apps.notifications.models import NotificationIntent
from apps.notifications.templates_registry import render_notification
from tests.commerce.reference_booking import (
    BILL,
    COIN_PAISE,
    COUPON_CODE,
    CUSTOMER_PAID,
    Ready,
    event,
    give_coins,
    offer_coupon,
    ready_to_pay,
    start,
)
from tests.commerce.refund_support import hold_refunds

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture
def ready(monkeypatch: pytest.MonkeyPatch) -> Ready:
    hold_refunds(monkeypatch)
    return ready_to_pay(monkeypatch)


def _notice(code: str) -> tuple[NotificationIntent, str]:
    intent = NotificationIntent.objects.get(template_code=code, channel="IN_APP")
    return intent, render_notification(template_code=code, context=intent.context).body


def _cancel(ready: Ready) -> None:
    unit = FulfilmentUnit.objects.get(booking_group=ready.group)
    cancel_booking(
        booking_id=unit.booking.id,
        customer_id=ready.customer.id,
        expected_version=unit.booking.version,
        reason="Plans changed",
        idempotency_key="cancel-reference",
    )


def test_a_coupon_booking_is_confirmed_and_refunded_at_what_was_paid(ready: Ready) -> None:
    offer_coupon(ready.customer)
    attempt = start(ready, coupon=COUPON_CODE)
    ready.group.refresh_from_db()

    asked = describe(ready.group)
    assert asked.actions[0]["label"] == "Pay ₹258.93"
    assert "₹258.93" in asked.text

    event(attempt)
    ready.group.refresh_from_db()
    assert describe(ready.group).text.startswith("Payment received: ₹258.93.")
    assert _notice("customer_booking_confirmed")[0].context["paid_amount"] == "258.93"

    _cancel(ready)
    intent, body = _notice("customer_booking_cancelled")
    refund = Refund.objects.get(payment_attempt=attempt)
    assert intent.context["refund_amount"] == rupees(refund.cash_paise)
    assert refund.cash_paise <= CUSTOMER_PAID
    assert "358.93" not in body
    assert "V Coin" not in body


def test_coins_going_back_are_called_coins_not_money(ready: Ready) -> None:
    offer_coupon(ready.customer)
    coins = 500
    give_coins(ready.customer, coins)
    event(start(ready, coupon=COUPON_CODE, coins=coins))
    _cancel(ready)

    refund = Refund.objects.get()
    assert refund.coin_share_paise > 0
    intent, body = _notice("customer_booking_cancelled")
    assert intent.context["refund_amount"] == rupees(refund.cash_paise)
    assert body.endswith("Any V Coins due back will also return to your balance.")
    assert payment_summary(refund.payment_attempt_id).coin_value_paise == coins * COIN_PAISE


def _copies(ready: Ready, count: int) -> None:
    """More unpaid bookings for the same customer, each with a payment in progress."""
    source = PaymentAttempt.objects.get(booking_group=ready.group)
    for _ in range(count):
        quote = Quote.objects.get(id=ready.group.quote_id)
        quote.pk = uuid4()
        quote.fulfilment_plan = None
        quote._state.adding = True
        quote.save()
        group = BookingGroup.objects.get(id=ready.group.id)
        group.pk, group.quote, group.tracking_code = uuid4(), quote, uuid4().hex[:12]
        group._state.adding = True
        group.save()
        checkout = CheckoutSession.objects.get(id=ready.checkout.id)
        checkout.pk, checkout.quote, checkout.booking_group = uuid4(), quote, group
        checkout._state.adding = True
        checkout.save()
        attempt = PaymentAttempt.objects.get(id=source.id)
        attempt.pk, attempt.checkout, attempt.booking_group = uuid4(), checkout, group
        attempt.idempotency_key = uuid4().hex
        attempt.provider_order_id = f"copy_{attempt.pk.hex}"
        attempt._state.adding = True
        attempt.save()


def test_a_full_page_of_bookings_costs_no_more_queries_than_one(ready: Ready) -> None:
    offer_coupon(ready.customer)
    start(ready, coupon=COUPON_CODE)
    url = "/api/v1/booking-groups/"
    with CaptureQueriesContext(connection) as one:
        first = ready.client.get(url)
    assert first.status_code == 200
    pending = first.json()["results"][0]["pending_payment"]
    assert (pending["bill_paise"], pending["to_pay_paise"]) == (BILL, CUSTOMER_PAID)

    _copies(ready, 9)
    with CaptureQueriesContext(connection) as many:
        page = ready.client.get(url).json()["results"]
    assert len(page) == 10
    assert len(many) <= len(one), f"{len(one)} queries for one booking, {len(many)} for ten"

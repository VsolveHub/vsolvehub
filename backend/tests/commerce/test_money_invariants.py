"""Every way to pay the ₹358.93 bill, and every way to give it back, adds up to the paisa."""

import random

import pytest
from django.db import transaction

from apps.commerce.models import (
    FinancialException,
    Order,
    PaymentAttempt,
    Refund,
    TaxDocument,
)
from apps.commerce.services import submit_refund
from apps.commerce.services.payment_summary import payment_summary
from apps.commerce.services.refund_requests import (
    RefundRequest,
    request_refund,
    retry_failed_refund,
)
from apps.fulfilment.refunds import (
    create_partial_refunds,
    preview_refund,
    refundable_unit_allocations,
)
from apps.wallet.services import get_or_create_wallet
from tests.commerce.reference_booking import (
    BILL,
    COIN_PAISE,
    COUPON,
    COUPON_CODE,
    CUSTOMER_PAID,
    PLATFORM_FEE,
    PLATFORM_GST,
    SERVICE,
    SERVICE_GST,
    Ready,
    event,
    give_coins,
    give_wallet,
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


def _back(attempt: PaymentAttempt, amount: int, key: str, *, submit: bool = True) -> Refund:
    order = Order.objects.filter(payment_attempt=attempt).first()
    refund = request_refund(
        attempt_id=attempt.id,
        request=RefundRequest(
            amount_paise=amount, reason_code="test", idempotency_key=key, order=order
        ),
    )
    if submit:
        submit_refund(refund_id=refund.id)
        refund.refresh_from_db()
        assert refund.status == Refund.Status.SUCCEEDED
    return refund


@pytest.mark.parametrize(
    ("coupon", "coin_paise", "wallet"),
    [
        (0, 0, 0),
        (COUPON, 0, 0),
        (0, 5_000, 0),
        (0, 0, 7_777),
        (COUPON, 5_000, 0),
        (COUPON, 0, 7_777),
        (0, 5_000, 7_777),
        (COUPON, 5_000, 7_777),
        # Nothing left for the provider, in every way that can happen. A coupon pays for the
        # service only, never for the platform fee or the tax.
        (SERVICE, 5_990, 3),
        (0, 0, BILL),
        (COUPON, 0, CUSTOMER_PAID),
        (COUPON, 5_000, CUSTOMER_PAID - 5_000),
        # A single paisa left to pay online.
        (0, 0, BILL - 1),
        (COUPON, 5_000, CUSTOMER_PAID - 5_001),
    ],
)
def test_the_bill_is_always_the_sum_of_what_paid_it(
    ready: Ready, coupon: int, coin_paise: int, wallet: int
) -> None:
    if coupon:
        offer_coupon(ready.customer, flat=coupon)
    if coin_paise:
        give_coins(ready.customer, coin_paise // COIN_PAISE)
    if wallet:
        give_wallet(ready.customer, wallet)

    attempt = start(
        ready,
        coupon=COUPON_CODE if coupon else None,
        coins=coin_paise // COIN_PAISE,
        wallet=wallet,
    )
    online = BILL - coupon - coin_paise - wallet
    assert attempt.gateway_amount_paise == online
    if online:
        waiting = payment_summary(attempt.id)
        assert (waiting.status, waiting.customer_paid_paise, waiting.due_paise) == (
            "PENDING",
            0,
            online,
        )
        event(attempt)

    paid = payment_summary(attempt.id)
    assert paid.status == "PAID"
    assert paid.bill_paise == BILL
    assert (
        paid.coupon_discount_paise,
        paid.coin_value_paise,
        paid.wallet_paise,
        paid.online_paise,
    ) == (coupon, coin_paise, wallet, online)
    assert paid.customer_paid_paise == BILL - coupon
    assert paid.coupon_code == (COUPON_CODE if coupon else "")
    order = Order.objects.get(payment_attempt=attempt)
    assert order.total_paise == BILL
    invoice = TaxDocument.objects.get(order=order, kind=TaxDocument.Kind.INVOICE)
    assert invoice.total_paise == BILL
    assert invoice.tax_snapshot["tax_paise"] == SERVICE_GST + PLATFORM_GST

    # The whole bill goes back in uneven pieces, and every rupee returns the way it came.
    for index, piece in enumerate((1, 9_999, 12_345, BILL - 22_345)):
        _back(attempt, piece, f"piece-{index}")
    done = payment_summary(attempt.id)
    assert done.status == "REFUNDED"
    assert done.gross_refunded_paise == BILL
    assert (
        done.coupon_refund_share_paise,
        done.coins_returned * COIN_PAISE,
        done.wallet_refunded_paise,
        done.online_refunded_paise,
    ) == (coupon, coin_paise, wallet, online)
    assert done.cash_refunded_paise == wallet + online
    assert done.refund_pending_paise == 0
    # What was paid is history: a refund never rewrites it.
    assert (done.bill_paise, done.customer_paid_paise) == (BILL, BILL - coupon)
    order.refresh_from_db()
    assert order.status == Order.Status.REFUNDED
    assert get_or_create_wallet(ready.customer).available_balance_paise == wallet
    notes = TaxDocument.objects.filter(order=order, kind=TaxDocument.Kind.CREDIT_NOTE)
    assert sum(note.total_paise for note in notes) == BILL
    assert (
        sum(note.tax_snapshot["tax_paise"] for note in notes) == invoice.tax_snapshot["tax_paise"]
    )
    for note in notes:
        assert all(line.tax_paise <= line.total_paise for line in note.lines.all())
    with pytest.raises(ValueError, match="remaining refundable balance"):
        _back(attempt, 1, "one-too-many")


def test_the_reference_bill_has_the_lines_the_customer_was_shown(ready: Ready) -> None:
    offer_coupon(ready.customer)
    attempt = start(ready, coupon=COUPON_CODE)
    event(attempt)

    amounts = list(attempt.allocations.order_by("position").values_list("amount_paise", flat=True))
    labels = list(
        attempt.allocations.order_by("position").values_list("line_snapshot__label", flat=True)
    )
    assert amounts == [SERVICE, PLATFORM_FEE, SERVICE_GST, PLATFORM_GST]
    assert labels[2:] == ["GST on the service", "GST on platform services"]
    body = ready.client.get(f"/api/v1/booking-groups/{ready.group.id}/").json()
    shown = body["payment_summary"]
    assert (shown["bill_paise"], shown["coupon_discount_paise"], shown["customer_paid_paise"]) == (
        BILL,
        COUPON,
        CUSTOMER_PAID,
    )


@pytest.mark.parametrize("seed", range(8))
def test_random_refunds_never_return_more_than_any_source_paid(ready: Ready, seed: int) -> None:
    rng = random.Random(seed)  # noqa: S311 - a repeatable test, not a secret
    coupon = rng.choice((0, 1, 3_333, COUPON))
    coins = rng.choice((0, 7, 499))
    wallet = rng.choice((0, 1, 4_321))
    if coupon:
        offer_coupon(ready.customer, flat=coupon)
    if coins:
        give_coins(ready.customer, coins)
    if wallet:
        give_wallet(ready.customer, wallet)
    attempt = start(ready, coupon=COUPON_CODE if coupon else None, coins=coins, wallet=wallet)
    event(attempt)
    unit = ready.group.units.get()

    left = BILL
    index = 0
    while left:
        piece = min(left, rng.randint(1, BILL // 3))
        preview = preview_refund(refundable_unit_allocations(unit=unit, for_update=False), piece)
        # Half of the refunds are still waiting when the next one is asked for.
        refund = _back(attempt, piece, f"random-{index}", submit=bool(index % 2))
        # What the customer was told is what the refund does.
        assert preview.online_paise == refund.gateway_refund_paise
        assert preview.wallet_paise == refund.wallet_credit_paise
        assert preview.coupon_share_paise == refund.coupon_share_paise
        summary = payment_summary(attempt.id)
        assert summary.coupon_refund_share_paise <= coupon
        assert summary.wallet_refunded_paise <= wallet
        assert summary.online_refunded_paise <= summary.online_paise
        assert summary.cash_refunded_paise + summary.refund_pending_paise <= wallet + (
            summary.online_paise
        )
        left -= piece
        index += 1
    for refund in Refund.objects.filter(status=Refund.Status.REQUESTED):
        submit_refund(refund_id=refund.id)
    summary = payment_summary(attempt.id)
    assert (summary.status, summary.cash_refunded_paise) == (
        "REFUNDED",
        BILL - coupon - coins * COIN_PAISE,
    )
    assert summary.coins_returned == coins


def test_the_same_event_pays_once_and_two_equal_events_pay_twice(ready: Ready) -> None:
    attempt = start(ready)
    event(attempt)
    first = _back(attempt, 1_000, "event-a", submit=False)
    assert _back(attempt, 1_000, "event-a", submit=False).id == first.id
    assert _back(attempt, 1_000, "event-b", submit=False).id != first.id
    assert Refund.objects.filter(payment_attempt=attempt).count() == 2


def test_a_refused_refund_is_owed_until_it_is_sent_again_once(ready: Ready) -> None:
    offer_coupon(ready.customer)
    attempt = start(ready, coupon=COUPON_CODE)
    event(attempt)
    refused = _back(attempt, BILL, "whole", submit=False)
    Refund.objects.filter(id=refused.id).update(status=Refund.Status.FAILED)

    owed = payment_summary(attempt.id)
    assert (owed.cash_refunded_paise, owed.refund_pending_paise) == (0, CUSTOMER_PAID)

    again = retry_failed_refund(refund_id=refused.id, requested_by_id=None)
    assert retry_failed_refund(refund_id=refused.id, requested_by_id=None).id == again.id
    submit_refund(refund_id=again.id)
    paid_back = payment_summary(attempt.id)
    assert (paid_back.status, paid_back.cash_refunded_paise) == ("REFUNDED", CUSTOMER_PAID)
    with pytest.raises(ValueError, match="refused"):
        retry_failed_refund(refund_id=again.id, requested_by_id=None)


# --- Captures that arrive twice, late or in the wrong order -------------------------------------


def test_a_second_payment_on_one_order_goes_back_once_and_the_booking_stays(ready: Ready) -> None:
    offer_coupon(ready.customer)
    attempt = start(ready, coupon=COUPON_CODE)
    order = event(attempt, payment_id="fake_first")
    assert order is not None
    event(attempt, payment_id="fake_first")  # The same news again.
    assert not Refund.objects.exists()

    event(attempt, payment_id="fake_second")
    event(attempt, payment_id="fake_second")

    attempt.refresh_from_db()
    assert attempt.provider_payment_id == "fake_first"
    second = PaymentAttempt.objects.get(provider_payment_id="fake_second")
    assert second.duplicate_of_id == attempt.id
    refund = Refund.objects.get()
    assert (refund.payment_attempt_id, refund.amount_paise) == (second.id, CUSTOMER_PAID)
    assert FinancialException.objects.filter(code="duplicate_capture").count() == 1
    order.refresh_from_db()
    assert order.status == Order.Status.CONFIRMED
    assert order.payment_attempt_id == attempt.id
    summary = payment_summary(attempt.id)
    # Listed, so the customer sees it come and go, and in none of the totals.
    assert (summary.bill_paise, summary.customer_paid_paise) == (BILL, CUSTOMER_PAID)
    assert [payment.is_duplicate for payment in summary.payments] == [False, True]
    submit_refund(refund_id=refund.id)
    order.refresh_from_db()
    assert order.status == Order.Status.CONFIRMED
    assert payment_summary(attempt.id).status == "PAID"


def test_a_late_capture_of_an_older_try_does_not_replace_the_payment_that_booked(
    ready: Ready,
) -> None:
    old = start(ready, key="old")
    event(old, "failed", payment_id="fake_old")
    new = start(ready, key="new")
    order = event(new, payment_id="fake_new")
    assert order is not None

    event(old, payment_id="fake_old_late")

    order.refresh_from_db()
    assert order.payment_attempt_id == new.id
    old.refresh_from_db()
    assert old.duplicate_of_id == new.id
    assert Refund.objects.get().payment_attempt_id == old.id


@pytest.mark.parametrize("late", ["failed", "authorized", "captured"])
def test_old_news_never_undoes_a_capture_or_a_refund(ready: Ready, late: str) -> None:
    attempt = start(ready)
    event(attempt, payment_id="fake_paid")
    _back(attempt, 1_000, "part")
    event(attempt, late, payment_id="fake_paid")
    attempt.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.PARTIALLY_REFUNDED
    _back(attempt, BILL - 1_000, "rest")
    event(attempt, late, payment_id="fake_paid")
    attempt.refresh_from_db()
    assert (attempt.status, attempt.provider_payment_id) == (
        PaymentAttempt.Status.REFUNDED,
        "fake_paid",
    )
    assert Refund.objects.count() == 2


def test_only_the_payment_that_holds_money_can_be_refunded(ready: Ready) -> None:
    failed = start(ready, key="declined")
    event(failed, "failed", payment_id="fake_declined")
    paid = start(ready, key="paid")
    order = event(paid)
    assert order is not None
    unit = ready.group.units.get()

    parts = refundable_unit_allocations(unit=unit, for_update=False)
    assert sum(available for _line, available in parts) == BILL
    assert {line.payment_attempt_id for line, _available in parts} == {paid.id}
    with transaction.atomic():
        refunds = create_partial_refunds(
            booking=order.bookings.get(),
            unit=unit,
            refund_amount_paise=BILL * 2,
            reason_code="ops_partial_refund",
            requested_by_id=ready.customer.id,
            idempotency_key="over-ask",
        )
    assert [(row.payment_attempt_id, row.amount_paise) for row in refunds] == [(paid.id, BILL)]

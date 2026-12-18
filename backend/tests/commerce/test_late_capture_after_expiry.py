"""A payment that lands after its attempt expired, when part of it was paid from wallet or coins.

Expiry gives the wallet share and the coins back. A capture that arrives afterwards must not
leave the Customer with them twice: either the booking takes them again, or the refund of the
late capture does not credit back a wallet share that was already given back.
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.carts.models import BookingGroup
from apps.commerce.models import Order, PaymentAttempt, Refund
from apps.commerce.providers import ProviderPayment
from apps.commerce.services import (
    apply_provider_payment,
    create_provider_order,
    initiate_payment_attempt,
    submit_refund,
)
from apps.commerce.tasks import expire_abandoned_payment_attempts
from apps.loyalty.models import CoinBurnPolicy, CoinGrant
from apps.wallet.models import WalletTransaction
from apps.wallet.services import credit_wallet, get_or_create_wallet
from tests.commerce.test_payment_capture import _payment_ready_group

pytestmark = pytest.mark.django_db(transaction=True)

WALLET_PART = 1000
COINS = 20


def _expired_attempt_with_funding(
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[object, PaymentAttempt, CoinGrant, BookingGroup]:
    _client, customer, checkout, group = _payment_ready_group()
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    CoinBurnPolicy.objects.filter(is_active=True).update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=30, coin_value_paise=10, is_active=True)
    grant = CoinGrant.objects.create(
        customer=customer,
        coins_amount=COINS,
        locked_coins=0,
        spendable_coins=COINS,
        status=CoinGrant.Status.UNLOCKED,
    )
    credit_wallet(
        wallet=get_or_create_wallet(customer),
        amount_paise=WALLET_PART,
        kind=WalletTransaction.Kind.TOP_UP,
        idempotency_key="late-capture-topup",
    )
    attempt = initiate_payment_attempt(
        checkout_id=checkout.id,
        customer_id=customer.id,
        expected_checkout_version=checkout.version,
        idempotency_key="late-capture",
        wallet_amount_paise=WALLET_PART,
        coin_burn_amount=COINS,
    )
    attempt = create_provider_order(attempt_id=attempt.id)
    past = timezone.now() - timedelta(minutes=1)
    PaymentAttempt.objects.filter(id=attempt.id).update(
        created_at=past - timedelta(minutes=10), expires_at=past
    )
    assert expire_abandoned_payment_attempts() == 1
    attempt.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.EXPIRED
    # Expiry gave everything back.
    assert get_or_create_wallet(customer).available_balance_paise == WALLET_PART
    grant.refresh_from_db()
    assert grant.spendable_coins == COINS
    return customer, attempt, grant, group


def _late_capture(attempt: PaymentAttempt) -> None:
    apply_provider_payment(
        payment=ProviderPayment(
            provider_payment_id="fake_late_capture",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.gateway_amount_paise,
            currency="INR",
            status="captured",
        )
    )


@pytest.mark.xfail(
    strict=True,
    reason=(
        "Known gap in main's payment flow: a card payment that lands after its booking expired "
        "does not re-take or settle the wallet and V Coins share. Kept visible until it is fixed."
    ),
)
def test_late_capture_on_a_terminal_group_does_not_credit_the_wallet_twice(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    customer, attempt, grant, group = _expired_attempt_with_funding(monkeypatch)
    BookingGroup.objects.filter(id=group.id).update(status=BookingGroup.Status.EXPIRED)

    _late_capture(attempt)

    assert not Order.objects.filter(booking_group=group).exists()
    refund = Refund.objects.get(payment_attempt=attempt)
    # Only the card money is owed back: the wallet share was already released at expiry.
    assert refund.gateway_refund_paise == attempt.gateway_amount_paise
    assert refund.wallet_credit_paise == 0
    submit_refund(refund_id=refund.id)
    refund.refresh_from_db()
    assert refund.status == Refund.Status.SUCCEEDED
    assert get_or_create_wallet(customer).available_balance_paise == WALLET_PART
    grant.refresh_from_db()
    assert grant.spendable_coins == COINS


@pytest.mark.xfail(
    strict=True,
    reason=(
        "Known gap in main's payment flow: a card payment that lands after its booking expired "
        "does not re-take or settle the wallet and V Coins share. Kept visible until it is fixed."
    ),
)
def test_late_capture_on_a_still_payable_group_takes_the_wallet_and_coins_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    customer, attempt, grant, group = _expired_attempt_with_funding(monkeypatch)
    group.refresh_from_db()
    assert group.status == BookingGroup.Status.PAYMENT_PENDING

    _late_capture(attempt)

    attempt.refresh_from_db()
    order = Order.objects.get(booking_group=group)
    # Booked: the order is paid in full, so the wallet and coins are spent.
    assert order.total_paise == attempt.amount_paise
    assert get_or_create_wallet(customer).available_balance_paise == 0
    grant.refresh_from_db()
    assert grant.spendable_coins == 0
    assert grant.burned_coins == COINS


@pytest.mark.xfail(
    strict=True,
    reason=(
        "Known gap in main's payment flow: a card payment that lands after its booking expired "
        "does not re-take or settle the wallet and V Coins share. Kept visible until it is fixed."
    ),
)
def test_late_capture_after_the_wallet_was_spent_is_refunded_not_booked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from apps.commerce.models import FinancialException  # noqa: PLC0415
    from apps.wallet.services import adjust_wallet  # noqa: PLC0415

    customer, attempt, _grant, group = _expired_attempt_with_funding(monkeypatch)
    # The Customer spends the released wallet money elsewhere before the late capture lands.
    adjust_wallet(
        user=customer,
        amount_paise=-WALLET_PART,
        reason="spent elsewhere",
        idempotency_key="spent-elsewhere",
        actor=customer,
    )

    _late_capture(attempt)
    _late_capture(attempt)  # A repeated event changes nothing.

    assert not Order.objects.filter(booking_group=group).exists()
    refund = Refund.objects.get(payment_attempt=attempt)
    assert refund.gateway_refund_paise == attempt.gateway_amount_paise
    assert refund.wallet_credit_paise == 0
    assert (
        FinancialException.objects.filter(
            payment_attempt=attempt, code="capture_after_funding_released"
        ).count()
        == 1
    )
    submit_refund(refund_id=refund.id)
    assert get_or_create_wallet(customer).available_balance_paise == 0

"""Checkout wallet and coin funding through payment-attempt creation."""

# Amount assertions are the scenario, not unexplained literals.

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from http import HTTPStatus

import pytest
from django.db import close_old_connections
from django.utils import timezone
from rest_framework.test import APIClient

from apps.carts.models import CheckoutSession
from apps.commerce.documents.sources import order_invoice_spec
from apps.commerce.models import PaymentAllocation, PaymentAttempt, TaxDocument
from apps.commerce.providers import FakePaymentProvider, ProviderPayment
from apps.commerce.services import (
    apply_provider_payment,
    create_provider_order,
    initiate_payment_attempt,
    request_unit_refund,
    submit_refund,
)
from apps.commerce.services.loyalty_funding import split_refund_amounts
from apps.identity.models import User
from apps.loyalty.exceptions import CouponError
from apps.loyalty.models import CoinBurnPolicy, CoinGrant, CoinTransaction, Coupon, CouponTarget
from apps.loyalty.services.coins import expire_due_coin_grants
from apps.wallet.models import WalletTransaction
from apps.wallet.services import credit_wallet, get_or_create_wallet
from tests.commerce.test_payment_capture import _payment_ready_group

pytestmark = pytest.mark.django_db(transaction=True)


def _attach_booking_coupon(
    *, customer: User, checkout: CheckoutSession, code: str = "GROUPSAVE"
) -> None:
    coupon = Coupon.objects.create(
        code=code,
        title="Booking offer",
        customer_line="Save on your booking",
        status=Coupon.Status.ACTIVE,
        discount_type=Coupon.DiscountType.FLAT,
        flat_paise=1_000,
        starts_at=timezone.now() - timedelta(days=1),
        ends_at=timezone.now() + timedelta(days=1),
        created_by=customer,
    )
    CouponTarget.objects.create(
        coupon=coupon, booking_type="FIXED_PRICE", payment_kinds=["BOOKING"]
    )
    checkout.coupon_code = code
    checkout.coupon_discount_paise = 1_000
    checkout.save(update_fields=("coupon_code", "coupon_discount_paise"))


def test_split_refund_restores_wallet_and_separates_the_coins() -> None:
    attempt = PaymentAttempt(
        amount_paise=50000,
        wallet_reserved_paise=20000,
        coin_discount_paise=10000,
        coins_burned=100,
    )
    split = split_refund_amounts(attempt=attempt, refund_paise=50000)
    assert split.wallet_paise == 20000
    assert split.gateway_paise == 20000
    assert split.coin_paise == 10000


def test_checkout_reserves_wallet_and_coins_and_charges_the_remainder(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _client, customer, checkout, _group = _payment_ready_group()
    # After the fixture: its slot hold is created by an outbox event.
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    total = checkout.quote.total_paise
    wallet_part = min(2000, total // 5)
    CoinBurnPolicy.objects.filter(is_active=True).update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=30, coin_value_paise=10, is_active=True)
    CoinGrant.objects.create(
        customer=customer,
        coins_amount=50,
        locked_coins=0,
        spendable_coins=50,
        status=CoinGrant.Status.UNLOCKED,
    )
    credit_wallet(
        wallet=get_or_create_wallet(customer),
        amount_paise=wallet_part,
        kind=WalletTransaction.Kind.TOP_UP,
        idempotency_key="checkout-funding-topup",
    )

    attempt = initiate_payment_attempt(
        checkout_id=checkout.id,
        customer_id=customer.id,
        expected_checkout_version=checkout.version,
        idempotency_key="checkout-funding",
        wallet_amount_paise=wallet_part,
        coin_burn_amount=50,
    )

    allocation_total = sum(
        PaymentAllocation.objects.filter(payment_attempt=attempt).values_list(
            "amount_paise", flat=True
        )
    )
    assert allocation_total == attempt.amount_paise == total
    assert attempt.wallet_reserved_paise == wallet_part
    assert attempt.coins_burned == 50
    assert attempt.coin_discount_paise == 500
    assert attempt.gateway_amount_paise == total - wallet_part - 500
    assert get_or_create_wallet(customer).available_balance_paise == 0


def test_refund_restores_the_wallet_share_and_the_coins(monkeypatch: pytest.MonkeyPatch) -> None:
    _client, customer, checkout, group = _payment_ready_group()
    # After the fixture: its slot hold is created by an outbox event.
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    CoinBurnPolicy.objects.filter(is_active=True).update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=30, coin_value_paise=10, is_active=True)
    grant = CoinGrant.objects.create(
        customer=customer,
        coins_amount=10,
        locked_coins=0,
        spendable_coins=10,
        status=CoinGrant.Status.UNLOCKED,
    )
    credit_wallet(
        wallet=get_or_create_wallet(customer),
        amount_paise=1500,
        kind=WalletTransaction.Kind.TOP_UP,
        idempotency_key="refund-topup",
    )
    attempt = initiate_payment_attempt(
        checkout_id=checkout.id,
        customer_id=customer.id,
        expected_checkout_version=checkout.version,
        idempotency_key="refund-loyalty",
        wallet_amount_paise=1500,
        coin_burn_amount=10,
    )
    created = create_provider_order(attempt_id=attempt.id)
    FakePaymentProvider.record_payment(
        provider_payment_id="fake_loyalty_capture",
        provider_order_id=created.provider_order_id,
        amount_paise=created.gateway_amount_paise,
        currency="INR",
        status="captured",
    )
    apply_provider_payment(
        payment=ProviderPayment(
            provider_payment_id="fake_loyalty_capture",
            provider_order_id=created.provider_order_id,
            amount_paise=created.gateway_amount_paise,
            currency="INR",
            status="captured",
        )
    )
    grant.refresh_from_db()
    assert grant.spendable_coins == 0
    assert grant.burned_coins == 10

    unit_ids = list(group.units.values_list("id", flat=True))
    refund = request_unit_refund(
        order_id=group.order.id,
        unit_ids=unit_ids,
        reason_code="customer_cancelled",
        idempotency_key="refund-loyalty-1",
        requested_by_id=customer.id,
    )
    submit_refund(refund_id=refund.id)
    refund.refresh_from_db()
    assert refund.status == "SUCCEEDED"
    assert refund.wallet_credit_paise == 1500
    assert refund.coin_share_paise == 100
    assert refund.coins_returned == 10
    grant.refresh_from_db()
    assert grant.burned_coins == 0
    assert grant.spendable_coins == 10
    assert (
        WalletTransaction.objects.filter(
            wallet__customer=customer,
            kind=WalletTransaction.Kind.REFUND_CREDIT,
            amount_paise=1500,
        ).count()
        == 1
    )


def test_parallel_attempts_cannot_reserve_the_same_wallet(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _client, customer, checkout, _group = _payment_ready_group()
    # After the fixture: its slot hold is created by an outbox event.
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    credit_wallet(
        wallet=get_or_create_wallet(customer),
        amount_paise=3000,
        kind=WalletTransaction.Kind.TOP_UP,
        idempotency_key="parallel-topup",
    )

    def start(key: str) -> str:
        close_old_connections()
        try:
            initiate_payment_attempt(
                checkout_id=checkout.id,
                customer_id=customer.id,
                expected_checkout_version=checkout.version,
                idempotency_key=key,
                wallet_amount_paise=3000,
                coin_burn_amount=0,
            )
            return "ok"
        except ValueError:
            return "refused"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(start, ("parallel-a", "parallel-b")))
    assert results.count("ok") == 1
    assert results.count("refused") == 1
    assert get_or_create_wallet(customer).available_balance_paise == 0


def test_expire_due_coins_writes_expire_rows() -> None:
    user = User.objects.create_user(phone_number="+919700000111")
    CoinGrant.objects.create(
        customer=user,
        coins_amount=15,
        locked_coins=0,
        spendable_coins=15,
        status=CoinGrant.Status.UNLOCKED,
        expires_at=timezone.now() - timedelta(days=1),
    )
    assert expire_due_coin_grants() == 1
    expired = CoinTransaction.objects.filter(
        customer=user, kind=CoinTransaction.Kind.EXPIRE
    ).count()
    assert expired == 1


def test_payment_attempt_api_accepts_loyalty_modifiers(monkeypatch: pytest.MonkeyPatch) -> None:
    client, customer, checkout, _group = _payment_ready_group()
    # After the fixture: its slot hold is created by an outbox event.
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    credit_wallet(
        wallet=get_or_create_wallet(customer),
        amount_paise=500,
        kind=WalletTransaction.Kind.TOP_UP,
        idempotency_key="api-topup",
    )
    response = client.post(
        "/api/v1/payment-attempts/",
        {
            "checkout_id": str(checkout.id),
            "expected_checkout_version": checkout.version,
            "wallet_amount_paise": 500,
            "coin_burn_amount": 0,
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="api-loyalty-pay",
    )
    assert response.status_code == HTTPStatus.ACCEPTED
    body = response.json()
    assert body["wallet_reserved_paise"] == 500
    assert body["coins_burned"] == 0
    assert body["razorpay_amount_paise"] == checkout.quote.total_paise - 500
    assert isinstance(client, APIClient)


def test_parallel_attempts_cannot_reserve_the_same_coins(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _client, customer, checkout, _group = _payment_ready_group()
    # After the fixture: its slot hold is created by an outbox event.
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    from apps.loyalty.services.coins import get_customer_coin_balances  # noqa: PLC0415

    CoinBurnPolicy.objects.filter(is_active=True).update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=30, coin_value_paise=10, is_active=True)
    CoinGrant.objects.create(
        customer=customer,
        coins_amount=50,
        locked_coins=0,
        spendable_coins=50,
        status=CoinGrant.Status.UNLOCKED,
    )

    def start(key: str) -> str:
        close_old_connections()
        try:
            initiate_payment_attempt(
                checkout_id=checkout.id,
                customer_id=customer.id,
                expected_checkout_version=checkout.version,
                idempotency_key=key,
                wallet_amount_paise=0,
                coin_burn_amount=50,
            )
            return "ok"
        except ValueError:
            return "refused"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(start, ("parallel-coin-a", "parallel-coin-b")))
    assert results.count("ok") == 1
    assert results.count("refused") == 1
    balances = get_customer_coin_balances(customer)
    assert balances["spendable_coins"] == 0


def test_receipt_shows_wallet_coins_and_online_amounts(monkeypatch: pytest.MonkeyPatch) -> None:
    """A receipt said "Total paid ₹528" and hid that ₹100 of it came from the wallet."""
    client, customer, checkout, group = _payment_ready_group()
    # After the fixture: its slot hold is created by an outbox event.
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    total = checkout.quote.total_paise
    CoinBurnPolicy.objects.filter(is_active=True).update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=30, coin_value_paise=10, is_active=True)
    CoinGrant.objects.create(
        customer=customer,
        coins_amount=50,
        locked_coins=0,
        spendable_coins=50,
        status=CoinGrant.Status.UNLOCKED,
    )
    credit_wallet(
        wallet=get_or_create_wallet(customer),
        amount_paise=1500,
        kind=WalletTransaction.Kind.TOP_UP,
        idempotency_key="receipt-split-topup",
    )
    attempt = initiate_payment_attempt(
        checkout_id=checkout.id,
        customer_id=customer.id,
        expected_checkout_version=checkout.version,
        idempotency_key="receipt-split",
        wallet_amount_paise=1500,
        coin_burn_amount=50,
    )
    created = create_provider_order(attempt_id=attempt.id)
    online = total - 1500 - 500
    payment = ProviderPayment(
        provider_payment_id="fake_receipt_split",
        provider_order_id=created.provider_order_id,
        amount_paise=online,
        currency="INR",
        status="captured",
    )
    apply_provider_payment(payment=payment)
    group.refresh_from_db()

    response = client.get(f"/api/v1/orders/{group.order.id}/")

    assert response.status_code == HTTPStatus.OK
    assert response.json()["total"]["amount_paise"] == total
    paid = response.json()["payment_summary"]
    assert paid["coins_used"] == 50
    assert paid["coin_value_paise"] == 500
    assert paid["coupon_discount_paise"] == 0
    assert paid["wallet_paise"] == 1500
    assert paid["online_paise"] == online
    # V Coins are the customer's own, so they are part of what was paid.
    assert paid["customer_paid_paise"] == paid["bill_paise"] == total

    invoice = TaxDocument.objects.get(order=group.order, kind=TaxDocument.Kind.INVOICE)
    spec = order_invoice_spec(invoice)
    assert spec.total_label == "Total paid"
    assert [line.label for line in spec.payment_lines] == [
        "V Coins (50)",
        "Wallet",
        "Paid online",
    ]
    assert spec.payment_lines[0].amount == "₹5.00"
    assert spec.payment_lines[1].amount == "₹15.00"


def test_saved_group_coupon_rejects_a_full_price_confirmation_while_still_valid() -> None:
    _client, customer, checkout, _group = _payment_ready_group()
    _attach_booking_coupon(customer=customer, checkout=checkout)

    with pytest.raises(CouponError) as refused:
        initiate_payment_attempt(
            checkout_id=checkout.id,
            customer_id=customer.id,
            expected_checkout_version=checkout.version,
            idempotency_key="group-coupon-full-price-bypass",
            expected_to_pay_paise=checkout.quote.total_paise,
        )

    assert refused.value.error_code == "payment_preview_changed"
    assert not PaymentAttempt.objects.filter(checkout=checkout).exists()


def test_expired_saved_group_coupon_can_be_cleared_by_confirming_fresh_full_price() -> None:
    _client, customer, checkout, _group = _payment_ready_group()
    _attach_booking_coupon(customer=customer, checkout=checkout)
    Coupon.objects.filter(code="GROUPSAVE").update(status=Coupon.Status.ENDED)

    def pay(**coupon: str) -> PaymentAttempt:
        return initiate_payment_attempt(
            checkout_id=checkout.id,
            customer_id=customer.id,
            expected_checkout_version=checkout.version,
            idempotency_key="group-coupon-expired-confirmed",
            expected_to_pay_paise=checkout.quote.total_paise,
            **coupon,
        )

    # The offer chosen at checkout has ended: say so with the new amounts, never charge more.
    with pytest.raises(CouponError):
        pay()
    # A blank code is the customer's own "without the coupon, then".
    attempt = pay(coupon_code="")

    assert attempt.coupon_discount_paise == 0
    assert attempt.gateway_amount_paise == checkout.quote.total_paise

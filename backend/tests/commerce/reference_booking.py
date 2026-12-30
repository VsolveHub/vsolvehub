"""The ₹358.93 booking every money screen is checked against.

Service ₹299.00 + platform fee ₹29.00 + GST on the service ₹14.95 + GST on platform services
₹15.98 = bill ₹358.93. A ₹100 coupon leaves ₹258.93 for the customer to pay.
"""

from dataclasses import dataclass
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.carts.models import BookingGroup, CheckoutSession
from apps.commerce.models import Order, PaymentAttempt
from apps.commerce.providers import ProviderPayment
from apps.commerce.services import (
    apply_provider_payment,
    create_provider_order,
    initiate_payment_attempt,
)
from apps.identity.models import User
from apps.loyalty.models import CoinBurnPolicy, CoinGrant, Coupon, CouponTarget
from apps.pricing.models import TaskRate
from apps.wallet.models import WalletTransaction
from apps.wallet.services import credit_wallet, get_or_create_wallet
from tests.carts.test_gst_on_top import _switch_to_gst_on_top
from tests.commerce import test_payment_capture as capture_helpers

SERVICE = 29_900
PLATFORM_FEE = 2_900
SERVICE_GST = 1_495
PLATFORM_GST = 1_598
BILL = 35_893
COUPON = 10_000
CUSTOMER_PAID = 25_893
COUPON_CODE = "SAVE100"
COIN_PAISE = 10


@dataclass
class Ready:
    """A booking a partner has accepted, waiting for its payment."""

    client: APIClient
    customer: User
    checkout: CheckoutSession
    group: BookingGroup


def ready_to_pay(monkeypatch: pytest.MonkeyPatch) -> Ready:
    original = capture_helpers._customer_context

    def with_reference_price() -> tuple[APIClient, User, str, int]:
        context = original()
        _switch_to_gst_on_top()
        TaskRate.objects.filter(variant__service__slug="switch-socket-repair").update(
            unit_price_paise=SERVICE
        )
        return context

    monkeypatch.setattr(capture_helpers, "_customer_context", with_reference_price)
    ready = Ready(*capture_helpers._payment_ready_group())
    # After the booking exists: its slot hold is made by an outbox event.
    monkeypatch.setattr("apps.foundation.services._queue_outbox_event", lambda _event_id: None)
    assert ready.checkout.quote.total_paise == BILL
    return ready


def offer_coupon(
    customer: User,
    *,
    code: str = COUPON_CODE,
    flat: int = COUPON,
) -> Coupon:
    coupon = Coupon.objects.create(
        code=code,
        title="Reference offer",
        customer_line="Save on your booking",
        status=Coupon.Status.ACTIVE,
        discount_type=Coupon.DiscountType.FLAT,
        flat_paise=flat,
        starts_at=timezone.now() - timedelta(days=1),
        ends_at=timezone.now() + timedelta(days=1),
        created_by=customer,
    )
    CouponTarget.objects.create(
        coupon=coupon, booking_type="FIXED_PRICE", payment_kinds=["BOOKING"]
    )
    return coupon


def give_coins(customer: User, coins: int) -> CoinGrant:
    CoinBurnPolicy.objects.filter(is_active=True).update(is_active=False)
    CoinBurnPolicy.objects.create(max_burn_percent=100, coin_value_paise=COIN_PAISE, is_active=True)
    return CoinGrant.objects.create(
        customer=customer,
        coins_amount=coins,
        locked_coins=0,
        spendable_coins=coins,
        status=CoinGrant.Status.UNLOCKED,
    )


def give_wallet(customer: User, paise: int, *, key: str = "reference-top-up") -> None:
    credit_wallet(
        wallet=get_or_create_wallet(customer),
        amount_paise=paise,
        kind=WalletTransaction.Kind.TOP_UP,
        idempotency_key=key,
    )


def start(
    ready: Ready, *, coupon: str | None = None, coins: int = 0, wallet: int = 0, key: str = "ref"
) -> PaymentAttempt:
    ready.checkout.refresh_from_db()
    attempt = initiate_payment_attempt(
        checkout_id=ready.checkout.id,
        customer_id=ready.customer.id,
        expected_checkout_version=ready.checkout.version,
        idempotency_key=key,
        coupon_code=coupon,
        coin_burn_amount=coins,
        wallet_amount_paise=wallet,
    )
    if attempt.gateway_amount_paise:
        attempt = create_provider_order(attempt_id=attempt.id)
    attempt.refresh_from_db()
    return attempt


def event(
    attempt: PaymentAttempt, status: str = "captured", *, payment_id: str = ""
) -> Order | None:
    """The provider tells us about one of the tries on this payment."""
    return apply_provider_payment(
        payment=ProviderPayment(
            provider_payment_id=payment_id or f"fake_pay_{attempt.id.hex[:16]}",
            provider_order_id=attempt.provider_order_id,
            amount_paise=attempt.gateway_amount_paise,
            currency="INR",
            status=status,
        )
    )

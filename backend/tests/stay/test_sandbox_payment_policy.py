"""Owner-run coverage for the stays sandbox boundary; never calls a payment network."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.test import override_settings

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.payments import (
    create_provider_order,
    initiate_standalone_payment_attempt,
)
from apps.stay.payment_policy import require_sandbox_provider, stay_payments_enabled

SANDBOX = {
    "STAY_SANDBOX_RESERVATIONS_ENABLED": True,
    "STAY_PAID_RESERVATIONS_ENABLED": False,
    "STAY_ALLOW_FAKE_PAYMENTS": False,
    "PAYMENT_PROVIDER": "razorpay",
    "RAZORPAY_KEY_ID": "rzp_test_policy_fixture",
    "RAZORPAY_KEY_SECRET": "dummy-fixture-value",
    "PAYMENT_WEBHOOK_SECRET": "different-dummy-webhook-fixture",
    "RAZORPAY_API_BASE_URL": "https://api.razorpay.com/v1",
}


def test_sandbox_works_while_live_paid_flag_remains_off():
    with override_settings(**SANDBOX):
        assert stay_payments_enabled()
        require_sandbox_provider()


@pytest.mark.parametrize(
    "change",
    [
        {"RAZORPAY_KEY_ID": "rzp_live_refused_fixture"},
        {"RAZORPAY_KEY_ID": "unknown_key_format"},
        {"RAZORPAY_KEY_SECRET": ""},
        {"PAYMENT_WEBHOOK_SECRET": ""},
        {"PAYMENT_WEBHOOK_SECRET": "dummy-fixture-value"},
        {"RAZORPAY_API_BASE_URL": "https://example.test/razorpay"},
        {"PAYMENT_PROVIDER": "fake"},
    ],
)
def test_sandbox_refuses_unsafe_or_incomplete_provider_settings(change):
    with override_settings(**{**SANDBOX, **change}):
        assert not stay_payments_enabled()
        with pytest.raises(ImproperlyConfigured):
            require_sandbox_provider()


def test_legacy_flag_cannot_enable_live_stay_collections():
    with override_settings(
        **{
            **SANDBOX,
            "STAY_SANDBOX_RESERVATIONS_ENABLED": False,
            "STAY_PAID_RESERVATIONS_ENABLED": True,
            "RAZORPAY_KEY_ID": "rzp_live_refused_fixture",
        }
    ):
        assert not stay_payments_enabled()


def test_all_flags_off_closes_new_bookings():
    with override_settings(**{**SANDBOX, "STAY_SANDBOX_RESERVATIONS_ENABLED": False}):
        assert not stay_payments_enabled()


def test_no_payment_attempt_is_created_with_live_keys():
    # Raises before reaching the database or outbox.
    with (
        override_settings(**{**SANDBOX, "RAZORPAY_KEY_ID": "rzp_live_refused_fixture"}),
        pytest.raises(ImproperlyConfigured),
    ):
        initiate_standalone_payment_attempt(
            purpose=PaymentAttempt.Purpose.A9_STAY_RESERVATION,
            amount_paise=10000,
            idempotency_key="sandbox-live-refused",
        )


def test_queued_order_rechecks_credentials_before_provider_call(monkeypatch):
    attempt = SimpleNamespace(
        purpose=PaymentAttempt.Purpose.A9_STAY_RESERVATION, provider="razorpay"
    )
    monkeypatch.setattr(PaymentAttempt.objects, "get", lambda **_kwargs: attempt)

    def refuse_provider(**_kwargs):
        pytest.fail("A provider must not be constructed with live stay credentials")

    monkeypatch.setattr("apps.commerce.services.payments.get_payment_provider", refuse_provider)
    with (
        override_settings(**{**SANDBOX, "RAZORPAY_KEY_ID": "rzp_live_refused_fixture"}),
        pytest.raises(ImproperlyConfigured),
    ):
        create_provider_order(attempt_id=uuid4())


def test_fake_provider_requires_explicit_automated_test_opt_in():
    with override_settings(
        **{**SANDBOX, "PAYMENT_PROVIDER": "fake", "STAY_ALLOW_FAKE_PAYMENTS": True}
    ):
        assert stay_payments_enabled()

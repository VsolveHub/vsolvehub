"""Stays may exercise test payments while live settlement is unfinished."""

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


def sandbox_provider_ready(provider: str | None = None) -> bool:
    provider = provider or settings.PAYMENT_PROVIDER
    if provider == "fake":
        return bool(getattr(settings, "STAY_ALLOW_FAKE_PAYMENTS", False))
    return bool(
        provider == "razorpay"
        and settings.RAZORPAY_KEY_ID.startswith("rzp_test_")
        and settings.RAZORPAY_KEY_SECRET
        and settings.PAYMENT_WEBHOOK_SECRET
        and settings.PAYMENT_WEBHOOK_SECRET != settings.RAZORPAY_KEY_SECRET
        and settings.RAZORPAY_API_BASE_URL.rstrip("/") == "https://api.razorpay.com/v1"
    )


def stay_payments_enabled() -> bool:
    if settings.STAY_ENQUIRY_ONLY_LAUNCH:
        return False
    requested = (
        settings.STAY_SANDBOX_RESERVATIONS_ENABLED or settings.STAY_PAID_RESERVATIONS_ENABLED
    )
    # No live-key path, including when the legacy flag is accidentally switched on.
    return bool(requested and sandbox_provider_ready())


def require_sandbox_provider(provider: str | None = None) -> None:
    if not sandbox_provider_ready(provider):
        raise ImproperlyConfigured(
            "Stay payments require Razorpay test credentials, a separate webhook secret and "
            "the official Razorpay API endpoint. Live stay collections remain closed."
        )

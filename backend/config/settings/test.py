"""Automated-test settings."""

from config.settings.base import *
from config.settings.guards import (
    guard_cashfree_sandbox,
    guard_cashfree_verification_sandbox,
    guard_razorpayx_test_keys,
)

DEBUG = False
# Automated suites never call RazorpayX, but a live key in the environment is still refused.
guard_razorpayx_test_keys(RAZORPAYX_KEY_ID)
guard_cashfree_sandbox(CASHFREE_PAYOUT_API_BASE_URL)
guard_cashfree_verification_sandbox(CASHFREE_VERIFICATION_API_BASE_URL)
# Suites that settle a visit and pay it in the same test would otherwise wait three days. The
# clearing window has its own tests, which set it back to the production value.
PAYOUT_CLEARING_HOURS = 0
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "vsolve-tests",
    },
}

CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
OTP_PROVIDER = "development"
OTP_DEVELOPMENT_CODE_ENABLED = True
GEOCODING_PROVIDER = "unconfigured"
# The Rides suites test Rides itself; tests/rides/test_access.py covers "off" and "testers".
RIDES_ACCESS = "everyone"
PAYMENT_PROVIDER = "fake"
CUSTOMER_SITE_URL = "https://customer.example.test"
PAYMENT_WEBHOOK_SECRET = SECRET_KEY
PAYMENT_LEGAL_ENTITY_CODE = "vsolve-test"
PAYMENT_LIVE_COLLECTIONS_APPROVED = False

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

MESSAGE_TRANSPORT = "fake"
NOTIFICATIONS_ALLOW_FAKE_TRANSPORT = True

ONESIGNAL_PARTNER_APP_ID = "test-partner-app-id"
ONESIGNAL_PARTNER_REST_API_KEY = "test-partner-rest-key"
ONESIGNAL_CUSTOMER_APP_ID = "test-customer-app-id"
ONESIGNAL_CUSTOMER_REST_API_KEY = "test-customer-rest-key"

# The paid-stay mechanics stay under test even though production keeps them closed (see
# `STAY_PAID_RESERVATIONS_ENABLED` in base). The closed default has its own test:
# `tests/stay/test_paid_reservations_closed.py`.
STAY_PAID_RESERVATIONS_ENABLED = True
# Production launches enquiry-only (base). The reservation mechanics stay under test, so the
# suite runs with the launch switch off; the closed launch has its own tests.
STAY_ENQUIRY_ONLY_LAUNCH = False
STAY_SANDBOX_RESERVATIONS_ENABLED = False
STAY_ALLOW_FAKE_PAYMENTS = True

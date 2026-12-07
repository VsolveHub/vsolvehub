"""Staging settings with production-like security."""

from config.settings.guards import (
    guard_cashfree_sandbox,
    guard_cashfree_verification_sandbox,
    guard_razorpayx_test_keys,
)
from config.settings.production import *

API_DOCS_ENABLED = env.bool("API_DOCS_ENABLED", default=True)
STAY_SANDBOX_RESERVATIONS_ENABLED = env.bool("STAY_SANDBOX_RESERVATIONS_ENABLED", default=True)

# Staging tries payouts against RazorpayX test mode. Live keys belong to production alone.
guard_razorpayx_test_keys(RAZORPAYX_KEY_ID)
guard_cashfree_sandbox(CASHFREE_PAYOUT_API_BASE_URL)
guard_cashfree_verification_sandbox(CASHFREE_VERIFICATION_API_BASE_URL)

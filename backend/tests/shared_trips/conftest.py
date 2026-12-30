from datetime import datetime, timedelta

import pytest

# Imported before any test freezes the clock; see tests/rides/conftest.py.
import rest_framework.throttling  # noqa: F401
from django.core.cache import cache
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper

from apps.shared_trips.models import SharedTripRules
from tests.shared_trips.world import Driver, Rider, make_driver, make_rider, make_rules


@pytest.fixture(autouse=True)
def _shared_trips_on(settings: SettingsWrapper) -> None:
    settings.SHARED_TRIPS_ENABLED = True
    settings.RIDES_ROUTING_PROVIDER = "fake"
    settings.RIDES_OTP_SECRET = "test-only-otp-secret"  # noqa: S105 - a test value, not a secret
    cache.clear()


@pytest.fixture
def rules(db: None) -> SharedTripRules:  # noqa: ARG001 - needs the database
    return make_rules()


@pytest.fixture
def driver(rules: SharedTripRules) -> Driver:  # noqa: ARG001 - rides need rules
    return make_driver()


@pytest.fixture
def rider(rules: SharedTripRules) -> Rider:  # noqa: ARG001 - rides need rules
    return make_rider("Nisha Reddy")


@pytest.fixture
def leaves() -> datetime:
    """Three days ahead at 6:30 in the morning, India time."""
    day = timezone.localtime(timezone.now() + timedelta(days=3))
    return day.replace(hour=6, minute=30, second=0, microsecond=0)

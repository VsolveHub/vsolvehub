"""Daily Passes captains still hold: late payment, queueing and expiry. No new ones are sold."""

from datetime import datetime, timedelta
from typing import Any

import pytest
from django.utils import timezone
from freezegun import freeze_time

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.payments import initiate_standalone_payment_attempt
from apps.commerce.services.simulation import attempt_belongs_to
from apps.partners.models import PartnerProfile
from apps.rides.models import CaptainPass, CaptainPassPlan
from apps.rides.services import complete_pass_payment, expire_passes
from tests.rides.helpers import make_user, ready_captain

pytestmark = pytest.mark.django_db

NOW = datetime.fromisoformat("2026-11-09T10:00:00+05:30")


@pytest.fixture
def driver() -> PartnerProfile:
    return PartnerProfile.objects.get(user=ready_captain()[0])


def give_pass(driver: PartnerProfile, status: str, **overrides: Any) -> CaptainPass:
    plan, _ = CaptainPassPlan.objects.get_or_create(
        code="day", defaults={"name": "Day", "price_paise": 4900, "duration_hours": 24}
    )
    return CaptainPass.objects.create(partner=driver, plan=plan, status=status, **overrides)


#: When `running` ends.
ENDS = NOW + timedelta(hours=24)


def running(driver: PartnerProfile) -> CaptainPass:
    return give_pass(driver, "ACTIVE", starts_at=NOW, ends_at=ENDS)


def being_paid(driver: PartnerProfile) -> CaptainPass:
    """Bought just before passes were withdrawn; its payment has not come through yet."""
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.RIDE_CAPTAIN_PASS,
        amount_paise=4900,
        idempotency_key="late",
    )
    return give_pass(driver, "PENDING_ACTIVATION", payment_attempt=attempt)


@freeze_time(NOW)
def test_a_captured_payment_activates_the_pass_once(driver: PartnerProfile) -> None:
    bought = being_paid(driver)

    assert complete_pass_payment(payment_attempt_id=bought.payment_attempt_id) is True
    complete_pass_payment(payment_attempt_id=bought.payment_attempt_id)

    bought.refresh_from_db()
    assert bought.status == CaptainPass.Status.ACTIVE
    assert bought.ends_at == timezone.now() + timedelta(hours=24)


def test_the_captain_owns_their_pass_payment_and_nobody_else_does(driver: PartnerProfile) -> None:
    attempt = being_paid(driver).payment_attempt

    assert attempt is not None
    assert attempt_belongs_to(attempt=attempt, customer_id=driver.user_id)
    assert not attempt_belongs_to(attempt=attempt, customer_id=make_user("Other").id)


def test_expiry_ends_a_pass_only_when_its_time_is_up(driver: PartnerProfile) -> None:
    held = running(driver)

    with freeze_time(ENDS - timedelta(seconds=1)):
        assert expire_passes() == 0
    with freeze_time(ENDS):
        assert expire_passes() == 1

    held.refresh_from_db()
    assert held.status == CaptainPass.Status.EXPIRED


def test_a_pass_paid_while_another_runs_waits_then_starts_as_it_ends(
    driver: PartnerProfile,
) -> None:
    running(driver)
    bought = being_paid(driver)
    with freeze_time(NOW + timedelta(hours=1)):
        complete_pass_payment(payment_attempt_id=bought.payment_attempt_id)
    bought.refresh_from_db()
    assert (bought.status, bought.starts_at) == (CaptainPass.Status.QUEUED, None)

    # The expiry task runs a few minutes late; the queued pass still starts at the old end.
    with freeze_time(ENDS + timedelta(minutes=3)):
        expire_passes()

    bought.refresh_from_db()
    assert bought.status == CaptainPass.Status.ACTIVE
    assert (bought.starts_at, bought.ends_at) == (
        ENDS,
        ENDS + timedelta(hours=24),
    )


@freeze_time(NOW)
def test_a_second_late_payment_is_sent_back(driver: PartnerProfile) -> None:
    running(driver)
    give_pass(driver, "QUEUED")
    late = being_paid(driver)

    assert complete_pass_payment(payment_attempt_id=late.payment_attempt_id) is False

    late.refresh_from_db()
    assert late.status == CaptainPass.Status.PENDING_ACTIVATION

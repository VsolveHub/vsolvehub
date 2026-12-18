"""A declined try followed by a successful retry on the same provider order is a paid payment.

Regression: the first `failed` try closed the whole attempt as `FAILED`. The sweep only asks about
open attempts, so when the Customer retried inside Checkout and paid, nothing looked again: the
gateway held the money while the wallet or booking it paid for was never credited.
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.carts.models import BookingGroup
from apps.commerce.models import Order, PaymentAttempt
from apps.commerce.providers import ProviderPayment
from apps.commerce.services import (
    apply_provider_payment,
    create_provider_order,
)
from apps.identity.models import User
from apps.wallet.services import initiate_wallet_top_up
from tests.commerce.test_payment_capture import _create_attempt, _payment_ready_group

pytestmark = pytest.mark.django_db(transaction=True)

TOP_UP_PAISE = 10000


def _try(attempt: PaymentAttempt, *, payment_id: str, status: str) -> ProviderPayment:
    return ProviderPayment(
        provider_payment_id=payment_id,
        provider_order_id=attempt.provider_order_id,
        amount_paise=attempt.gateway_amount_paise,
        currency=attempt.currency,
        status=status,
    )


def _apply(attempt: PaymentAttempt, *, payment_id: str, status: str) -> None:
    apply_provider_payment(
        provider_code="fake", payment=_try(attempt, payment_id=payment_id, status=status)
    )
    attempt.refresh_from_db()


def _top_up() -> tuple[User, PaymentAttempt]:
    user = User.objects.create_user(phone_number="+919876500321")
    attempt = initiate_wallet_top_up(user=user, amount_paise=TOP_UP_PAISE, idempotency_key="retry")
    return user, create_provider_order(attempt_id=attempt.id)


def _close_window(attempt: PaymentAttempt) -> None:
    past = timezone.now() - timedelta(minutes=1)
    PaymentAttempt.objects.filter(id=attempt.id).update(
        created_at=past - timedelta(hours=1), expires_at=past
    )


def test_booking_paid_on_the_second_try_is_booked() -> None:
    client, _customer, checkout, group = _payment_ready_group()
    attempt = _create_attempt(client, checkout, key="retry-booking")

    _apply(attempt, payment_id="pay_declined", status="failed")
    _apply(attempt, payment_id="pay_retry", status="captured")

    group.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    assert group.status == BookingGroup.Status.BOOKED
    assert Order.objects.filter(booking_group=group).count() == 1


def test_the_same_failure_seen_twice_does_not_change_the_version() -> None:
    _user, attempt = _top_up()
    _apply(attempt, payment_id="pay_declined", status="failed")
    version = attempt.version

    _apply(attempt, payment_id="pay_declined", status="failed")

    assert attempt.version == version


@pytest.mark.parametrize("settled", ["authorized", "captured"])
def test_a_late_failure_of_an_earlier_try_changes_nothing(settled: str) -> None:
    """Refunds go to `provider_payment_id`, so a stale failure must never replace it."""
    _user, attempt = _top_up()
    _apply(attempt, payment_id="pay_retry", status=settled)
    before = (attempt.status, attempt.provider_payment_id, attempt.failure_code, attempt.version)

    _apply(attempt, payment_id="pay_declined", status="failed")

    assert before == (
        attempt.status,
        attempt.provider_payment_id,
        attempt.failure_code,
        attempt.version,
    )

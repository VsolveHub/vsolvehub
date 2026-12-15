"""A declined try followed by a successful retry on the same provider order is a paid payment.

Regression: the first `failed` try closed the whole attempt as `FAILED`. The sweep only asks about
open attempts, so when the Customer retried inside Checkout and paid, nothing looked again: the
gateway held the money while the wallet or booking it paid for was never credited.
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.carts.models import BookingGroup
from apps.commerce import tasks as commerce_tasks
from apps.commerce.models import Order, PaymentAttempt
from apps.commerce.providers import FakePaymentProvider, ProviderPayment
from apps.commerce.services import (
    apply_provider_payment,
    create_provider_order,
    reconcile_payment_attempt,
)
from apps.identity.models import User
from apps.wallet.models import WalletTransaction
from apps.wallet.services import get_or_create_wallet, initiate_wallet_top_up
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


def test_top_up_paid_on_the_second_try_is_credited_by_the_sweep(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user, attempt = _top_up()
    tries = [_try(attempt, payment_id="pay_declined", status="failed")]
    monkeypatch.setattr(
        FakePaymentProvider, "fetch_order_payments", lambda _self, **_kwargs: tuple(tries)
    )
    reconcile_payment_attempt(attempt_id=attempt.id)

    queued: list[str] = []
    monkeypatch.setattr(commerce_tasks.reconcile_one_payment, "delay", queued.append)
    commerce_tasks.reconcile_payments()
    assert queued == [str(attempt.id)]

    tries.append(_try(attempt, payment_id="pay_retry", status="captured"))
    for _ in range(2):  # A replay credits nothing more.
        reconcile_payment_attempt(attempt_id=attempt.id)

    attempt.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.CAPTURED
    assert attempt.provider_payment_id == "pay_retry"
    assert attempt.failure_code == ""
    assert get_or_create_wallet(user).available_balance_paise == TOP_UP_PAISE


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


def test_unpaid_top_up_is_released_when_its_window_ends_and_a_late_payment_still_counts() -> None:
    user, attempt = _top_up()
    _close_window(attempt)

    assert commerce_tasks.expire_abandoned_payment_attempts() == 1

    txn = WalletTransaction.objects.get(payment_attempt=attempt)
    assert txn.status == WalletTransaction.Status.RELEASED
    assert get_or_create_wallet(user).available_balance_paise == 0

    attempt.refresh_from_db()
    _apply(attempt, payment_id="pay_late", status="captured")

    txn.refresh_from_db()
    assert txn.status == WalletTransaction.Status.CAPTURED
    assert get_or_create_wallet(user).available_balance_paise == TOP_UP_PAISE

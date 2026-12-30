"""What happens to payments that were already over: linking old Orders, and lost messages."""

import importlib

import pytest
from django.apps import apps as django_apps
from django.core.cache import cache

from apps.commerce import tasks
from apps.commerce.models import Order, PaymentAttempt, Refund, TaxDocument
from apps.commerce.services import reconcile_payment_attempt
from tests.commerce.reference_booking import event, ready_to_pay, start
from tests.commerce.refund_support import hold_refunds

pytestmark = pytest.mark.django_db(transaction=True)

migration = importlib.import_module("apps.commerce.migrations.0025_payment_relations")


def _order_with_a_payment_sent_back_first(monkeypatch: pytest.MonkeyPatch) -> Order:
    """An earlier payment of this checkout was captured and refunded; a later one booked it."""
    hold_refunds(monkeypatch)
    ready = ready_to_pay(monkeypatch)
    booked = start(ready)
    event(booked)
    order = Order.objects.get()
    earlier = PaymentAttempt.objects.create(
        checkout=ready.checkout,
        booking_group=ready.group,
        purpose=PaymentAttempt.Purpose.BOOKING_GROUP,
        provider="fake",
        provider_payment_id="fake_earlier",
        amount_paise=booked.amount_paise,
        status=PaymentAttempt.Status.REFUNDED,
        captured_at=order.created_at.replace(year=order.created_at.year - 1),
    )
    Refund.objects.create(
        payment_attempt=earlier,
        amount_paise=earlier.amount_paise,
        gateway_refund_paise=earlier.amount_paise,
        status=Refund.Status.SUCCEEDED,
        idempotency_key=f"automatic:capture_after_terminal:{earlier.id}",
    )
    Order.objects.update(payment_attempt=None)
    order.booked_by = booked.id  # type: ignore[attr-defined]
    return order


@pytest.mark.parametrize("has_invoice", [True, False])
def test_an_old_order_is_linked_to_the_payment_that_booked_it(
    monkeypatch: pytest.MonkeyPatch, *, has_invoice: bool
) -> None:
    order = _order_with_a_payment_sent_back_first(monkeypatch)
    booked_by = order.booked_by  # type: ignore[attr-defined]
    if not has_invoice:
        TaxDocument.objects.update(payment_attempt=None)

    migration.link_orders_to_their_payment(django_apps, None)

    order.refresh_from_db()
    assert order.payment_attempt_id == booked_by


def test_closed_payments_are_asked_about_once_an_hour(monkeypatch: pytest.MonkeyPatch) -> None:
    cache.clear()
    asked: list[str] = []
    monkeypatch.setattr(tasks.reconcile_one_payment, "delay", asked.append)
    attempt = start(ready_to_pay(monkeypatch))
    event(attempt)

    tasks.reconcile_payments()
    tasks.reconcile_payments()

    assert asked == [str(attempt.id)]


def test_a_lost_second_payment_is_found_and_returned(monkeypatch: pytest.MonkeyPatch) -> None:
    from apps.commerce.providers import ProviderPayment  # noqa: PLC0415

    hold_refunds(monkeypatch)
    attempt = start(ready_to_pay(monkeypatch))
    event(attempt, payment_id="fake_one")

    class Provider:
        def fetch_order_payments(self, **_query: object) -> tuple[ProviderPayment, ...]:
            return tuple(
                ProviderPayment(
                    provider_payment_id=payment_id,
                    provider_order_id=attempt.provider_order_id,
                    amount_paise=attempt.gateway_amount_paise,
                    currency="INR",
                    status="captured",
                )
                for payment_id in ("fake_one", "fake_two")
            )

    monkeypatch.setattr(
        "apps.commerce.services.reconciliation.get_payment_provider", lambda **_kwargs: Provider()
    )
    reconcile_payment_attempt(attempt_id=attempt.id)
    reconcile_payment_attempt(attempt_id=attempt.id)

    refund = Refund.objects.get()
    assert refund.payment_attempt is not None
    assert refund.payment_attempt.provider_payment_id == "fake_two"


def test_no_answer_about_a_settled_payment_is_not_an_alarm(monkeypatch: pytest.MonkeyPatch) -> None:
    from apps.commerce.models import FinancialException  # noqa: PLC0415
    from apps.commerce.providers import PaymentProviderAmbiguousError  # noqa: PLC0415

    attempt = start(ready_to_pay(monkeypatch))
    event(attempt)

    class Provider:
        def fetch_order_payments(self, **_query: object) -> tuple[object, ...]:
            raise PaymentProviderAmbiguousError("no answer")

    monkeypatch.setattr(
        "apps.commerce.services.reconciliation.get_payment_provider", lambda **_kwargs: Provider()
    )
    reconcile_payment_attempt(attempt_id=attempt.id)

    attempt.refresh_from_db()
    assert attempt.reconciliation_state == PaymentAttempt.ReconciliationState.IN_SYNC
    assert not FinancialException.objects.exists()

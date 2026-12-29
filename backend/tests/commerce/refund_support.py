"""Shared by the refund tests: a provider that does as it is told, and refunds that wait."""

from collections.abc import Callable

import pytest
from django.utils import timezone

from apps.commerce import tasks as commerce_tasks
from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.providers import ProviderRefund

Answer = ProviderRefund | Exception | Callable[[], ProviderRefund]


class StubProvider:
    """Answers each command with what the test set, and remembers what it was asked."""

    def __init__(
        self,
        *,
        create: Answer | None = None,
        fetch: Answer | None = None,
        found: tuple[ProviderRefund, ...] | Exception = (),
    ) -> None:
        self.create = create
        self.fetch = fetch
        self.found = found
        self.created: list[dict[str, object]] = []
        self.searched: list[dict[str, object]] = []

    @staticmethod
    def _answer(answer: Answer | None) -> ProviderRefund:
        if answer is None:
            raise AssertionError("The provider must not be asked for this.")
        if isinstance(answer, Exception):
            raise answer
        return answer if isinstance(answer, ProviderRefund) else answer()

    def create_refund(self, **command: object) -> ProviderRefund:
        self.created.append(command)
        return self._answer(self.create)

    def fetch_refund(self, **_query: object) -> ProviderRefund:
        return self._answer(self.fetch)

    def find_refunds_by_receipt(self, **query: object) -> tuple[ProviderRefund, ...]:
        self.searched.append(query)
        if isinstance(self.found, Exception):
            raise self.found
        return self.found


def use_provider(monkeypatch: pytest.MonkeyPatch, provider: StubProvider) -> StubProvider:
    for module in ("refunds", "reconciliation"):
        monkeypatch.setattr(
            f"apps.commerce.services.{module}.get_payment_provider", lambda **_kwargs: provider
        )
    return provider


def hold_refunds(monkeypatch: pytest.MonkeyPatch) -> None:
    """Leave every new refund `REQUESTED`, as if its task had not run yet."""
    monkeypatch.setattr(commerce_tasks.submit_one_refund, "delay", lambda _refund_id: None)


def paid(
    purpose: str = PaymentAttempt.Purpose.M2_BOOKING_FEE, amount: int = 10_000
) -> PaymentAttempt:
    """A captured payment with no booking behind it."""
    attempt = PaymentAttempt.objects.create(
        purpose=purpose,
        provider="fake",
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        amount_paise=amount,
    )
    attempt.provider_payment_id = f"fake_paid_{attempt.id.hex}"
    attempt.save(update_fields=("provider_payment_id",))
    return attempt


def answer_for(refund: Refund, **changes: object) -> ProviderRefund:
    """What the provider says about this refund when everything matches."""
    attempt = refund.payment_attempt
    assert attempt is not None
    amount = refund.gateway_refund_paise
    fields: dict[str, object] = {
        "provider_refund_id": f"rfnd_{refund.id.hex[:12]}",
        "provider_payment_id": attempt.provider_payment_id,
        "amount_paise": refund.amount_paise if amount is None else amount,
        "currency": refund.currency,
        "status": "processed",
        "receipt": str(refund.id),
    }
    fields.update(changes)
    return ProviderRefund(**fields)  # type: ignore[arg-type]

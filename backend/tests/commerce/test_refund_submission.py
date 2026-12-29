"""A refund is sent to the provider at most once, whatever fails on the way.

Every product's refunds go through this code, so the first test runs for every payment purpose.
"""

from collections.abc import Callable
from datetime import timedelta
from uuid import uuid4

import pytest
from django.core.cache import cache
from django.db import connection, transaction
from django.utils import timezone

from apps.commerce import tasks as commerce_tasks
from apps.commerce.handlers import handle_refund_submission_requested
from apps.commerce.models import FinancialException, PaymentAttempt, Refund
from apps.commerce.providers import (
    PaymentProviderAmbiguousError,
    PaymentProviderRejectedError,
)
from apps.commerce.services import (
    reconcile_refund,
    request_standalone_refund,
    submit_refund,
)
from apps.commerce.services.reconciliation import REFUND_SUBMISSION_GRACE
from apps.commerce.services.refunds import _apply_refund_provider_result
from apps.commerce.views import _normalise_webhook
from apps.foundation.models import OutboxEvent
from tests.commerce.refund_support import StubProvider, answer_for, paid, use_provider

pytestmark = pytest.mark.django_db

S = Refund.Status
OTHER_PRODUCTS = [
    purpose for purpose in PaymentAttempt.Purpose if purpose != PaymentAttempt.Purpose.BOOKING_GROUP
]


@pytest.fixture(autouse=True)
def _empty_cache() -> None:
    cache.clear()


def _requested(amount: int = 4_000, *, purpose: str | None = None) -> Refund:
    attempt = paid(purpose or PaymentAttempt.Purpose.M2_BOOKING_FEE)
    return request_standalone_refund(
        payment_attempt_id=attempt.id,
        amount_paise=amount,
        reason_code="test",
        idempotency_key=str(uuid4()),
    )


def _codes(refund: Refund) -> list[str]:
    return list(FinancialException.objects.filter(refund=refund).values_list("code", flat=True))


def _sent(refund: Refund, *, minutes_ago: float) -> Refund:
    """Claimed for sending that long ago, with no answer recorded."""
    Refund.objects.filter(id=refund.id).update(
        status=S.SUBMITTED, submitted_at=timezone.now() - timedelta(minutes=minutes_ago)
    )
    refund.refresh_from_db()
    return refund


GRACE_MINUTES = REFUND_SUBMISSION_GRACE.total_seconds() / 60


# --- every product -------------------------------------------------------------------------------


@pytest.mark.parametrize("purpose", OTHER_PRODUCTS)
def test_every_other_product_is_refunded_as_before(
    monkeypatch: pytest.MonkeyPatch, purpose: str
) -> None:
    refund = _requested(4_000, purpose=purpose)
    provider = use_provider(monkeypatch, StubProvider(create=lambda: answer_for(refund)))

    done = submit_refund(refund_id=refund.id)

    assert done.status == S.SUCCEEDED
    assert [call["amount_paise"] for call in provider.created] == [4_000]
    attempt = PaymentAttempt.objects.get(id=refund.payment_attempt_id)
    assert attempt.status == PaymentAttempt.Status.PARTIALLY_REFUNDED
    # The new customer notice is for scheduled home bookings only.
    assert not OutboxEvent.objects.filter(event_type="refund.completed").exists()


# --- the claim -----------------------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_the_claim_is_committed_before_the_provider_is_called(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = Refund.objects.create(
        payment_attempt=paid(), amount_paise=4_000, reason_code="test", idempotency_key="claim"
    )
    seen: list[tuple[str, bool]] = []

    def create() -> object:
        seen.append((Refund.objects.get(id=refund.id).status, connection.in_atomic_block))
        return answer_for(refund)

    use_provider(monkeypatch, StubProvider(create=create))  # type: ignore[arg-type]

    submit_refund(refund_id=refund.id)

    assert seen == [(S.SUBMITTED, False)]


def test_a_submission_inside_another_transaction_is_refused_before_anything_is_sent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = _requested()
    provider = use_provider(monkeypatch, StubProvider(create=lambda: answer_for(refund)))

    with pytest.raises(RuntimeError, match="durable"), transaction.atomic():
        submit_refund(refund_id=refund.id)

    assert provider.created == []
    refund.refresh_from_db()
    assert refund.status == S.REQUESTED


def test_the_outbox_handler_only_sends_after_its_transaction_commits(
    monkeypatch: pytest.MonkeyPatch,
    django_capture_on_commit_callbacks: Callable[..., object],
) -> None:
    refund = _requested()
    provider = use_provider(monkeypatch, StubProvider(create=lambda: answer_for(refund)))
    event = OutboxEvent.objects.get(
        aggregate_id=refund.id, event_type="refund.submission_requested"
    )

    with django_capture_on_commit_callbacks(execute=True), transaction.atomic():  # type: ignore[attr-defined]
        handle_refund_submission_requested(event)
        assert provider.created == []

    assert len(provider.created) == 1


def test_a_second_worker_or_a_replayed_event_does_not_send_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = _requested()
    provider = use_provider(monkeypatch, StubProvider(create=lambda: answer_for(refund)))

    submit_refund(refund_id=refund.id)
    first = PaymentAttempt.objects.get(id=refund.payment_attempt_id)
    submit_refund(refund_id=refund.id)

    assert len(provider.created) == 1
    assert PaymentAttempt.objects.get(id=first.id).version == first.version


def test_the_key_and_the_receipt_are_the_refunds_own_id(monkeypatch: pytest.MonkeyPatch) -> None:
    refund = _requested()
    provider = use_provider(monkeypatch, StubProvider(create=lambda: answer_for(refund)))

    submit_refund(refund_id=refund.id)

    [call] = provider.created
    assert call["idempotency_key"] == call["receipt"] == str(refund.id)


# --- lost and unclear answers ---------------------------------------------------------------------


@pytest.mark.parametrize("error", [PaymentProviderAmbiguousError("timeout"), KeyError("boom")])
def test_an_unknown_outcome_goes_to_operations_and_is_never_sent_again(
    monkeypatch: pytest.MonkeyPatch, error: Exception
) -> None:
    refund = _requested()
    provider = use_provider(monkeypatch, StubProvider(create=error))

    unclear = submit_refund(refund_id=refund.id)
    submit_refund(refund_id=refund.id)
    reconcile_refund(refund_id=refund.id)

    assert unclear.status == S.UNDER_REVIEW
    assert len(provider.created) == 1
    refund.refresh_from_db()
    assert refund.status == S.UNDER_REVIEW
    assert "provider_refund_ambiguous" in _codes(refund)


def test_a_clear_refusal_fails_the_refund_and_frees_the_money(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = _requested(10_000)
    use_provider(monkeypatch, StubProvider(create=PaymentProviderRejectedError("no")))

    failed = submit_refund(refund_id=refund.id)

    assert failed.status == S.FAILED
    assert _codes(refund) == ["provider_refund_rejected"]
    # Nothing was sent, so the whole amount can be asked for again.
    retry = request_standalone_refund(
        payment_attempt_id=refund.payment_attempt_id,  # type: ignore[arg-type]
        amount_paise=10_000,
        reason_code="retry",
        idempotency_key="retry",
    )
    assert retry.id != refund.id


def test_an_answer_that_cannot_be_booked_keeps_the_providers_id(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = _requested()
    use_provider(monkeypatch, StubProvider(create=lambda: answer_for(refund)))

    def broken(_refund: Refund) -> None:
        raise ValueError("cannot book")

    monkeypatch.setattr("apps.commerce.services.refunds._settle_succeeded_refund", broken)

    submit_refund(refund_id=refund.id)

    refund.refresh_from_db()
    assert refund.status == S.UNDER_REVIEW
    assert refund.provider_refund_id == answer_for(refund).provider_refund_id
    assert _codes(refund) == ["refund_result_not_applied"]


# --- finding a refund whose answer was lost -------------------------------------------------------


def test_a_lost_refund_is_found_by_its_receipt_and_booked(monkeypatch: pytest.MonkeyPatch) -> None:
    refund = _sent(_requested(), minutes_ago=GRACE_MINUTES + 1)
    provider = use_provider(monkeypatch, StubProvider(found=(answer_for(refund),)))

    found = reconcile_refund(refund_id=refund.id)

    assert found.status == S.SUCCEEDED
    assert provider.created == []
    assert [query["receipt"] for query in provider.searched] == [str(refund.id)]


def test_finding_nothing_never_means_nothing_was_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    refund = _sent(_requested(), minutes_ago=GRACE_MINUTES + 1)
    provider = use_provider(monkeypatch, StubProvider(found=()))

    reconcile_refund(refund_id=refund.id)
    reconcile_refund(refund_id=refund.id)

    refund.refresh_from_db()
    assert refund.status == S.UNDER_REVIEW
    assert provider.created == []
    # Operations is told once, not on every sweep.
    assert _codes(refund) == ["provider_refund_not_found"]


def test_a_submission_that_may_still_be_running_is_left_alone(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = _sent(_requested(), minutes_ago=1)
    provider = use_provider(monkeypatch, StubProvider())

    reconcile_refund(refund_id=refund.id)

    refund.refresh_from_db()
    assert refund.status == S.SUBMITTED
    assert provider.searched == []


def test_two_provider_refunds_for_one_receipt_are_for_operations(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = _sent(_requested(), minutes_ago=GRACE_MINUTES + 1)
    matches = (answer_for(refund), answer_for(refund, provider_refund_id="rfnd_second"))
    use_provider(monkeypatch, StubProvider(found=matches))

    reconcile_refund(refund_id=refund.id)

    refund.refresh_from_db()
    assert refund.status == S.UNDER_REVIEW
    assert _codes(refund) == ["multiple_provider_refunds"]


@pytest.mark.parametrize(
    ("change", "differs"),
    [
        ({"provider_payment_id": "pay_other"}, "payment_id"),
        ({"amount_paise": 1}, "amount"),
        ({"currency": "USD"}, "currency"),
        ({"receipt": "somebody-else"}, "receipt"),
    ],
)
def test_a_found_refund_must_match_in_every_way(
    monkeypatch: pytest.MonkeyPatch, change: dict[str, object], differs: str
) -> None:
    refund = _sent(_requested(), minutes_ago=GRACE_MINUTES + 1)
    use_provider(monkeypatch, StubProvider(found=(answer_for(refund, **change),)))

    reconcile_refund(refund_id=refund.id)

    refund.refresh_from_db()
    assert refund.status == S.UNDER_REVIEW
    assert refund.provider_refund_id == ""
    exception = FinancialException.objects.get(refund=refund)
    assert exception.code == "provider_refund_mismatch"
    assert exception.context["differs"] == differs


def test_a_provider_that_does_not_answer_changes_nothing_about_a_known_refund(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    refund = _requested()
    Refund.objects.filter(id=refund.id).update(status=S.PROCESSING, provider_refund_id="rfnd_1")
    use_provider(monkeypatch, StubProvider(fetch=PaymentProviderAmbiguousError("timeout")))

    reconcile_refund(refund_id=refund.id)

    refund.refresh_from_db()
    assert refund.status == S.PROCESSING


# --- the sweep -----------------------------------------------------------------------------------


def test_the_sweep_picks_up_abandoned_submissions_only(monkeypatch: pytest.MonkeyPatch) -> None:
    abandoned = _sent(_requested(), minutes_ago=GRACE_MINUTES + 1)
    _sent(_requested(), minutes_ago=1)
    waiting = _requested()
    finished = _requested()
    Refund.objects.filter(id=finished.id).update(status=S.SUCCEEDED)
    queued: list[str] = []
    monkeypatch.setattr(commerce_tasks.reconcile_one_refund, "delay", queued.append)

    commerce_tasks.reconcile_refunds()

    assert set(queued) == {str(abandoned.id), str(waiting.id)}


def test_a_refund_in_review_is_searched_for_less_often(monkeypatch: pytest.MonkeyPatch) -> None:
    refund = _requested()
    Refund.objects.filter(id=refund.id).update(status=S.UNDER_REVIEW)
    monkeypatch.setattr(commerce_tasks.reconcile_one_refund, "delay", lambda _refund_id: None)

    assert commerce_tasks.reconcile_refunds() == 1
    assert commerce_tasks.reconcile_refunds() == 0


# --- webhooks, early, late and repeated -----------------------------------------------------------


def test_a_webhook_carries_the_receipt() -> None:
    entity = {"id": "rfnd_1", "payment_id": "pay_1", "amount": 100, "receipt": "our-id"}

    _event, data = _normalise_webhook(
        {"event": "refund.processed", "payload": {"refund": {"entity": entity}}}
    )

    assert data["receipt"] == "our-id"


def test_a_webhook_that_beats_our_own_answer_is_matched_by_receipt() -> None:
    refund = _sent(_requested(), minutes_ago=0)

    settled = _apply_refund_provider_result(answer_for(refund))

    assert settled.id == refund.id
    assert settled.status == S.SUCCEEDED


def test_an_unknown_refund_is_not_guessed_at() -> None:
    refund = _sent(_requested(), minutes_ago=0)

    with pytest.raises(Refund.DoesNotExist):
        _apply_refund_provider_result(answer_for(refund, receipt=""))


def test_a_repeated_success_is_booked_once() -> None:
    refund = _requested()
    _apply_refund_provider_result(answer_for(refund), refund_id=refund.id)
    first = PaymentAttempt.objects.get(id=refund.payment_attempt_id)

    _apply_refund_provider_result(answer_for(refund))

    assert PaymentAttempt.objects.get(id=first.id).version == first.version


def test_a_late_pending_or_failed_answer_never_undoes_a_success() -> None:
    refund = _requested()
    _apply_refund_provider_result(answer_for(refund), refund_id=refund.id)

    _apply_refund_provider_result(answer_for(refund, status="pending"))
    assert _codes(refund) == []
    _apply_refund_provider_result(answer_for(refund, status="failed"))

    refund.refresh_from_db()
    assert refund.status == S.SUCCEEDED
    assert _codes(refund) == ["provider_refund_failed_after_success"]


def test_a_refund_paid_after_we_wrote_it_off_is_booked_and_reported() -> None:
    refund = _requested()
    _apply_refund_provider_result(answer_for(refund, status="failed"), refund_id=refund.id)

    _apply_refund_provider_result(answer_for(refund))

    refund.refresh_from_db()
    assert refund.status == S.SUCCEEDED
    assert set(_codes(refund)) == {"provider_refund_failed", "provider_refund_paid_after_failure"}


def test_a_written_off_refund_that_was_replaced_is_not_booked_twice() -> None:
    refund = _requested(10_000)
    _apply_refund_provider_result(answer_for(refund, status="failed"), refund_id=refund.id)
    request_standalone_refund(
        payment_attempt_id=refund.payment_attempt_id,  # type: ignore[arg-type]
        amount_paise=10_000,
        reason_code="replacement",
        idempotency_key="replacement",
    )

    _apply_refund_provider_result(answer_for(refund))

    refund.refresh_from_db()
    assert refund.status == S.FAILED
    exception = FinancialException.objects.get(
        refund=refund, code="provider_refund_paid_after_failure"
    )
    assert exception.context["recorded_as_paid"] is False

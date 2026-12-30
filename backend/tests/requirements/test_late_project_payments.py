"""Payments for projects and crews that arrive late, twice, or after the customer tried again."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.cases.models import OperationsCase
from apps.commerce.models import FinancialException, PaymentAttempt, Refund
from apps.commerce.services import create_provider_order, submit_refund
from apps.commerce.services.customer_payments import FundingRequest
from apps.commerce.services.payment_summary import payment_summary
from apps.commerce.services.payments import can_resume
from apps.commerce.tasks import expire_abandoned_payment_attempts
from apps.loyalty.models import CoinGrant
from apps.requirements import disputes
from apps.requirements.booking_fees import create_booking_fee_checkout
from apps.requirements.engagements.funding import create_stage_funding_checkout
from apps.requirements.exceptions import RequirementTransitionError
from apps.requirements.models import BookingFee, EngagementStage
from apps.requirements.reconciliation import record_fee_chargeback
from tests.commerce.reference_booking import COIN_PAISE, event, give_coins
from tests.commerce.refund_support import hold_refunds
from tests.requirements.conftest import M2World
from tests.requirements.test_booking_fee_checkout_availability import _held_booking
from tests.requirements.test_project_refund_events import STAGE, _funded_stage, _paid

pytestmark = pytest.mark.django_db(transaction=True)

COINS = 200


@pytest.fixture(autouse=True)
def _refunds_wait(world: M2World, monkeypatch: pytest.MonkeyPatch) -> None:
    del world
    hold_refunds(monkeypatch)


def _unfunded_stage(world: M2World) -> EngagementStage:
    stage = _funded_stage(world)
    stage.funding_state = EngagementStage.FundingState.REQUIRED
    stage.funded_paise = 0
    stage.funded_at = None
    stage.payment_attempt = None
    stage.save(update_fields=("funding_state", "funded_paise", "funded_at", "payment_attempt"))
    stage.engagement.funded_total_paise = 0
    stage.engagement.save(update_fields=("funded_total_paise",))
    return stage


def _pay(world: M2World, stage: EngagementStage, key: str, *, coins: int = 0) -> PaymentAttempt:
    _stage, attempt = create_stage_funding_checkout(
        stage_id=stage.id,
        actor=world.customer,
        idempotency_key=key,
        funding=FundingRequest(coin_burn_amount=coins),
    )
    attempt = create_provider_order(attempt_id=attempt.id)
    attempt.refresh_from_db()
    return attempt


def _expire(attempt: PaymentAttempt) -> None:
    past = timezone.now() - timedelta(minutes=1)
    PaymentAttempt.objects.filter(id=attempt.id).update(
        created_at=past - timedelta(minutes=10), expires_at=past
    )
    assert expire_abandoned_payment_attempts() == 1


def _is_funded(stage: EngagementStage) -> bool:
    stage.refresh_from_db()
    return stage.funding_state == EngagementStage.FundingState.FUNDED


def test_a_late_payment_takes_its_coins_again_and_funds_the_stage(world: M2World) -> None:
    stage = _unfunded_stage(world)
    grant = give_coins(world.customer, COINS)
    attempt = _pay(world, stage, "late", coins=COINS)
    _expire(attempt)
    grant.refresh_from_db()
    assert grant.spendable_coins == COINS

    event(attempt)
    event(attempt)

    assert _is_funded(stage)
    grant.refresh_from_db()
    assert (grant.spendable_coins, grant.burned_coins) == (0, COINS)
    assert not Refund.objects.exists()


def test_a_late_payment_whose_coins_are_spent_goes_back_and_can_be_paid_again(
    world: M2World,
) -> None:
    stage = _unfunded_stage(world)
    give_coins(world.customer, COINS)
    attempt = _pay(world, stage, "spent", coins=COINS)
    _expire(attempt)
    CoinGrant.objects.filter(customer=world.customer).update(spendable_coins=0, burned_coins=COINS)

    event(attempt)
    event(attempt)

    assert not _is_funded(stage)
    refund = Refund.objects.get()
    assert refund.gateway_refund_paise == STAGE - COINS * COIN_PAISE
    assert refund.coin_share_paise == 0
    submit_refund(refund_id=refund.id)
    attempt.refresh_from_db()
    assert attempt.status == PaymentAttempt.Status.REFUNDED
    # The stage is still wanted, so the customer gets a new payment instead of the finished one.
    again = _pay(world, stage, "spent-again")
    assert again.id != attempt.id
    event(again)
    assert _is_funded(stage)
    assert Refund.objects.count() == 1


def test_an_earlier_try_that_is_paid_after_the_retry_goes_back_and_is_shown(
    world: M2World,
) -> None:
    stage = _unfunded_stage(world)
    first = _pay(world, stage, "first")
    event(first, "failed")
    second = _pay(world, stage, "second")
    assert second.retry_of_id == first.id
    event(second)
    event(first, payment_id="fake_paid_late")
    event(first, payment_id="fake_paid_late")

    assert _is_funded(stage)
    first.refresh_from_db()
    assert first.duplicate_of_id == second.id
    refund = Refund.objects.get()
    assert (refund.payment_attempt_id, refund.amount_paise) == (first.id, STAGE)
    submit_refund(refund_id=refund.id)
    summary = payment_summary(stage.payment_attempt_id)
    # Both payments are listed, and only the one that counts is in the totals.
    assert [item.is_duplicate for item in summary.payments] == [True, False]
    assert (summary.customer_paid_paise, summary.cash_refunded_paise) == (STAGE, 0)
    assert summary.status == "PAID"


def test_an_earlier_try_paid_while_the_retry_is_open_goes_back(world: M2World) -> None:
    stage = _unfunded_stage(world)
    first = _pay(world, stage, "first")
    _expire(first)
    second = _pay(world, stage, "second")
    event(first)

    assert not _is_funded(stage)
    assert Refund.objects.get().payment_attempt_id == first.id
    summary = payment_summary(stage.payment_attempt_id)
    assert [item.is_duplicate for item in summary.refunds] == [True]
    assert summary.customer_paid_paise == 0
    event(second)
    assert _is_funded(stage)
    assert Refund.objects.count() == 1


def test_a_payment_for_a_cancelled_stage_goes_back_once(world: M2World) -> None:
    stage = _unfunded_stage(world)
    attempt = _pay(world, stage, "cancelled")
    stage.refresh_from_db()
    stage.status = EngagementStage.Status.CANCELLED
    stage.cancelled_at = timezone.now()
    stage.cancellation_reason_code = "ENDED_EARLY"
    stage.save(update_fields=("status", "cancelled_at", "cancellation_reason_code"))

    event(attempt)
    event(attempt)

    assert not _is_funded(stage)
    refund = Refund.objects.get()
    assert refund.gateway_refund_paise == STAGE
    assert FinancialException.objects.filter(code="capture_not_applied").count() == 1


def test_one_order_paid_twice_returns_the_second_payment(world: M2World) -> None:
    stage = _unfunded_stage(world)
    attempt = _pay(world, stage, "twice")
    event(attempt, payment_id="fake_paid_one")
    for _ in range(2):
        event(attempt, payment_id="fake_paid_two")

    refund = Refund.objects.get()
    assert refund.payment_attempt is not None
    assert refund.payment_attempt.provider_payment_id == "fake_paid_two"
    assert refund.payment_attempt.duplicate_of_id == attempt.id
    attempt.refresh_from_db()
    assert attempt.provider_payment_id == "fake_paid_one"


@pytest.mark.parametrize(
    ("status", "resumes"),
    [
        ("PROVIDER_PENDING", True),
        ("CREATED", True),
        ("AUTHORIZED", True),
        ("CAPTURED", False),
        ("PARTIALLY_REFUNDED", False),
        ("REFUNDED", False),
        ("FAILED", False),
        ("EXPIRED", False),
    ],
)
def test_only_an_open_payment_is_carried_on(status: str, *, resumes: bool) -> None:
    assert can_resume(PaymentAttempt(status=status)) is resumes


# --- Crew booking fee ----------------------------------------------------------------------------


def _fee_payment(world: M2World, booking: object, key: str) -> PaymentAttempt:
    _fee, attempt = create_booking_fee_checkout(
        requirement_id=booking.requirement_id,  # type: ignore[attr-defined]
        actor=world.customer,
        idempotency_key=key,
    )
    attempt = create_provider_order(attempt_id=attempt.id)
    attempt.refresh_from_db()
    return attempt


def test_a_crew_fee_that_failed_is_paid_by_a_new_payment(world: M2World) -> None:
    booking = _held_booking(world, hold_expires_at=timezone.now() + timedelta(minutes=15))
    first = _fee_payment(world, booking, "fee-1")
    event(first, "failed")
    second = _fee_payment(world, booking, "fee-2")
    assert second.id != first.id
    event(second)
    event(first, payment_id="fake_fee_late")

    fee = BookingFee.objects.get()
    assert fee.status == BookingFee.Status.ACTIVE
    assert fee.payment_attempt_id == second.id
    assert Refund.objects.get().payment_attempt_id == first.id


# --- Money the bank pulled back ------------------------------------------------------------------


def _charged_fee(world: M2World, **funding: int) -> PaymentAttempt:
    booking = _held_booking(world, hold_expires_at=None)
    attempt = _paid(PaymentAttempt.Purpose.M2_BOOKING_FEE, 5_000, **funding)
    BookingFee.objects.create(
        booking=booking,
        requirement=booking.requirement,
        invitation_id=booking.accepted_invitation_id,
        rate_card=booking.rate_card,
        amount_paise=5_000,
        status=BookingFee.Status.ACTIVE,
        activated_at=timezone.now(),
        payment_attempt=attempt,
    )
    return attempt


def _chargeback(attempt: PaymentAttempt, amount: int) -> OperationsCase:
    return record_fee_chargeback(
        payment_attempt_id=attempt.id,
        amount_paise=amount,
        provider_reference="cb_1",
        reason_code="fraud",
    )


def test_a_chargeback_reported_twice_is_one_case_the_partner_reads_without_amounts(
    world: M2World,
) -> None:
    attempt = _charged_fee(world, coupon_discount_paise=1_000)

    case = _chargeback(attempt, 4_000)
    assert _chargeback(attempt, 4_000).id == case.id
    # Repeating it with another figure still finds the case instead of refusing.
    assert _chargeback(attempt, 9_999).id == case.id

    assert FinancialException.objects.get(kind="CHARGEBACK").context["amount_paise"] == 4_000
    shown = str(disputes.case_payload(case))
    assert "40" not in shown.replace(str(case.id), "").split("opened_at")[0]
    assert "4,000" not in shown


def test_a_bank_cannot_pull_back_more_than_was_paid_online(world: M2World) -> None:
    attempt = _charged_fee(world, coupon_discount_paise=1_000)
    with pytest.raises(RequirementTransitionError, match="₹40"):
        _chargeback(attempt, 4_001)


def test_money_already_returned_can_still_be_pulled_back(world: M2World) -> None:
    attempt = _charged_fee(world)
    refund = Refund.objects.create(
        payment_attempt=attempt,
        amount_paise=5_000,
        gateway_refund_paise=5_000,
        status=Refund.Status.SUCCEEDED,
        completed_at=timezone.now(),
        idempotency_key="returned",
    )
    assert refund.id
    _chargeback(attempt, 5_000)
    context = FinancialException.objects.get(kind="CHARGEBACK").context
    assert (context["amount_paise"], context["online_refunded_paise"]) == (5_000, 5_000)

"""A project's money goes back once for each thing that happened to it, however it was paid."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Any

import pytest
from django.db import close_old_connections
from django.utils import timezone

from apps.catalog.models import M2VariantConfiguration, ServiceVariant
from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services import submit_refund
from apps.commerce.services.payment_summary import payment_summary
from apps.loyalty.models import CoinGrant, CoinTransaction
from apps.requirements import amendments
from apps.requirements.access.settlement import (
    refund_share,
    return_unused_credit,
)
from apps.requirements.access.visit_plans import _create_shares
from apps.requirements.engagements.suspension import route_suspended_capability_engagements
from apps.requirements.models import (
    Engagement,
    EngagementStage,
    M2AccessPrice,
    QuoteUnlock,
    VisitPlan,
    VisitPlanShare,
)
from apps.requirements.selectors import agreed_totals_after
from tests.commerce.refund_support import hold_refunds
from tests.requirements.conftest import M2World, draft_requirement

pytestmark = pytest.mark.django_db(transaction=True)

STAGE = 100_000
A5 = ServiceVariant.BookingArchetype.A5_CUSTOM_PROJECT


@pytest.fixture(autouse=True)
def _refunds_wait(world: M2World, monkeypatch: pytest.MonkeyPatch) -> None:
    del world
    hold_refunds(monkeypatch)
    # The owner sets how long a change request stays open.
    M2VariantConfiguration.objects.update(amendment_response_hours=48)


def _paid(purpose: str, amount: int, **funding: int) -> PaymentAttempt:
    attempt = PaymentAttempt.objects.create(
        purpose=purpose,
        provider="fake",
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        amount_paise=amount,
        **funding,
    )
    attempt.provider_payment_id = f"fake_paid_{attempt.id.hex}"
    attempt.save(update_fields=("provider_payment_id",))
    return attempt


def _burn(world: M2World, attempt: PaymentAttempt, coins: int) -> None:
    """The coins that paid for `attempt`, spent from the customer's balance."""
    grant = CoinGrant.objects.create(
        customer=world.customer,
        coins_amount=coins,
        locked_coins=0,
        spendable_coins=0,
        burned_coins=coins,
        status=CoinGrant.Status.EXHAUSTED,
    )
    CoinTransaction.objects.create(
        customer=world.customer,
        kind=CoinTransaction.Kind.BURN,
        amount=-coins,
        grant=grant,
        payment_attempt=attempt,
    )


def _funded_stage(world: M2World, *, coupon: int = 0, coins: int = 0) -> EngagementStage:
    engagement = Engagement.objects.create(
        requirement=draft_requirement(world=world, archetype=A5),
        partner=world.vendor,
        customer=world.customer,
        archetype=A5,
        commercial_mode=Engagement.CommercialMode.MANAGED_PAYMENT_REQUIRED,
        status=Engagement.Status.ACTIVE,
        total_paise=STAGE,
        tax_basis="UNKNOWN",
        staged_total_paise=STAGE,
        funded_total_paise=STAGE,
    )
    attempt = _paid(
        PaymentAttempt.Purpose.M2_STAGE_FUNDING,
        STAGE,
        coupon_discount_paise=coupon,
        coins_burned=coins,
        coin_discount_paise=coins * 10,
    )
    if coins:
        _burn(world, attempt, coins)
    return EngagementStage.objects.create(
        engagement=engagement,
        position=1,
        label="Stage 1",
        amount_paise=STAGE,
        kind=EngagementStage.Kind.WORK,
        funding_state=EngagementStage.FundingState.FUNDED,
        funded_paise=STAGE,
        funded_at=timezone.now(),
        payment_attempt=attempt,
    )


def _reduce(world: M2World, stage: EngagementStage, amount: int) -> Any:
    link = amendments.propose_engagement_amendment(
        engagement_id=stage.engagement_id,
        actor=world.vendor.user,
        kind="CHANGE_ORDER",
        reason="Less work is needed.",
        lines=[amendments.AmendmentLineInput(label="Skip", quantity=1, amount_paise=-amount)],
        stage_id=stage.id,
    )
    amendments.accept_engagement_amendment(
        engagement_amendment_id=link.id, actor=world.customer, idempotency_key=f"accept-{link.id}"
    )
    return link


@pytest.mark.parametrize(("coupon", "coins"), [(0, 0), (20_000, 0), (0, 3_000), (20_000, 3_000)])
def test_two_equal_reductions_are_two_refunds(world: M2World, coupon: int, coins: int) -> None:
    stage = _funded_stage(world, coupon=coupon, coins=coins)

    links = [_reduce(world, stage, 10_000) for _ in range(2)]
    for link in links:  # Accepting again gives nothing more back.
        amendments.accept_engagement_amendment(
            engagement_amendment_id=link.id, actor=world.customer, idempotency_key="again"
        )

    stage.refresh_from_db()
    assert (stage.amount_paise, stage.refunded_amount_paise) == (80_000, 20_000)
    stage.engagement.refresh_from_db()
    assert stage.engagement.refunded_total_paise == 20_000
    refunds = list(Refund.objects.filter(payment_attempt=stage.payment_attempt))
    assert [refund.amount_paise for refund in refunds] == [10_000, 10_000]
    for refund in refunds:
        submit_refund(refund_id=refund.id)
    summary = payment_summary(stage.payment_attempt_id)
    assert summary.gross_refunded_paise == 20_000
    # A fifth of the stage went back, so a fifth of each way it was paid did.
    assert summary.coupon_refund_share_paise == coupon // 5
    assert summary.coins_returned == coins // 5
    assert summary.cash_refunded_paise == (STAGE - coupon - coins * 10) // 5


def test_each_change_shows_the_total_it_led_to(world: M2World) -> None:
    stage = _funded_stage(world)
    first, second = _reduce(world, stage, 10_000), _reduce(world, stage, 5_000)
    waiting = amendments.propose_engagement_amendment(
        engagement_id=stage.engagement_id,
        actor=world.vendor.user,
        kind="CHANGE_ORDER",
        reason="A little less again.",
        lines=[amendments.AmendmentLineInput(label="Skip", quantity=1, amount_paise=-2_500)],
        stage_id=stage.id,
    )
    for link in (first, second):
        link.refresh_from_db()

    totals = agreed_totals_after(engagement_id=stage.engagement_id, links=[first, second, waiting])

    assert totals == {first.id: 90_000, second.id: 85_000, waiting.id: 82_500}


def test_accepting_one_reduction_from_two_tabs_refunds_once(world: M2World) -> None:
    stage = _funded_stage(world)
    link = amendments.propose_engagement_amendment(
        engagement_id=stage.engagement_id,
        actor=world.vendor.user,
        kind="CHANGE_ORDER",
        reason="Less work is needed.",
        lines=[amendments.AmendmentLineInput(label="Skip", quantity=1, amount_paise=-10_000)],
        stage_id=stage.id,
    )

    def accept(_tab: int) -> None:
        close_old_connections()
        try:
            amendments.accept_engagement_amendment(
                engagement_amendment_id=link.id, actor=world.customer, idempotency_key="tabs"
            )
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(accept, range(2)))

    stage.refresh_from_db()
    assert (stage.amount_paise, stage.refunded_amount_paise) == (90_000, 10_000)
    assert Refund.objects.get().amount_paise == 10_000


def test_a_suspension_after_a_reduction_returns_only_the_rest(world: M2World) -> None:
    stage = _funded_stage(world)
    _reduce(world, stage, 10_000)

    for _ in range(2):
        route_suspended_capability_engagements(
            partner_id=world.vendor.id,
            variant_ids=[world.project_variant.id],
            reason_code="documents",
        )

    amounts = Refund.objects.order_by("created_at").values_list("amount_paise", flat=True)
    assert list(amounts) == [10_000, 90_000]


# --- Visit plans paid partly by an earlier unlock ------------------------------------------------


def _plan(
    world: M2World, *, price: int, credit: int, own: int, own_coupon: int = 0, size: int = 2
) -> VisitPlan:
    requirement = draft_requirement(world=world, archetype=A5)
    row = M2AccessPrice.objects.create(
        kind=M2AccessPrice.Kind.A5_VISIT_PLAN,
        plan_size=size,
        amount_paise=price,
        vendor_payout_basis_points=8_000,
        effective_from=timezone.localdate() - timedelta(days=1),
    )
    unlock = None
    if credit:
        unlock_price = M2AccessPrice.objects.create(
            kind=M2AccessPrice.Kind.A3_QUOTE_UNLOCK,
            amount_paise=credit,
            effective_from=timezone.localdate() - timedelta(days=1),
        )
        unlock = QuoteUnlock.objects.create(
            requirement=requirement,
            price=unlock_price,
            price_paise=credit,
            status=QuoteUnlock.Status.CONSUMED,
            activated_at=timezone.now(),
            consumed_at=timezone.now(),
            payment_attempt=_paid(PaymentAttempt.Purpose.M2_QUOTE_UNLOCK, credit),
        )
    plan = VisitPlan.objects.create(
        requirement=requirement,
        plan_size=size,
        price=row,
        price_paise=price,
        vendor_payout_basis_points=8_000,
        credit_paise=min(credit, price),
        credit_unlock=unlock,
        payment_attempt=(
            _paid(PaymentAttempt.Purpose.M2_VISIT_PLAN, own, coupon_discount_paise=own_coupon)
            if own
            else None
        ),
        status=VisitPlan.Status.ACTIVE,
        charged_at=timezone.now(),
    )
    _create_shares(plan)
    return plan


@pytest.mark.parametrize(
    ("credit", "own", "own_coupon"),
    [(0, 12_900, 0), (4_900, 8_000, 0), (4_900, 8_000, 1_000), (12_900, 0, 0)],
)
def test_every_share_goes_back_to_the_payments_that_paid_for_it(
    world: M2World, credit: int, own: int, own_coupon: int
) -> None:
    plan = _plan(world, price=12_900, credit=credit, own=own, own_coupon=own_coupon)

    for share in VisitPlanShare.objects.filter(plan=plan):
        refund_share(share_id=share.id, reason_code="nobody_found")
        refund_share(share_id=share.id, reason_code="nobody_found")

    unlock = plan.credit_unlock
    payments = [plan.payment_attempt_id, unlock.payment_attempt_id if unlock else None]
    for refund in Refund.objects.all():
        submit_refund(refund_id=refund.id)
    summary = payment_summary(*payments)
    assert summary.status == "REFUNDED"
    assert summary.gross_refunded_paise == 12_900
    assert summary.cash_refunded_paise == 12_900 - own_coupon
    for attempt_id, amount in zip(payments, (own, credit), strict=True):
        if attempt_id is not None:
            assert payment_summary(attempt_id).gross_refunded_paise == amount


def test_credit_the_plan_did_not_need_goes_back_once(world: M2World) -> None:
    plan = _plan(world, price=9_900, credit=15_000, own=0, size=1)
    return_unused_credit(plan)
    return_unused_credit(plan)
    refund = Refund.objects.get()
    assert refund.amount_paise == 5_100
    refund_share(share_id=plan.shares.get().id, reason_code="nobody_found")
    assert sum(Refund.objects.values_list("amount_paise", flat=True)) == 15_000

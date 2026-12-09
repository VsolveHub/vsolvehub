""" "Your V Coins are ready": one in-app notice (which also pushes) when a grant becomes usable.

Queued through the outbox in the same transaction as the unlock, from every way a grant an earn
rule made becomes spendable: right away, after the waiting period, or after enough completions.
"""

import uuid
from datetime import timedelta

import pytest
from django.db import transaction
from django.utils import timezone

from apps.foundation.models import OutboxEvent
from apps.identity.models import User
from apps.loyalty.models import CoinGrant, CoinGrantRule
from apps.loyalty.services.coins import (
    grant_coins,
    release_due_coin_grants,
    unlock_coins_for_customer,
)
from apps.loyalty.services.notifications import notify_coins_ready
from apps.notifications.models import NotificationIntent
from apps.notifications.templates_registry import render_notification

pytestmark = pytest.mark.django_db(transaction=True)


def _user(suffix: str) -> User:
    return User.objects.create_user(phone_number=f"+9197657{suffix.zfill(5)}")


def _pending(customer: User, *, coins: int = 50, rule: CoinGrantRule | None = None) -> CoinGrant:
    return CoinGrant.objects.create(
        customer=customer,
        rule=rule,
        coins_amount=coins,
        locked_coins=coins,
        spendable_coins=0,
        status=CoinGrant.Status.PENDING,
        source_type=CoinGrant.SourceType.BOOKING,
        source_id=uuid.uuid4(),
        available_at=timezone.now() - timedelta(minutes=1),
    )


def _notices(customer: User) -> list[NotificationIntent]:
    return list(
        NotificationIntent.objects.filter(recipient=customer, template_code="customer_coins_ready")
    )


def _event(grant: CoinGrant) -> OutboxEvent:
    return OutboxEvent.objects.get(
        event_type="loyalty.coins_ready", idempotency_key=f"coins-ready:{grant.id}"
    )


def test_usable_coins_send_one_customer_notice_that_opens_the_coins() -> None:
    customer = _user("1")
    grant = _pending(customer, coins=50)

    assert release_due_coin_grants() == 1

    [notice] = _notices(customer)
    assert notice.channel == NotificationIntent.Channel.IN_APP
    assert notice.audience == NotificationIntent.Audience.CUSTOMER
    assert notice.context == {"coins": 50, "target_kind": "COINS", "target_id": str(grant.id)}
    assert notice.idempotency_key == f"coins-ready:{grant.id}"
    rendered = render_notification(template_code=notice.template_code, context=notice.context)
    assert rendered.title == "Your V Coins are ready"
    assert rendered.body == "50 V Coins are ready to use on your next booking."


def test_running_the_task_again_sends_no_second_notice() -> None:
    customer = _user("2")
    grant = _pending(customer)

    release_due_coin_grants()
    release_due_coin_grants()
    # Even the outbox delivering the same event twice gives the same row.
    notify_coins_ready(_event(grant))

    assert OutboxEvent.objects.filter(event_type="loyalty.coins_ready").count() == 1
    assert len(_notices(customer)) == 1


def test_coins_still_locked_after_the_wait_send_nothing() -> None:
    customer = _user("3")
    rule = CoinGrantRule.objects.create(name="Second booking unlocks", completions_required=2)
    grant = _pending(customer, rule=rule)

    release_due_coin_grants()

    grant.refresh_from_db()
    assert grant.status == CoinGrant.Status.PROMISED
    assert _notices(customer) == []


def test_nothing_is_sent_before_the_waiting_period_ends() -> None:
    customer = _user("4")
    grant = _pending(customer)
    grant.available_at = timezone.now() + timedelta(days=3)
    grant.save(update_fields=("available_at",))

    assert release_due_coin_grants() == 0
    assert _notices(customer) == []


def test_a_notice_that_fails_never_undoes_the_unlock_and_is_kept_for_a_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    first = _pending(_user("5"))
    second = _pending(_user("6"))

    def broken(*_args: object) -> None:
        raise RuntimeError("notice store down")

    monkeypatch.setattr("apps.loyalty.handlers.notify_coins_ready", broken)

    assert release_due_coin_grants() == 2

    first.refresh_from_db()
    second.refresh_from_db()
    assert first.status == second.status == CoinGrant.Status.UNLOCKED
    # Not lost: the outbox keeps each event unpublished, and its recovery sweep sends it again.
    assert _event(first).published_at is None
    assert _event(second).published_at is None


def test_coins_unlocked_by_a_later_completion_send_the_notice() -> None:
    customer = _user("7")
    rule = CoinGrantRule.objects.create(name="Second booking unlocks", completions_required=2)
    grant = _pending(customer, rule=rule)
    release_due_coin_grants()
    assert _notices(customer) == []

    with transaction.atomic():
        unlock_coins_for_customer(customer=customer, completion_count=2)

    grant.refresh_from_db()
    assert grant.status == CoinGrant.Status.UNLOCKED
    [notice] = _notices(customer)
    assert notice.context["target_id"] == str(grant.id)


def test_coins_usable_at_once_send_the_notice() -> None:
    customer = _user("8")
    CoinGrantRule.objects.create(
        name="Welcome", coins_amount=25, grant_trigger=CoinGrantRule.GrantTrigger.SIGNUP
    )

    with transaction.atomic():
        [grant] = grant_coins(customer=customer, trigger=CoinGrantRule.GrantTrigger.SIGNUP)

    assert grant.status == CoinGrant.Status.UNLOCKED
    [notice] = _notices(customer)
    assert notice.context["coins"] == 25

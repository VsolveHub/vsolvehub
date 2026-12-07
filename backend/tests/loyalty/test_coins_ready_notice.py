""" "Your V Coins are ready": one in-app notice (which also pushes) when a grant becomes usable."""

import uuid
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.identity.models import User
from apps.loyalty.models import CoinGrant, CoinGrantRule
from apps.loyalty.services.coins import release_due_coin_grants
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
    # Even a direct repeat of the same grant's notice is the same row.
    notify_coins_ready(grant, 50)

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


def test_a_notice_that_fails_never_undoes_the_unlock_or_stops_the_sweep(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    first = _pending(_user("5"))
    second = _pending(_user("6"))

    def broken(*_args: object) -> None:
        raise RuntimeError("notice store down")

    monkeypatch.setattr("apps.loyalty.services.coins.notify_coins_ready", broken)

    assert release_due_coin_grants() == 2

    first.refresh_from_db()
    second.refresh_from_db()
    assert first.status == second.status == CoinGrant.Status.UNLOCKED

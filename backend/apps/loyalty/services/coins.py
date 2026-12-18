"""V Coins loyalty services and burn math (ADR-0010)."""

import secrets
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.foundation.services import enqueue_outbox_event
from apps.identity.models import User
from apps.loyalty.models import (
    CoinBurnPolicy,
    CoinEarnTier,
    CoinGrant,
    CoinGrantRule,
    CoinTransaction,
    CustomerCompletion,
    LoyaltySettings,
)


class InsufficientCoinsError(Exception):
    """Raised when an attempted burn exceeds spendable coins."""


def get_loyalty_settings() -> LoyaltySettings:
    """The single Operations settings row. Created with model defaults on first read."""
    row, _created = LoyaltySettings.objects.get_or_create(id=LoyaltySettings.SINGLETON_ID)
    return row


def get_active_burn_policy() -> CoinBurnPolicy:
    """Retrieve the active coin burn policy or fallback default."""
    policy = CoinBurnPolicy.objects.filter(is_active=True).order_by("-effective_from").first()
    if policy is None:
        policy = CoinBurnPolicy.objects.create(
            max_burn_percent=20,
            coin_value_paise=10,  # 1 coin = 10 paise (₹0.10)
            is_active=True,
        )
    return policy


def get_customer_coin_balances(user: User) -> dict[str, Any]:
    """Return customer coin buckets: spendable, promised, locked, expiring_soon."""
    now = timezone.now()
    soon = now + timedelta(days=30)

    spendable = (
        CoinGrant.objects.filter(
            customer=user,
            status=CoinGrant.Status.UNLOCKED,
        ).aggregate(total=Sum("spendable_coins"))["total"]
        or 0
    )

    locked = (
        CoinGrant.objects.filter(
            customer=user,
            status=CoinGrant.Status.PROMISED,
        ).aggregate(total=Sum("locked_coins"))["total"]
        or 0
    )

    expiring_soon = (
        CoinGrant.objects.filter(
            customer=user,
            status=CoinGrant.Status.UNLOCKED,
            expires_at__isnull=False,
            expires_at__lte=soon,
            expires_at__gt=now,
        ).aggregate(total=Sum("spendable_coins"))["total"]
        or 0
    )

    pending_rows = CoinGrant.objects.filter(customer=user, status=CoinGrant.Status.PENDING)
    pending = pending_rows.aggregate(total=Sum("locked_coins"))["total"] or 0
    next_pending = (
        pending_rows.exclude(available_at__isnull=True)
        .order_by("available_at")
        .values_list("available_at", flat=True)
        .first()
    )
    next_pending_coins = 0
    if next_pending is not None:
        next_pending_coins = (
            pending_rows.filter(available_at=next_pending).aggregate(total=Sum("locked_coins"))[
                "total"
            ]
            or 0
        )

    return {
        "spendable_coins": spendable,
        "promised_coins": locked,
        "locked_coins": locked,
        "pending_coins": pending,
        "next_pending_available_at": next_pending,
        "next_pending_coins": next_pending_coins,
        "expiring_soon_coins": expiring_soon,
    }


def calculate_coin_burn(
    *,
    order_payable_paise: int,
    requested_coins: int,
    spendable_coins: int,
) -> dict[str, int]:
    """Calculate server-authoritative burn amount and discount."""
    policy = get_active_burn_policy()

    # Server math per §2.1
    max_burn_paise = order_payable_paise * policy.max_burn_percent // 100
    max_burn_coins = max_burn_paise // policy.coin_value_paise if policy.coin_value_paise > 0 else 0

    applied_coins = max(0, min(requested_coins, spendable_coins, max_burn_coins))
    discount_paise = applied_coins * policy.coin_value_paise
    discount_paise = min(discount_paise, order_payable_paise)
    remaining_paise = max(0, order_payable_paise - discount_paise)

    return {
        "order_payable_paise": order_payable_paise,
        "spendable_coins": spendable_coins,
        "max_burn_paise": max_burn_paise,
        "max_burn_coins": max_burn_coins,
        "applied_burn_coins": applied_coins,
        "discount_paise": discount_paise,
        "remaining_payable_paise": remaining_paise,
    }


def _check_eligibility(
    user: User,
    rule: CoinGrantRule,
    *,
    source_type: str = "",
    source_id: UUID | None = None,
) -> bool:
    """Evaluate whether user qualifies under rule customer_eligibility.

    Judged on the customer's history *before* the completion that is granting: by the time a
    booking's coins are granted its own `CustomerCompletion` row already exists, and counting it
    made "new customer" rules never fire, "existing customer" rules fire on the first booking,
    and "reactivated" rules never fire.
    """
    if rule.customer_eligibility == CoinGrantRule.CustomerEligibility.ALL_CUSTOMERS:
        return True

    history = CustomerCompletion.objects.filter(customer=user)
    if source_id is not None:
        history = history.exclude(source_type=source_type, source_id=source_id)
    completion_count = history.count()

    if rule.customer_eligibility == CoinGrantRule.CustomerEligibility.NEW_CUSTOMER:
        return completion_count == 0

    if rule.customer_eligibility == CoinGrantRule.CustomerEligibility.EXISTING_CUSTOMER:
        return completion_count >= 1

    if rule.customer_eligibility == CoinGrantRule.CustomerEligibility.REACTIVATED_CUSTOMER:
        last_completion = history.order_by("-completed_at").first()
        if last_completion is None:
            return False
        cutoff = timezone.now() - timedelta(days=rule.reactivation_inactive_days)
        return last_completion.completed_at < cutoff

    return True


def _earning_rules(trigger: str, source_type: str) -> list[CoinGrantRule]:
    """The rules that can pay for this trigger, newest first.

    A rule past its end date stops earning: its coins would be born already expired. Booking
    coins come from one rule, the newest one on, and only for home-service visits.
    """
    rules = CoinGrantRule.objects.filter(is_active=True, grant_trigger=trigger).exclude(
        expires_at__lte=timezone.now()
    )
    if trigger != CoinGrantRule.GrantTrigger.BOOKING_COMPLETED:
        return list(rules)
    if source_type != CoinGrant.SourceType.BOOKING:
        return []
    return list(rules.order_by("-created_at")[:1])


def _rule_coins(
    rule: CoinGrantRule, *, order_payable_paise: int | None, sequence_n: int | None
) -> int:
    """How many coins `rule` gives: its flat amount, or the matching band's (random in a range)."""
    if rule.earn_mode == CoinGrantRule.EarnMode.FLAT:
        return rule.coins_amount
    tier: CoinEarnTier | None = None
    if (
        rule.earn_mode == CoinGrantRule.EarnMode.TIERED_ORDER_VALUE
        and order_payable_paise is not None
    ):
        tier = (
            rule.tiers.filter(
                Q(min_order_paise__isnull=True) | Q(min_order_paise__lte=order_payable_paise),
                Q(max_order_paise__isnull=True) | Q(max_order_paise__gte=order_payable_paise),
            )
            .order_by("-sort_order")
            .first()
        )
    elif (
        rule.earn_mode == CoinGrantRule.EarnMode.TIERED_BOOKING_SEQUENCE and sequence_n is not None
    ):
        tier = (
            rule.tiers.filter(
                Q(min_booking_sequence__isnull=True) | Q(min_booking_sequence__lte=sequence_n),
                Q(max_booking_sequence__isnull=True) | Q(max_booking_sequence__gte=sequence_n),
            )
            .order_by("-sort_order")
            .first()
        )
    return 0 if tier is None else _tier_coins(tier)


@transaction.atomic
def keep_one_booking_rule_on(rule: CoinGrantRule) -> list[str]:
    """Booking coins come from one rule at a time: switching `rule` on switches every other
    booking rule off, the way a new coin value replaces the old one. Returns their names.
    """
    if not rule.is_active or rule.grant_trigger != CoinGrantRule.GrantTrigger.BOOKING_COMPLETED:
        return []
    others = CoinGrantRule.objects.select_for_update().filter(
        is_active=True, grant_trigger=CoinGrantRule.GrantTrigger.BOOKING_COMPLETED
    )
    names = [other.name for other in others.exclude(id=rule.id)]
    others.exclude(id=rule.id).update(is_active=False)
    return names


def _tier_coins(tier: CoinEarnTier) -> int:
    """The band's coins: exactly `coins_amount`, or a random whole number up to the band's most."""
    if tier.max_coins_amount is None or tier.max_coins_amount <= tier.coins_amount:
        return tier.coins_amount
    return random_coins(tier.coins_amount, tier.max_coins_amount)


def random_coins(low: int, high: int) -> int:
    """A random whole number from `low` to `high`, both included. Not predictable from outside."""
    return low + secrets.randbelow(high - low + 1)


def queue_coins_ready_notice(grant: CoinGrant, coins: int) -> None:
    """Queue "Your V Coins are ready" for a grant that just became spendable.

    Called inside the transaction that unlocks the grant: the outbox row commits with the unlock
    (or not at all), and the outbox delivers it after commit and retries it if sending fails. One
    per grant, however often this runs. Used for every grant an earn rule unlocks: right away,
    after the waiting period, or after enough completions.
    """
    enqueue_outbox_event(
        aggregate_type="coin_grant",
        aggregate_id=grant.id,
        event_type="loyalty.coins_ready",
        idempotency_key=f"coins-ready:{grant.id}",
        payload={"grant_id": str(grant.id), "customer_id": str(grant.customer_id), "coins": coins},
    )


@transaction.atomic
def grant_coins(
    *,
    customer: User,
    trigger: str,
    order_payable_paise: int | None = None,
    sequence_n: int | None = None,
    source_type: str = "",
    source_id: UUID | None = None,
    hold_until: datetime | None = None,
) -> list[CoinGrant]:
    """Evaluate rules and grant coins to customer for a specific trigger.

    `hold_until` in the future creates the grant PENDING: the customer sees the coins, but they
    only become usable when `release_due_coin_grants` runs after that time.

    Booking coins (owner decision, 9 December 2026) come from ONE rule, the newest one on, and
    only for home-service visits (`source_type` BOOKING), the only bookings coins can be spent
    on. `order_payable_paise` is then that visit's own price, and a band with a coin range gives
    a random whole number within it.
    """
    grants = []

    for rule in _earning_rules(trigger, source_type):
        if not _check_eligibility(customer, rule, source_type=source_type, source_id=source_id):
            continue

        amount = _rule_coins(rule, order_payable_paise=order_payable_paise, sequence_n=sequence_n)
        if amount <= 0:
            continue

        # Pending (waiting period), promised (locked) or spendable
        available_at = None
        if hold_until is not None and hold_until > timezone.now():
            status = CoinGrant.Status.PENDING
            locked = amount
            spendable = 0
            available_at = hold_until
        elif rule.completions_required == 0:
            status = CoinGrant.Status.UNLOCKED
            locked = 0
            spendable = amount
        else:
            status = CoinGrant.Status.PROMISED
            locked = amount
            spendable = 0

        grant = CoinGrant.objects.create(
            customer=customer,
            rule=rule,
            coins_amount=amount,
            locked_coins=locked,
            spendable_coins=spendable,
            expires_at=rule.expires_at,
            status=status,
            source_type=source_type,
            source_id=source_id,
            available_at=available_at,
        )
        CoinTransaction.objects.create(
            customer=customer,
            grant=grant,
            amount=amount,
            kind=CoinTransaction.Kind.EARN_PROMISE,
            status=CoinTransaction.Status.CAPTURED,
            notes=f"Granted via rule: {rule.name}",
        )
        if status == CoinGrant.Status.UNLOCKED:
            queue_coins_ready_notice(grant, amount)
        grants.append(grant)

    return grants


@transaction.atomic
def grant_configured_coins(
    *,
    customer: User,
    coins_amount: int,
    notes: str,
    source_type: str = "",
    source_id: UUID | None = None,
    kind: str = CoinTransaction.Kind.EARN_PROMISE,
) -> CoinGrant | None:
    """Credit a specific coin amount into the spendable ledger. Zero is a no-op."""
    if coins_amount <= 0:
        return None
    grant = CoinGrant.objects.create(
        customer=customer,
        rule=None,
        coins_amount=coins_amount,
        locked_coins=0,
        spendable_coins=coins_amount,
        status=CoinGrant.Status.UNLOCKED,
        source_type=source_type,
        source_id=source_id,
    )
    CoinTransaction.objects.create(
        customer=customer,
        grant=grant,
        amount=coins_amount,
        kind=kind,
        status=CoinTransaction.Status.CAPTURED,
        notes=notes,
    )
    return grant


@transaction.atomic
def unlock_coins_for_customer(*, customer: User, completion_count: int) -> list[CoinGrant]:
    """Unlock promised coin grants whose required completion threshold has been met."""
    grants = CoinGrant.objects.select_for_update().filter(
        customer=customer,
        status=CoinGrant.Status.PROMISED,
        rule__completions_required__lte=completion_count,
    )
    unlocked = []
    for grant in grants:
        amount = grant.locked_coins
        grant.spendable_coins += amount
        grant.locked_coins = 0
        grant.status = CoinGrant.Status.UNLOCKED
        grant.save(update_fields=("spendable_coins", "locked_coins", "status"))

        CoinTransaction.objects.create(
            customer=customer,
            grant=grant,
            amount=amount,
            kind=CoinTransaction.Kind.UNLOCK,
            status=CoinTransaction.Status.CAPTURED,
            notes=f"Unlocked after {completion_count} completion(s)",
        )
        queue_coins_ready_notice(grant, amount)
        unlocked.append(grant)

    return unlocked


@transaction.atomic
def reserve_coins(
    *,
    customer: User,
    coins_amount: int,
    payment_attempt: PaymentAttempt | None = None,
) -> list[CoinTransaction]:
    """Reserve spendable coins for checkout using FIFO by earliest expiry."""
    if coins_amount <= 0:
        return []

    grants = list(
        CoinGrant.objects.select_for_update()
        .filter(
            customer=customer,
            status=CoinGrant.Status.UNLOCKED,
            spendable_coins__gt=0,
        )
        .order_by(F("expires_at").asc(nulls_last=True), "created_at")
    )

    total_available = sum(g.spendable_coins for g in grants)
    if total_available < coins_amount:
        raise InsufficientCoinsError(
            f"Requested {coins_amount} coins exceeds available spendable {total_available}."
        )

    remaining = coins_amount
    txns = []

    for grant in grants:
        if remaining <= 0:
            break
        to_reserve = min(remaining, grant.spendable_coins)
        grant.spendable_coins -= to_reserve
        grant.save(update_fields=("spendable_coins",))

        txn = CoinTransaction.objects.create(
            customer=customer,
            grant=grant,
            amount=-to_reserve,
            kind=CoinTransaction.Kind.RESERVE,
            status=CoinTransaction.Status.RESERVED,
            payment_attempt=payment_attempt,
            notes="Checkout coins reservation",
        )
        txns.append(txn)
        remaining -= to_reserve

    return txns


@transaction.atomic
def capture_coins(*, payment_attempt_id: UUID) -> None:
    """Burn the reserved coins upon successful checkout capture."""
    txns = CoinTransaction.objects.select_for_update().filter(
        payment_attempt_id=payment_attempt_id,
        kind=CoinTransaction.Kind.RESERVE,
        status=CoinTransaction.Status.RESERVED,
    )
    for txn in txns:
        txn.kind = CoinTransaction.Kind.BURN
        txn.status = CoinTransaction.Status.CAPTURED
        txn.save(update_fields=("kind", "status"))

        if txn.grant:
            if txn.grant_id is None:
                continue
            grant = CoinGrant.objects.select_for_update().get(id=txn.grant_id)
            grant.burned_coins += abs(txn.amount)
            if grant.spendable_coins == 0 and grant.locked_coins == 0:
                grant.status = CoinGrant.Status.EXHAUSTED
            grant.save(update_fields=("burned_coins", "status"))


@transaction.atomic
def return_coins(*, payment_attempt_id: UUID, coins: int) -> int:
    """Give back coins burned on a refunded payment. Returns how many were given back.

    They return to the grants they came from, the one that expires last first, and keep that
    grant's expiry date. Coins of a grant that has expired since, or that was taken back, are
    not returned.
    """
    if coins <= 0:
        return 0
    moves = CoinTransaction.objects.filter(
        payment_attempt_id=payment_attempt_id,
        kind__in=(CoinTransaction.Kind.BURN, CoinTransaction.Kind.RETURN),
        grant__isnull=False,
    )
    #: Coins of each grant still burned on this payment (burns are negative, returns positive).
    burned = {
        row["grant_id"]: -row["total"]
        for row in moves.order_by().values("grant_id").annotate(total=Sum("amount"))
    }
    now = timezone.now()
    remaining = coins
    returned = 0
    for grant in (
        CoinGrant.objects.select_for_update()
        .filter(id__in=burned)
        .order_by(F("expires_at").desc(nulls_first=True), "-created_at")
    ):
        take = min(remaining, burned[grant.id])
        if take <= 0:
            continue
        remaining -= take
        if grant.expires_at is not None and grant.expires_at <= now:
            continue
        if grant.status not in (CoinGrant.Status.UNLOCKED, CoinGrant.Status.EXHAUSTED):
            continue
        grant.spendable_coins += take
        grant.burned_coins -= take
        grant.status = CoinGrant.Status.UNLOCKED
        grant.save(update_fields=("spendable_coins", "burned_coins", "status"))
        CoinTransaction.objects.create(
            customer_id=grant.customer_id,
            grant=grant,
            amount=take,
            kind=CoinTransaction.Kind.RETURN,
            status=CoinTransaction.Status.CAPTURED,
            payment_attempt_id=payment_attempt_id,
            notes="Returned with a refund",
        )
        returned += take
    return returned


@transaction.atomic
def expire_due_coin_grants() -> int:
    """Expire unlocked spendable coins whose grant has passed `expires_at` (FIFO by grant)."""
    now = timezone.now()
    grant_ids = list(
        CoinGrant.objects.filter(
            status=CoinGrant.Status.UNLOCKED,
            expires_at__isnull=False,
            expires_at__lte=now,
            spendable_coins__gt=0,
        ).values_list("id", flat=True)[:500]
    )
    expired = 0
    for grant_id in grant_ids:
        with transaction.atomic():
            grant = CoinGrant.objects.select_for_update().get(id=grant_id)
            if (
                grant.status != CoinGrant.Status.UNLOCKED
                or grant.expires_at is None
                or grant.expires_at > timezone.now()
                or grant.spendable_coins <= 0
            ):
                continue
            amount = grant.spendable_coins
            grant.expired_coins += amount
            grant.spendable_coins = 0
            if grant.locked_coins == 0:
                grant.status = CoinGrant.Status.EXPIRED
            grant.save(update_fields=("expired_coins", "spendable_coins", "status"))
            CoinTransaction.objects.create(
                customer=grant.customer,
                grant=grant,
                amount=-amount,
                kind=CoinTransaction.Kind.EXPIRE,
                status=CoinTransaction.Status.CAPTURED,
                notes="Expired unused coins",
            )
            expired += 1
    return expired


@transaction.atomic
def release_coins(*, payment_attempt_id: UUID) -> None:
    """Release reserved coins back to spendable on checkout failure or expiry."""
    txns = CoinTransaction.objects.select_for_update().filter(
        payment_attempt_id=payment_attempt_id,
        kind=CoinTransaction.Kind.RESERVE,
        status=CoinTransaction.Status.RESERVED,
    )
    for txn in txns:
        txn.status = CoinTransaction.Status.RELEASED
        txn.save(update_fields=("status",))

        if txn.grant_id is not None:
            grant = CoinGrant.objects.select_for_update().get(id=txn.grant_id)
            released = abs(txn.amount)
            now = timezone.now()
            if grant.expires_at is not None and grant.expires_at <= now:
                grant.expired_coins += released
                if grant.spendable_coins == 0 and grant.locked_coins == 0:
                    grant.status = CoinGrant.Status.EXPIRED
                grant.save(update_fields=("expired_coins", "status"))
                CoinTransaction.objects.create(
                    customer=txn.customer,
                    grant=grant,
                    amount=-released,
                    kind=CoinTransaction.Kind.EXPIRE,
                    status=CoinTransaction.Status.CAPTURED,
                    notes="Reserved coins expired before capture",
                )
            else:
                grant.spendable_coins += released
                grant.save(update_fields=("spendable_coins",))


def release_due_coin_grants(*, now: datetime | None = None) -> int:
    """Move PENDING grants whose waiting period is over to PROMISED or UNLOCKED.

    A grant whose rule still needs more completions becomes PROMISED and is unlocked by the
    normal completion path; every other grant becomes spendable.
    """
    moment = now or timezone.now()
    grant_ids = list(
        CoinGrant.objects.filter(
            status=CoinGrant.Status.PENDING,
            available_at__lte=moment,
        ).values_list("id", flat=True)[:500]
    )
    released = 0
    for grant_id in grant_ids:
        with transaction.atomic():
            grant = (
                CoinGrant.objects.select_for_update(of=("self",))
                .select_related("rule")
                .get(id=grant_id)
            )
            if grant.status != CoinGrant.Status.PENDING:
                continue
            required = grant.rule.completions_required if grant.rule else 0
            completions = CustomerCompletion.objects.filter(customer_id=grant.customer_id).count()
            grant.available_at = None
            if completions < required:
                grant.status = CoinGrant.Status.PROMISED
                grant.save(update_fields=("status", "available_at"))
                continue
            amount = grant.locked_coins
            grant.spendable_coins += amount
            grant.locked_coins = 0
            grant.status = CoinGrant.Status.UNLOCKED
            grant.save(update_fields=("spendable_coins", "locked_coins", "status", "available_at"))
            CoinTransaction.objects.create(
                customer_id=grant.customer_id,
                grant=grant,
                amount=amount,
                kind=CoinTransaction.Kind.UNLOCK,
                status=CoinTransaction.Status.CAPTURED,
                notes="Waiting period over",
            )
            queue_coins_ready_notice(grant, amount)
            released += 1
    return released


@transaction.atomic
def cancel_pending_grants_for_source(*, source_type: str, source_id: UUID, reason: str) -> int:
    """Cancel coins still in their waiting period because their booking was refunded."""
    grants = CoinGrant.objects.select_for_update().filter(
        source_type=source_type,
        source_id=source_id,
        status=CoinGrant.Status.PENDING,
    )
    cancelled = 0
    for grant in grants:
        amount = grant.locked_coins
        grant.locked_coins = 0
        grant.available_at = None
        grant.status = CoinGrant.Status.CANCELLED
        grant.save(update_fields=("locked_coins", "available_at", "status"))
        CoinTransaction.objects.create(
            customer_id=grant.customer_id,
            grant=grant,
            amount=-amount,
            kind=CoinTransaction.Kind.CANCEL,
            status=CoinTransaction.Status.CAPTURED,
            notes=reason[:240],
        )
        cancelled += 1
    return cancelled


@transaction.atomic
def reverse_coin_grant(*, grant: CoinGrant, reason: str) -> tuple[int, int]:
    """Take back what is left of a grant. Returns `(coins_taken_back, coins_already_used)`.

    Coins already burned at checkout cannot be recovered; that shortfall is reported and
    written into the ledger note so support can see it.
    """
    locked = CoinGrant.objects.select_for_update().get(id=grant.id)
    if locked.status in (CoinGrant.Status.REVERSED, CoinGrant.Status.CANCELLED):
        return 0, 0
    taken = locked.spendable_coins + locked.locked_coins
    used = max(0, locked.coins_amount - taken - locked.expired_coins)
    locked.spendable_coins = 0
    locked.locked_coins = 0
    locked.available_at = None
    locked.status = CoinGrant.Status.REVERSED
    locked.save(update_fields=("spendable_coins", "locked_coins", "available_at", "status"))
    note = reason if used == 0 else f"{reason} ({used} coins were already used)"
    CoinTransaction.objects.create(
        customer_id=locked.customer_id,
        grant=locked,
        amount=-taken,
        kind=CoinTransaction.Kind.REVERSE,
        status=CoinTransaction.Status.CAPTURED,
        notes=note[:240],
    )
    return taken, used


@transaction.atomic
def adjust_coins(*, customer: User, amount: int, reason: str) -> int:
    """Operations add or deduct coins with a reason. Deductions take spendable coins only.

    Returns the number of coins actually moved (a deduction stops at the spendable balance).
    """
    if not reason.strip():
        raise ValueError("An adjustment reason is required.")
    if amount == 0:
        raise ValueError("An adjustment amount must be non-zero.")
    if amount > 0:
        grant_configured_coins(
            customer=customer,
            coins_amount=amount,
            notes=reason[:240],
            source_type=CoinGrant.SourceType.MANUAL_OPS,
            kind=CoinTransaction.Kind.ADJUSTMENT,
        )
        return amount

    grants = list(
        CoinGrant.objects.select_for_update()
        .filter(customer=customer, status=CoinGrant.Status.UNLOCKED, spendable_coins__gt=0)
        .order_by(F("expires_at").asc(nulls_last=True), "created_at")
    )
    available = sum(g.spendable_coins for g in grants)
    wanted = abs(amount)
    if available < wanted:
        raise InsufficientCoinsError(
            f"The customer has {available} spendable coins; cannot deduct {wanted}."
        )
    remaining = wanted
    for grant in grants:
        if remaining <= 0:
            break
        take = min(remaining, grant.spendable_coins)
        grant.spendable_coins -= take
        if grant.spendable_coins == 0 and grant.locked_coins == 0:
            grant.status = CoinGrant.Status.EXHAUSTED
        grant.save(update_fields=("spendable_coins", "status"))
        CoinTransaction.objects.create(
            customer=customer,
            grant=grant,
            amount=-take,
            kind=CoinTransaction.Kind.ADJUSTMENT,
            status=CoinTransaction.Status.CAPTURED,
            notes=reason[:240],
        )
        remaining -= take
    return -wanted

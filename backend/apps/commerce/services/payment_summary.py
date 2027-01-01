"""What a customer was billed, paid and got back. The only place these numbers are put together.

Every screen, receipt, message and report that shows a payment reads this. It reads immutable
records only: the captured `PaymentAttempt`, the coupon snapshot taken when it was used, and the
`Refund` rows. A quote, a checkout or money that is still waiting never counts as paid.

    bill = coupon + V Coins + wallet + online
    customer paid = bill - coupon

A payment that repeats another one (`duplicate_of`) is listed with its refund, so the customer can
see the money come and go, but it is left out of every total.
"""

from collections import defaultdict
from collections.abc import Collection, Hashable, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from django.db import models

from apps.commerce.models import PaymentAttempt, Refund
from apps.loyalty.models import CouponUse

from .base import PAYMENT_FINAL_STATES, UNFUNDED_CAPTURE_CODE
from .loyalty_funding import funding_held
from .refund_requests import REFUND_IN_FLIGHT_STATES

#: Payments the customer can still finish.
OPEN_PAYMENT_STATES = (
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.AUTHORIZED,
)

_P = PaymentAttempt.Purpose

#: What each payment was for, in the customer's words.
PAYMENT_LABELS: dict[str, str] = {
    _P.BOOKING_GROUP: "Booking",
    _P.SCOPE_AMENDMENT_REVISION: "Additional work",
    _P.M2_QUOTE_UNLOCK: "Quote unlock",
    _P.M2_VISIT_PLAN: "Visit plan",
    _P.M2_SITE_VISIT_FEE: "Site visit",
    _P.M2_STAGE_FUNDING: "Stage payment",
    _P.M2_MATERIAL_ADVANCE: "Material advance",
    _P.M2_SCOPE_AMENDMENT: "Additional work",
    _P.M2_BOOKING_FEE: "Booking fee",
    _P.A10_VENDOR_SUBSCRIPTION: "Subscription",
    _P.A10_PREMIUM_LISTING: "Premium listing",
    _P.WALLET_TOP_UP: "Wallet top-up",
    _P.A7_RENTAL_DEPOSIT: "Security deposit",
    _P.A7_RENTAL_BOOKING: "Rental",
    _P.A7_RENTAL_CHARGE: "Rental charges",
    _P.A7_RENTAL_EXTENSION: "Rental extension",
    _P.SHARED_TRIP: "Shared trip",
    _P.A9_STAY_RESERVATION: "Stay",
    _P.A9_STAY_SUBSCRIPTION: "Subscription",
    _P.RIDE_CAPTAIN_PASS: "Captain pass",
    _P.RIDE_DAILY_FEE: "Daily fee",
    _P.A9_STAY_CONTACT_PLAN: "Contact plan",
    _P.A9_STAY_FEATURED_SLOT: "Featured slot",
}


class PaymentSummaryStatus(models.TextChoices):
    NOT_PAID = "NOT_PAID", "Nothing paid"
    PENDING = "PENDING", "Waiting for the payment"
    FAILED = "FAILED", "The payment did not go through"
    PAID = "PAID", "Paid"
    REFUND_PENDING = "REFUND_PENDING", "A refund is on its way"
    REFUND_DELAYED = "REFUND_DELAYED", "A refund needs our attention"
    PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED", "Partly refunded"
    REFUNDED = "REFUNDED", "Refunded"


class SummaryPaymentStatus(models.TextChoices):
    PENDING = "PENDING", "Waiting for the payment"
    PAID = "PAID", "Paid"


class SummaryRefundStatus(models.TextChoices):
    REQUESTED = "REQUESTED", "Requested"
    PROCESSING = "PROCESSING", "On its way"
    SUCCEEDED = "SUCCEEDED", "Refunded"
    UNDER_REVIEW = "UNDER_REVIEW", "Being checked"
    FAILED = "FAILED", "Did not go through yet"


_REFUND_STATUS = {
    Refund.Status.REQUESTED: SummaryRefundStatus.REQUESTED,
    Refund.Status.SUBMITTED: SummaryRefundStatus.PROCESSING,
    Refund.Status.PROCESSING: SummaryRefundStatus.PROCESSING,
    Refund.Status.SUCCEEDED: SummaryRefundStatus.SUCCEEDED,
    Refund.Status.UNDER_REVIEW: SummaryRefundStatus.UNDER_REVIEW,
    Refund.Status.FAILED: SummaryRefundStatus.FAILED,
}


@dataclass(frozen=True, slots=True)
class SummaryPayment:
    """One payment. A `PENDING` one shows what it would take; nothing of it counts as paid."""

    id: UUID
    label: str
    purpose: str
    status: SummaryPaymentStatus
    bill_paise: int
    coupon_code: str
    coupon_discount_paise: int
    coins_used: int
    coin_value_paise: int
    wallet_paise: int
    online_paise: int
    paid_at: datetime | None
    is_duplicate: bool

    @property
    def customer_paid_paise(self) -> int:
        return self.bill_paise - self.coupon_discount_paise


@dataclass(frozen=True, slots=True)
class SummaryRefund:
    """One refund. `gross_paise` is the bill it reverses; the cash parts are what goes back."""

    id: UUID
    payment_id: UUID
    reference: str
    status: SummaryRefundStatus
    gross_paise: int
    wallet_paise: int
    online_paise: int
    coupon_share_paise: int
    coin_value_paise: int
    coins_returned: int
    #: Coins of this refund that had expired, so they could not be given back.
    coins_expired: int
    requested_at: datetime
    completed_at: datetime | None
    is_duplicate: bool

    @property
    def cash_paise(self) -> int:
        return self.wallet_paise + self.online_paise


@dataclass(frozen=True, slots=True)
class PaymentSummary:
    currency: str = "INR"
    status: PaymentSummaryStatus = PaymentSummaryStatus.NOT_PAID
    bill_paise: int = 0
    #: The code when every coupon used was the same one. Several codes are on `payments`.
    coupon_code: str = ""
    coupon_discount_paise: int = 0
    coins_used: int = 0
    coin_value_paise: int = 0
    wallet_paise: int = 0
    online_paise: int = 0
    customer_paid_paise: int = 0
    #: What an open payment still has to collect online. Not part of anything above.
    due_paise: int = 0
    #: Completed refunds only.
    cash_refunded_paise: int = 0
    wallet_refunded_paise: int = 0
    online_refunded_paise: int = 0
    coins_returned: int = 0
    coins_expired: int = 0
    coupon_refund_share_paise: int = 0
    #: The bill value reversed by completed refunds: cash, V Coins and coupon together.
    gross_refunded_paise: int = 0
    #: Money we owe back that has not arrived, including refunds that failed or are being checked.
    refund_pending_paise: int = 0
    payments: tuple[SummaryPayment, ...] = ()
    refunds: tuple[SummaryRefund, ...] = ()


def customer_refund_reference(refund_id: UUID) -> str:
    """What a customer reads out to support. Its end is the end of the ID Operations sees."""
    return f"VSH-RF-{refund_id.hex[-8:].upper()}"


def refund_cash_parts(refund: Refund) -> tuple[int, int]:
    """The wallet and online shares. Refunds from before the split was stored were all online."""
    online = refund.gateway_refund_paise
    if online is None:
        online = refund.amount_paise - refund.wallet_credit_paise
    return refund.wallet_credit_paise, online


def _payment(attempt: PaymentAttempt, *, code: str, unfunded: bool) -> SummaryPayment:
    # Coins or wallet money that went back before this payment landed were never part of it.
    wallet_held, coins_held = funding_held(attempt) if unfunded else (True, True)
    wallet = attempt.wallet_reserved_paise if wallet_held else 0
    coin_value = attempt.coin_discount_paise if coins_held else 0
    paid = attempt.status in PAYMENT_FINAL_STATES
    return SummaryPayment(
        id=attempt.id,
        label=PAYMENT_LABELS[attempt.purpose],
        purpose=attempt.purpose,
        status=SummaryPaymentStatus.PAID if paid else SummaryPaymentStatus.PENDING,
        bill_paise=(
            attempt.coupon_discount_paise + coin_value + wallet + attempt.gateway_amount_paise
        ),
        coupon_code=code,
        coupon_discount_paise=attempt.coupon_discount_paise,
        coins_used=attempt.coins_burned if coins_held else 0,
        coin_value_paise=coin_value,
        wallet_paise=wallet,
        online_paise=attempt.gateway_amount_paise,
        paid_at=attempt.captured_at if paid else None,
        is_duplicate=attempt.duplicate_of_id is not None,
    )


def _refunds(attempt: PaymentAttempt, refunds: Iterable[Refund]) -> list[SummaryRefund]:
    """This payment's refunds, without the failed ones another refund has replaced."""
    rows: list[SummaryRefund] = []
    coin_value_before = 0
    for refund in refunds:
        wallet, online = refund_cash_parts(refund)
        expired = 0
        if refund.status == Refund.Status.SUCCEEDED and attempt.coin_discount_paise:
            # The same running total the coins were returned from, so parts of a coin add up.
            after = coin_value_before + refund.coin_share_paise
            due = (
                after * attempt.coins_burned // attempt.coin_discount_paise
                - coin_value_before * attempt.coins_burned // attempt.coin_discount_paise
            )
            expired = max(0, due - refund.coins_returned)
            coin_value_before = after
        rows.append(
            SummaryRefund(
                id=refund.id,
                payment_id=attempt.id,
                reference=customer_refund_reference(refund.id),
                status=_REFUND_STATUS[Refund.Status(refund.status)],
                gross_paise=refund.amount_paise,
                wallet_paise=wallet,
                online_paise=online,
                coupon_share_paise=refund.coupon_share_paise,
                coin_value_paise=refund.coin_share_paise,
                coins_returned=refund.coins_returned,
                coins_expired=expired,
                requested_at=refund.created_at,
                completed_at=refund.completed_at,
                is_duplicate=attempt.duplicate_of_id is not None,
            )
        )
    return rows


_IN_FLIGHT = frozenset(_REFUND_STATUS[Refund.Status(state)] for state in REFUND_IN_FLIGHT_STATES)
_DELAYED = frozenset({SummaryRefundStatus.FAILED, SummaryRefundStatus.UNDER_REVIEW})


def _status(
    *,
    paid: Collection[SummaryPayment],
    refunds: Collection[SummaryRefund],
    has_open: bool,
    has_failed: bool,
) -> PaymentSummaryStatus:
    if not paid:
        if has_open:
            return PaymentSummaryStatus.PENDING
        return PaymentSummaryStatus.FAILED if has_failed else PaymentSummaryStatus.NOT_PAID
    states = {refund.status for refund in refunds}
    if states & _DELAYED:
        return PaymentSummaryStatus.REFUND_DELAYED
    if states & _IN_FLIGHT:
        return PaymentSummaryStatus.REFUND_PENDING
    returned = sum(refund.gross_paise for refund in refunds)
    if returned >= sum(payment.bill_paise for payment in paid):
        return PaymentSummaryStatus.REFUNDED
    return PaymentSummaryStatus.PARTIALLY_REFUNDED if returned else PaymentSummaryStatus.PAID


def _summarise(
    attempts: Collection[PaymentAttempt],
    codes: Mapping[UUID, str],
    refunds_of: Mapping[UUID, list[Refund]],
) -> PaymentSummary:
    payments: list[SummaryPayment] = []
    refunds: list[SummaryRefund] = []
    for attempt in attempts:
        if attempt.status not in (*PAYMENT_FINAL_STATES, *OPEN_PAYMENT_STATES):
            continue
        rows = refunds_of.get(attempt.id, [])
        unfunded = any(row.reason_code == UNFUNDED_CAPTURE_CODE for row in rows)
        payments.append(_payment(attempt, code=codes.get(attempt.id, ""), unfunded=unfunded))
        refunds.extend(_refunds(attempt, rows))

    paid = [
        item
        for item in payments
        if item.status == SummaryPaymentStatus.PAID and not item.is_duplicate
    ]
    waiting = [item for item in payments if item.status == SummaryPaymentStatus.PENDING]
    counted = [item for item in refunds if not item.is_duplicate]
    done = [item for item in counted if item.status == SummaryRefundStatus.SUCCEEDED]
    used_codes = {item.coupon_code for item in paid if item.coupon_code}
    wallet_refunded = sum(item.wallet_paise for item in done)
    online_refunded = sum(item.online_paise for item in done)
    return PaymentSummary(
        currency=(attempts and next(iter(attempts)).currency) or "INR",
        status=_status(
            paid=paid,
            refunds=counted,
            has_open=bool(waiting),
            has_failed=any(item.status == PaymentAttempt.Status.FAILED for item in attempts),
        ),
        bill_paise=sum(item.bill_paise for item in paid),
        coupon_code=used_codes.pop() if len(used_codes) == 1 else "",
        coupon_discount_paise=sum(item.coupon_discount_paise for item in paid),
        coins_used=sum(item.coins_used for item in paid),
        coin_value_paise=sum(item.coin_value_paise for item in paid),
        wallet_paise=sum(item.wallet_paise for item in paid),
        online_paise=sum(item.online_paise for item in paid),
        customer_paid_paise=sum(item.customer_paid_paise for item in paid),
        due_paise=sum(item.online_paise for item in waiting),
        cash_refunded_paise=wallet_refunded + online_refunded,
        wallet_refunded_paise=wallet_refunded,
        online_refunded_paise=online_refunded,
        coins_returned=sum(item.coins_returned for item in done),
        coins_expired=sum(item.coins_expired for item in done),
        coupon_refund_share_paise=sum(item.coupon_share_paise for item in done),
        gross_refunded_paise=sum(item.gross_paise for item in done),
        refund_pending_paise=sum(
            item.cash_paise for item in counted if item.status != SummaryRefundStatus.SUCCEEDED
        ),
        payments=tuple(payments),
        refunds=tuple(sorted(refunds, key=lambda item: (item.requested_at, str(item.id)))),
    )


def _payment_order(attempt: PaymentAttempt) -> tuple[datetime, str]:
    return attempt.created_at, str(attempt.id)


def payment_summaries[Key: Hashable](
    payments: Mapping[Key, Iterable[UUID | None]],
) -> dict[Key, PaymentSummary]:
    """One summary per key, in three queries however many keys there are.

    A second payment that was taken for the same thing is found through `duplicate_of`, so callers
    only name the payments they know about.
    """
    wanted = {key: {item for item in ids if item is not None} for key, ids in payments.items()}
    every_id = {item for ids in wanted.values() for item in ids}
    if not every_id:
        return {key: PaymentSummary() for key in wanted}

    attempts: dict[UUID, PaymentAttempt] = {}
    family: dict[UUID, set[UUID]] = defaultdict(set)
    for attempt in PaymentAttempt.objects.filter(
        models.Q(id__in=every_id) | models.Q(duplicate_of__in=every_id)
    ):
        attempts[attempt.id] = attempt
        family[attempt.duplicate_of_id or attempt.id].add(attempt.id)
        family[attempt.id].add(attempt.id)
    codes = {
        use.payment_attempt_id: str(use.rule_snapshot.get("code", ""))
        for use in CouponUse.objects.filter(
            payment_attempt__in=[
                item.id for item in attempts.values() if item.coupon_discount_paise
            ]
        ).only("payment_attempt_id", "rule_snapshot")
    }
    refunds_of: dict[UUID, list[Refund]] = defaultdict(list)
    for refund in Refund.objects.filter(
        payment_attempt__in=attempts, replaced_by__isnull=True
    ).order_by(models.F("completed_at").asc(nulls_last=True), "created_at", "id"):
        if refund.payment_attempt_id is not None:
            refunds_of[refund.payment_attempt_id].append(refund)

    found: dict[Key, PaymentSummary] = {}
    for key, ids in wanted.items():
        related = {member for item in ids for member in family.get(item, ())}
        rows = sorted((attempts[item] for item in related), key=_payment_order)
        found[key] = _summarise(rows, codes, refunds_of)
    return found


def payment_summary(*payment_attempt_ids: UUID | None) -> PaymentSummary:
    """The summary of one thing the customer paid for, from the payments behind it."""
    return payment_summaries({"": payment_attempt_ids})[""]


def booking_group_payment_summaries(group_ids: Collection[UUID]) -> dict[UUID, PaymentSummary]:
    """The whole booking: its own payment, and every payment for additional work during it."""
    # Fulfilment builds on commerce.
    from apps.fulfilment.models import PriceRevision  # noqa: PLC0415

    payments: dict[UUID, list[UUID | None]] = {group_id: [] for group_id in group_ids}
    own = PaymentAttempt.objects.filter(booking_group__in=group_ids).values_list(
        "booking_group_id", "id"
    )
    extra = PriceRevision.objects.filter(
        booking__fulfilment_unit__booking_group__in=group_ids, payment_attempt__isnull=False
    ).values_list("booking__fulfilment_unit__booking_group_id", "payment_attempt_id")
    for group_id, attempt_id in (*own, *extra):
        if group_id is not None:
            payments[group_id].append(attempt_id)
    return payment_summaries(payments)

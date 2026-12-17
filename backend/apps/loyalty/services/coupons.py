"""Checking a coupon against a payment, and holding, using and releasing its use.

Brief: `docs/coupons-vcoins/README.md` sections 2.5 and 2.7. Payments reach these through
`apps.commerce.services.loyalty_funding`, so a coupon moves together with the coins.
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any
from uuid import UUID

from django.db.models import Count, Sum
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.identity.models import User
from apps.loyalty import exceptions
from apps.loyalty.models import Coupon, CouponTarget, CouponUse, CustomerCompletion

if TYPE_CHECKING:
    from apps.commerce.services.customer_payments import CustomerPayment


@dataclass(frozen=True)
class CouponQuote:
    coupon_id: UUID
    base_paise: int
    discount_paise: int


def _discount_for(coupon: Coupon, base_paise: int) -> int:
    if coupon.discount_type == Coupon.DiscountType.FLAT:
        discount = coupon.flat_paise or 0
    else:
        discount = min(base_paise * (coupon.percent or 0) // 100, coupon.max_discount_paise or 0)
    return min(discount, base_paise)


def _covered_categories(target: CouponTarget) -> set[UUID] | None:
    """The category ids the target covers, or `None` for "All categories"."""
    if target.all_categories:
        return None
    return set(target.categories.values_list("id", flat=True))


def _check_window(coupon: Coupon) -> None:
    now = timezone.now()
    if coupon.status == Coupon.Status.DRAFT:
        raise exceptions.not_found()
    if coupon.status == Coupon.Status.ENDED or coupon.ends_at <= now:
        raise exceptions.expired()
    if coupon.status == Coupon.Status.PAUSED:
        raise exceptions.paused()
    if coupon.starts_at > now:
        raise exceptions.not_started(coupon.starts_at)


def _check_limits(coupon: Coupon, customer: User, discount_paise: int) -> None:
    counted = coupon.uses.filter(status__in=CouponUse.COUNTED_STATUSES)
    if counted.filter(customer=customer).count() >= coupon.uses_per_customer:
        raise exceptions.used_up()
    totals = counted.aggregate(uses=Count("id"), spent=Sum("discount_paise"))
    if coupon.total_uses is not None and totals["uses"] >= coupon.total_uses:
        raise exceptions.ended()
    if (
        coupon.budget_paise is not None
        and (totals["spent"] or 0) + discount_paise > coupon.budget_paise
    ):
        raise exceptions.ended()


def _check_first_booking(coupon: Coupon, customer: User) -> None:
    if not coupon.first_booking_only:
        return
    if CustomerCompletion.objects.filter(customer=customer).exists():
        raise exceptions.first_booking_only()
    other_first_booking_uses = CouponUse.objects.filter(
        customer=customer,
        status__in=CouponUse.COUNTED_STATUSES,
        coupon__first_booking_only=True,
    ).exclude(coupon=coupon)
    if other_first_booking_uses.exists():
        raise exceptions.first_booking_only()


def check_coupon(*, coupon: Coupon, customer: User, payment: "CustomerPayment") -> CouponQuote:
    """Run every check for this payment and return the discount. Raises `CouponError`.

    Reads only. A caller that is about to hold the coupon must lock the coupon row first.
    """
    from apps.commerce.services.customer_payments import (  # noqa: PLC0415 - import cycle
        customer_payment_rule,
    )

    _check_window(coupon)

    rule = customer_payment_rule(payment.purpose)
    if rule is None or not rule.coupon_allowed or rule.booking_type is None:
        raise exceptions.not_for_payment()
    target = coupon.targets.filter(booking_type=rule.booking_type).first()
    if target is None:
        raise exceptions.not_for_service()
    base_paise = payment.discount_base_paise(_covered_categories(target))
    if base_paise <= 0:
        raise exceptions.not_for_service()
    if rule.kind not in target.payment_kinds:
        raise exceptions.not_for_payment()
    if coupon.min_amount_paise is not None and base_paise < coupon.min_amount_paise:
        raise exceptions.min_amount(coupon.min_amount_paise - base_paise)

    discount_paise = _discount_for(coupon, base_paise)
    if discount_paise <= 0:
        # A percentage of a few paise rounds down to nothing.
        raise exceptions.not_for_payment()

    _check_limits(coupon, customer, discount_paise)
    _check_first_booking(coupon, customer)
    if customer.phone_number in payment.partner_phones:
        raise exceptions.self_booking()
    return CouponQuote(coupon_id=coupon.id, base_paise=base_paise, discount_paise=discount_paise)


def quote_coupon(*, code: str, customer: User, payment: "CustomerPayment") -> CouponQuote:
    """What `code` would take off this payment. Writes nothing."""
    coupon = Coupon.objects.filter(code=code.strip().upper()).first()
    if coupon is None:
        raise exceptions.not_found()
    return check_coupon(coupon=coupon, customer=customer, payment=payment)


def _rule_snapshot(coupon: Coupon) -> dict[str, Any]:
    return {
        "code": coupon.code,
        "discount_type": coupon.discount_type,
        "flat_paise": coupon.flat_paise,
        "percent": coupon.percent,
        "max_discount_paise": coupon.max_discount_paise,
        "min_amount_paise": coupon.min_amount_paise,
        "first_booking_only": coupon.first_booking_only,
        "targets": [
            {
                "booking_type": target.booking_type,
                "all_categories": target.all_categories,
                "category_ids": sorted(str(category.id) for category in target.categories.all()),
                "payment_kinds": sorted(target.payment_kinds),
            }
            for target in coupon.targets.prefetch_related("categories").order_by("booking_type")
        ],
    }


def hold_coupon(
    *,
    attempt: PaymentAttempt,
    customer: User,
    payment: "CustomerPayment",
    quote: CouponQuote,
) -> CouponUse:
    """Hold the quoted coupon for `attempt`. Must run inside a transaction.

    Every check runs again with the coupon row locked, so two payments starting at once cannot
    both take the last use or the last of the budget.
    """
    from apps.commerce.services.customer_payments import (  # noqa: PLC0415 - import cycle
        CUSTOMER_PAYMENTS,
    )

    coupon = Coupon.objects.select_for_update().get(id=quote.coupon_id)
    existing = CouponUse.objects.filter(payment_attempt=attempt).first()
    if existing is not None:
        return existing
    if coupon.first_booking_only:
        # Two different first-booking codes lock two different coupon rows; the customer's row
        # is the one they share.
        User.objects.select_for_update().get(id=customer.id)
    fresh = check_coupon(coupon=coupon, customer=customer, payment=payment)
    if fresh != quote:
        raise ValueError("The coupon changed. Refresh before starting payment.")
    rule = CUSTOMER_PAYMENTS[payment.purpose]
    if rule.booking_type is None or rule.kind is None:  # `check_coupon` already refused these
        raise exceptions.not_for_payment()
    return CouponUse.objects.create(
        coupon=coupon,
        customer=customer,
        payment_attempt=attempt,
        booking_type=rule.booking_type,
        payment_kind=rule.kind,
        base_paise=fresh.base_paise,
        discount_paise=fresh.discount_paise,
        rule_snapshot=_rule_snapshot(coupon),
    )


def use_coupon(*, payment_attempt_id: UUID) -> None:
    """The payment was captured. Safe to run twice.

    A released use counts again: a payment can be captured after it failed or expired, and the
    discount was given on it.
    """
    CouponUse.objects.filter(
        payment_attempt_id=payment_attempt_id,
        status__in=(CouponUse.Status.HELD, CouponUse.Status.RELEASED),
    ).update(status=CouponUse.Status.USED, updated_at=timezone.now())


def return_coupon(*, payment_attempt_id: UUID) -> None:
    """The whole payment was refunded: the use stops counting. Safe to run twice."""
    CouponUse.objects.filter(
        payment_attempt_id=payment_attempt_id, status=CouponUse.Status.USED
    ).update(status=CouponUse.Status.RETURNED, updated_at=timezone.now())


def release_coupon(*, payment_attempt_id: UUID) -> None:
    """The payment failed or expired. Safe to run twice; a used coupon stays used."""
    CouponUse.objects.filter(
        payment_attempt_id=payment_attempt_id, status=CouponUse.Status.HELD
    ).update(status=CouponUse.Status.RELEASED, updated_at=timezone.now())

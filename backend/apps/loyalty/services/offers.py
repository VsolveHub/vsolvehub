"""The coupons a customer is offered for one payment. Brief sections 2.9 and task 8."""

from typing import TYPE_CHECKING, Any

from django.utils import timezone

from apps.identity.models import User
from apps.loyalty.exceptions import CouponError
from apps.loyalty.models import Coupon
from apps.loyalty.services.coupons import check_coupon

if TYPE_CHECKING:
    from apps.commerce.services.customer_payments import CustomerPayment


def offers_for_payment(*, customer: User, payment: "CustomerPayment") -> list[dict[str, Any]]:
    """Every listed coupon that passes all the checks for `payment`, biggest saving first.

    The checks are `check_coupon`, the same ones payment start runs. Secret codes are never
    listed. Reads only.
    """
    from apps.commerce.services.customer_payments import (  # noqa: PLC0415 - import cycle
        customer_payment_rule,
    )

    rule = customer_payment_rule(payment.purpose)
    if rule is None or not rule.coupon_allowed or rule.booking_type is None:
        return []
    now = timezone.now()
    candidates = Coupon.objects.filter(
        status=Coupon.Status.ACTIVE,
        show_in_offers=True,
        starts_at__lte=now,
        ends_at__gt=now,
        targets__booking_type=rule.booking_type,
    )
    offers = []
    for coupon in candidates:
        try:
            quote = check_coupon(coupon=coupon, customer=customer, payment=payment)
        except CouponError:
            continue  # A coupon that does not fit this payment is simply not an offer for it.
        offers.append(
            {
                "code": coupon.code,
                "title": coupon.title,
                "customer_line": coupon.customer_line,
                "saving_paise": quote.discount_paise,
            }
        )
    return sorted(offers, key=lambda offer: (-offer["saving_paise"], offer["code"]))

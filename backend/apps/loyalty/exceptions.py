"""Why a coupon was refused, rendered through the shared error envelope."""

from datetime import datetime

from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException


def _rupees(paise: int) -> str:
    rupees, remainder = divmod(paise, 100)
    return f"{rupees:,}" if remainder == 0 else f"{rupees:,}.{remainder:02d}"


class CouponError(APIException):
    """A refused coupon, with a stable ``code`` and the sentence the customer sees."""

    default_code = "coupon_error"
    error_code = "coupon_error"
    retryable = False

    def __init__(
        self, *, code: str, message: str, status_code: int = status.HTTP_409_CONFLICT
    ) -> None:
        self.error_code = code
        self.default_code = code
        self.safe_message = message
        self.status_code = status_code
        super().__init__(detail=message, code=code)


def not_found() -> CouponError:
    return CouponError(
        code="coupon_not_found",
        message="This code doesn't exist.",
        status_code=status.HTTP_400_BAD_REQUEST,
    )


def not_started(starts_at: datetime) -> CouponError:
    day = timezone.localtime(starts_at)
    return CouponError(
        code="coupon_not_started", message=f"This offer starts on {day.day} {day:%b}."
    )


def expired() -> CouponError:
    return CouponError(code="coupon_expired", message="This offer has ended.")


def paused() -> CouponError:
    return CouponError(code="coupon_paused", message="This offer has ended.")


def not_for_service() -> CouponError:
    return CouponError(code="coupon_not_for_service", message="This code isn't for this service.")


def not_for_payment() -> CouponError:
    return CouponError(code="coupon_not_for_payment", message="This code isn't for this payment.")


def min_amount(short_by_paise: int) -> CouponError:
    return CouponError(
        code="coupon_min_amount", message=f"Add ₹{_rupees(short_by_paise)} more to use this code."
    )


def used_up() -> CouponError:
    return CouponError(code="coupon_used_up", message="You've already used this code.")


def ended() -> CouponError:
    return CouponError(code="coupon_ended", message="This offer has ended.")


def first_booking_only() -> CouponError:
    return CouponError(
        code="coupon_first_booking_only", message="This code is for your first booking."
    )


def self_booking() -> CouponError:
    return CouponError(
        code="coupon_self_booking", message="This code can't be used on this booking."
    )


def funding_refused(message: str) -> CouponError:
    """The coins, or the combination of coupon and coins, cannot be used on this payment."""
    return CouponError(code="payment_funding_refused", message=message)


def payment_already_started() -> CouponError:
    return CouponError(
        code="payment_already_started",
        message=(
            "You already started this payment. Finish it before changing the coupon or V Coins."
        ),
    )

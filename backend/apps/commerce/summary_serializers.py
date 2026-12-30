"""The payment summary as the API publishes it, for the Customer it belongs to and Operations.

Never put this on a Partner response: what paid the bill (a coupon, V Coins, a wallet) is private
to the Customer. `tests/commerce/test_partner_payment_privacy.py` holds that line.
"""

from collections.abc import Callable, Mapping, Sequence
from typing import Any, cast

from django.db.models import QuerySet
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.commerce.models import PaymentAttempt
from apps.commerce.services.payment_summary import (
    PaymentSummary,
    PaymentSummaryStatus,
    SummaryPaymentStatus,
    SummaryRefundStatus,
    payment_summaries,
)


class SummaryPaymentSerializer(serializers.Serializer[object]):
    """One payment. While `PENDING` it shows what would be taken; none of it is paid yet."""

    id = serializers.UUIDField(read_only=True)
    label = serializers.CharField(read_only=True)  # type: ignore[assignment]
    purpose = serializers.ChoiceField(choices=PaymentAttempt.Purpose.choices, read_only=True)
    status = serializers.ChoiceField(choices=SummaryPaymentStatus.choices, read_only=True)
    bill_paise = serializers.IntegerField(read_only=True)
    coupon_code = serializers.CharField(read_only=True, allow_blank=True)
    coupon_discount_paise = serializers.IntegerField(read_only=True)
    coins_used = serializers.IntegerField(read_only=True)
    coin_value_paise = serializers.IntegerField(read_only=True)
    wallet_paise = serializers.IntegerField(read_only=True)
    online_paise = serializers.IntegerField(read_only=True)
    customer_paid_paise = serializers.IntegerField(read_only=True)
    paid_at = serializers.DateTimeField(read_only=True, allow_null=True)
    is_duplicate = serializers.BooleanField(
        read_only=True,
        help_text="Taken for something already paid for, and returned. Not in any total.",
    )


class SummaryRefundSerializer(serializers.Serializer[object]):
    id = serializers.UUIDField(read_only=True)
    payment_id = serializers.UUIDField(read_only=True)
    reference = serializers.CharField(
        read_only=True, help_text="What to quote to support, such as VSH-RF-3F9A2C71."
    )
    status = serializers.ChoiceField(choices=SummaryRefundStatus.choices, read_only=True)
    gross_paise = serializers.IntegerField(
        read_only=True, help_text="The bill this reverses. Not the money returned."
    )
    cash_paise = serializers.IntegerField(read_only=True, help_text="Wallet and online together.")
    wallet_paise = serializers.IntegerField(read_only=True)
    online_paise = serializers.IntegerField(read_only=True)
    coupon_share_paise = serializers.IntegerField(read_only=True)
    coin_value_paise = serializers.IntegerField(read_only=True)
    coins_returned = serializers.IntegerField(read_only=True)
    coins_expired = serializers.IntegerField(read_only=True)
    requested_at = serializers.DateTimeField(read_only=True)
    completed_at = serializers.DateTimeField(read_only=True, allow_null=True)
    is_duplicate = serializers.BooleanField(read_only=True)


class PaymentSummarySerializer(serializers.Serializer[PaymentSummary]):
    """What was billed, paid and returned. Captured money only, in whole paise.

    `bill = coupon + coin value + wallet + online`, and `customer_paid = bill - coupon`.
    """

    currency = serializers.CharField(read_only=True)
    status = serializers.ChoiceField(choices=PaymentSummaryStatus.choices, read_only=True)
    bill_paise = serializers.IntegerField(read_only=True)
    coupon_code = serializers.CharField(
        read_only=True,
        allow_blank=True,
        help_text="Blank when no coupon was used, or when the payments used different ones.",
    )
    coupon_discount_paise = serializers.IntegerField(read_only=True)
    coins_used = serializers.IntegerField(read_only=True)
    coin_value_paise = serializers.IntegerField(read_only=True)
    wallet_paise = serializers.IntegerField(read_only=True)
    online_paise = serializers.IntegerField(read_only=True)
    customer_paid_paise = serializers.IntegerField(read_only=True)
    due_paise = serializers.IntegerField(
        read_only=True, help_text="What an open payment still has to collect online."
    )
    cash_refunded_paise = serializers.IntegerField(
        read_only=True, help_text="Money already returned: wallet and online together."
    )
    wallet_refunded_paise = serializers.IntegerField(read_only=True)
    online_refunded_paise = serializers.IntegerField(read_only=True)
    coins_returned = serializers.IntegerField(read_only=True)
    coins_expired = serializers.IntegerField(read_only=True)
    coupon_refund_share_paise = serializers.IntegerField(read_only=True)
    gross_refunded_paise = serializers.IntegerField(
        read_only=True, help_text="The bill reversed by completed refunds. Not money returned."
    )
    refund_pending_paise = serializers.IntegerField(
        read_only=True, help_text="Money still to be returned."
    )
    payments = SummaryPaymentSerializer(many=True, read_only=True)
    refunds = SummaryRefundSerializer(many=True, read_only=True)


type SummaryLoader = Callable[[Sequence[Any]], Mapping[Any, PaymentSummary]]


def summaries_of(*attempt_fields: str) -> SummaryLoader:
    """A loader for records that name their own payments, such as `payment_attempt_id`."""

    def load(records: Sequence[Any]) -> Mapping[Any, PaymentSummary]:
        return payment_summaries(
            {record.pk: [getattr(record, name) for name in attempt_fields] for record in records}
        )

    return load


@extend_schema_field(PaymentSummarySerializer)
class PaymentSummaryField(serializers.Field[PaymentSummary, Any, dict[str, Any], Any]):
    """`payment_summary` on a Customer or Operations record.

    In a list the summaries of the whole page are read together, so a page of bookings costs the
    same few queries as one.
    """

    def __init__(self, *, load: SummaryLoader) -> None:
        self._load = load
        self._page: Mapping[Any, PaymentSummary] | None = None
        super().__init__(read_only=True, source="*")

    def _records(self, record: Any) -> Sequence[Any]:
        """The page this record is being shown on, or just the record."""
        owner = self.parent
        page = owner.parent if owner is not None else None
        if isinstance(page, serializers.ListSerializer) and isinstance(
            page.instance, list | tuple | QuerySet
        ):
            # A queryset has already been read by the list around it, so this asks for nothing.
            return list(page.instance)
        return [record]

    def to_representation(self, record: Any) -> dict[str, Any]:
        if self._page is None or record.pk not in self._page:
            self._page = self._load(self._records(record))
        summary = self._page.get(record.pk, PaymentSummary())
        return cast(dict[str, Any], PaymentSummarySerializer(summary).data)

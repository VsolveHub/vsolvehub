"""Typed public projections for group payments, refunds and financial documents."""

from collections.abc import Mapping
from datetime import date
from typing import Any, cast

from django.conf import settings
from django.db import models
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.commerce.documents.sources import booking_document_title
from apps.commerce.models import (
    Booking,
    Order,
    PaymentAllocation,
    PaymentAttempt,
    Refund,
    RefundAllocation,
    TaxDocument,
    TaxDocumentLine,
)
from apps.commerce.services.customer_payments import (
    SELF_PICKUP_RENTAL,
    FundingRequest,
    ReferenceKind,
)
from apps.commerce.services.payment_summary import refund_cash_parts
from apps.commerce.services.refund_summary import KeptReason, RefundDetail, RefundState
from apps.commerce.services.refunds import WALLET_REFUND_PREFIX
from apps.commerce.summary_serializers import PaymentSummaryField, summaries_of
from common.serializers import MoneySerializer


class PaymentAttemptCreateSerializer(serializers.Serializer[dict[str, object]]):
    checkout_id = serializers.UUIDField()
    expected_checkout_version = serializers.IntegerField(min_value=1)
    wallet_amount_paise = serializers.IntegerField(min_value=0, default=0, required=False)
    coin_burn_amount = serializers.IntegerField(min_value=0, default=0, required=False)
    coupon_code = serializers.CharField(
        max_length=20,
        required=False,
        allow_blank=True,
        help_text="Leave out to use the coupon chosen at checkout. Blank means no coupon.",
    )
    expected_to_pay_paise = serializers.IntegerField(min_value=0, required=False)


class PaymentFundingRequestSerializer(serializers.Serializer[dict[str, object]]):
    """The coupon and V Coins fields every customer payment start accepts. Both optional."""

    coupon_code = serializers.CharField(max_length=20, required=False, allow_blank=True)
    coin_burn_amount = serializers.IntegerField(min_value=0, required=False)
    #: `to_pay_paise` from the payment preview the customer saw. When sent and no longer true,
    #: the payment is refused with 409 `payment_preview_changed` and the fresh preview.
    expected_to_pay_paise = serializers.IntegerField(min_value=0, required=False)


def funding_from_validated(data: Mapping[str, Any]) -> FundingRequest:
    return FundingRequest(
        coupon_code=str(data.get("coupon_code", "")).strip().upper(),
        coin_burn_amount=int(data.get("coin_burn_amount", 0)),
        expected_to_pay_paise=data.get("expected_to_pay_paise"),
    )


def funding_from_request(data: object) -> FundingRequest:
    serializer = PaymentFundingRequestSerializer(data=data)
    serializer.is_valid(raise_exception=True)
    return funding_from_validated(serializer.validated_data)


class PaymentReferenceSerializer(serializers.Serializer[dict[str, object]]):
    """How a client names the payment it is about to make, for the preview and the offers list."""

    kind = serializers.ChoiceField(
        choices=[*(kind.value for kind in ReferenceKind), SELF_PICKUP_RENTAL]
    )
    reference_id = serializers.UUIDField(required=False)
    # A self-pickup rental has no booking yet, so it is named by the fields `rentals/book` takes.
    asset_id = serializers.UUIDField(required=False)
    start_date = serializers.DateField(required=False)
    end_date = serializers.DateField(required=False)
    quantity = serializers.IntegerField(min_value=1, required=False, default=1)

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        rental = attrs["kind"] == SELF_PICKUP_RENTAL
        needed = ("asset_id", "start_date", "end_date") if rental else ("reference_id",)
        missing = {name: "This field is required." for name in needed if name not in attrs}
        if missing:
            raise serializers.ValidationError(missing)
        if rental and cast(date, attrs["end_date"]) <= cast(date, attrs["start_date"]):
            raise serializers.ValidationError({"end_date": "End date must be after start date."})
        return attrs


class PaymentPreviewRequestSerializer(PaymentReferenceSerializer):
    coupon_code = serializers.CharField(
        max_length=20,
        required=False,
        allow_blank=True,
        help_text="Leave out to start from the coupon chosen at checkout. Blank means no coupon.",
    )
    use_coins = serializers.BooleanField(required=False, default=False)
    use_wallet = serializers.BooleanField(required=False, default=False)


class PaymentPreviewCouponSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField()
    discount_paise = serializers.IntegerField()


class PaymentPreviewCouponErrorSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField()
    message = serializers.CharField()


class PaymentPreviewCoinsSerializer(serializers.Serializer[dict[str, object]]):
    allowed = serializers.BooleanField()
    usable_coins = serializers.IntegerField(help_text="Coins the switch would use.")
    saving_paise = serializers.IntegerField(help_text="What those coins would take off.")
    applied_coins = serializers.IntegerField()
    discount_paise = serializers.IntegerField()
    spendable_coins = serializers.IntegerField()
    pending_coins = serializers.IntegerField()
    next_unlock_coins = serializers.IntegerField()
    next_unlock_at = serializers.DateTimeField(allow_null=True)


class PaymentPreviewWalletSerializer(serializers.Serializer[dict[str, object]]):
    allowed = serializers.BooleanField()
    balance_paise = serializers.IntegerField()
    applied_paise = serializers.IntegerField()


class PriceLineSerializer(serializers.Serializer[object]):
    code = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    amount_paise = serializers.IntegerField()


class PaymentPreviewSerializer(serializers.Serializer[dict[str, object]]):
    amount_paise = serializers.IntegerField()
    price_paise = serializers.IntegerField()
    taxes_and_fee_paise = serializers.IntegerField()
    deposit_paise = serializers.IntegerField()
    lines = PriceLineSerializer(
        many=True, help_text="The bill line by line, when it is more than one thing."
    )
    payment_attempt_id = serializers.UUIDField(
        allow_null=True,
        help_text=(
            "Set when this payment was already started. The box then shows what that payment "
            "holds, and the coupon and V Coins can't be changed until it ends."
        ),
    )
    coupon = PaymentPreviewCouponSerializer(allow_null=True)
    coupon_error = PaymentPreviewCouponErrorSerializer(allow_null=True)
    coins = PaymentPreviewCoinsSerializer()
    wallet = PaymentPreviewWalletSerializer()
    to_pay_paise = serializers.IntegerField()


class PaymentAllocationSerializer(serializers.ModelSerializer[PaymentAllocation]):
    fulfilment_unit_id = serializers.UUIDField(read_only=True)
    fulfilment_line_id = serializers.UUIDField(read_only=True)
    amount = serializers.SerializerMethodField()
    refunded = serializers.SerializerMethodField()

    class Meta:
        model = PaymentAllocation
        fields = (
            "id",
            "fulfilment_unit_id",
            "fulfilment_line_id",
            "position",
            "amount",
            "refunded",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_amount(allocation: PaymentAllocation) -> dict[str, object]:
        return {"amount_paise": allocation.amount_paise, "currency": allocation.currency}

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_refunded(allocation: PaymentAllocation) -> dict[str, object]:
        return {"amount_paise": allocation.refunded_paise, "currency": allocation.currency}


class PaymentAttemptSerializer(serializers.ModelSerializer[PaymentAttempt]):
    checkout_id = serializers.UUIDField(read_only=True)
    booking_group_id = serializers.UUIDField(read_only=True)
    quote_id = serializers.UUIDField(read_only=True)
    amount = serializers.SerializerMethodField()
    allocations = PaymentAllocationSerializer(many=True, read_only=True)
    provider_public_key = serializers.SerializerMethodField()

    class Meta:
        model = PaymentAttempt
        fields = (
            "id",
            "checkout_id",
            "booking_group_id",
            "quote_id",
            "purpose",
            "provider",
            "provider_public_key",
            "provider_order_id",
            "status",
            "reconciliation_state",
            "failure_code",
            "version",
            "amount",
            "wallet_reserved_paise",
            "coins_burned",
            "coin_discount_paise",
            "coupon_discount_paise",
            "razorpay_amount_paise",
            "expires_at",
            "allocations",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    razorpay_amount_paise = serializers.SerializerMethodField()

    @staticmethod
    @extend_schema_field(serializers.IntegerField())
    def get_razorpay_amount_paise(attempt: PaymentAttempt) -> int:
        return attempt.gateway_amount_paise

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_amount(attempt: PaymentAttempt) -> dict[str, object]:
        return {"amount_paise": attempt.amount_paise, "currency": attempt.currency}

    @staticmethod
    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_provider_public_key(attempt: PaymentAttempt) -> str | None:
        if attempt.provider == "razorpay":
            return cast(str, settings.RAZORPAY_KEY_ID)
        return None


class RefundCreateSerializer(serializers.Serializer[dict[str, object]]):
    order_id = serializers.UUIDField()
    fulfilment_unit_ids = serializers.ListField(
        child=serializers.UUIDField(),
        allow_empty=False,
        max_length=20,
    )
    reason_code = serializers.SlugField(max_length=80)

    def validate_fulfilment_unit_ids(self, values: list[object]) -> list[object]:
        if len(values) != len(set(values)):
            raise serializers.ValidationError("Fulfilment Unit identifiers must be unique.")
        return values


class RefundAllocationSerializer(serializers.ModelSerializer[RefundAllocation]):
    payment_allocation_id = serializers.UUIDField(read_only=True)
    fulfilment_unit_id = serializers.UUIDField(
        source="payment_allocation.fulfilment_unit_id",
        read_only=True,
    )
    amount = serializers.SerializerMethodField()

    class Meta:
        model = RefundAllocation
        fields = ("id", "payment_allocation_id", "fulfilment_unit_id", "amount")
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_amount(allocation: RefundAllocation) -> dict[str, object]:
        return {
            "amount_paise": allocation.amount_paise,
            "currency": allocation.refund.currency,
        }


#: Roles whose members start a refund as staff rather than as the customer.
REFUND_STAFF_ROLE_CODES = frozenset({"operations", "finance"})


class RefundStartedByEnum(models.TextChoices):
    #: The system asked for it: a cancellation, a lapsed booking, money that arrived too late.
    AUTOMATIC = "AUTOMATIC", "Automatic"
    #: The customer's own action, such as cancelling a home visit.
    CUSTOMER = "CUSTOMER", "Customer"
    #: Someone in Operations or Finance, from the console.
    OPERATIONS = "OPERATIONS", "Operations"


def refund_started_by(refund: Refund) -> str:
    """Who set this refund going. Reads prefetched roles when the list view supplied them."""

    user = refund.requested_by
    if user is None:
        return RefundStartedByEnum.AUTOMATIC
    grants = user.userrole_set.all()
    if any(
        grant.revoked_at is None and grant.role.code in REFUND_STAFF_ROLE_CODES for grant in grants
    ):
        return RefundStartedByEnum.OPERATIONS
    return RefundStartedByEnum.CUSTOMER


class RefundSerializer(serializers.ModelSerializer[Refund]):
    order_id = serializers.UUIDField(read_only=True, allow_null=True)
    payment_attempt_id = serializers.UUIDField(read_only=True, allow_null=True)
    amount = serializers.SerializerMethodField()
    allocations = RefundAllocationSerializer(many=True, read_only=True)
    started_by = serializers.SerializerMethodField()
    paid_for = serializers.SerializerMethodField()
    cash_paise = serializers.SerializerMethodField(
        help_text="The money that goes back: `online_paise` and `wallet_paise` together."
    )
    online_paise = serializers.SerializerMethodField()
    wallet_paise = serializers.IntegerField(source="wallet_credit_paise", read_only=True)
    #: The replacement of a refund the provider refused.
    replaced_by_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = Refund
        fields = (
            "id",
            "order_id",
            "payment_attempt_id",
            "cash_paise",
            "online_paise",
            "wallet_paise",
            "coin_share_paise",
            "coupon_share_paise",
            "replaced_by_id",
            "status",
            "reason_code",
            "reconciliation_state",
            "failure_code",
            "provider_refund_id",
            "amount",
            "allocations",
            "started_by",
            "paid_for",
            "created_at",
            "submitted_at",
            "completed_at",
        )
        read_only_fields = fields

    @staticmethod
    def get_cash_paise(refund: Refund) -> int:
        return sum(refund_cash_parts(refund))

    @staticmethod
    def get_online_paise(refund: Refund) -> int:
        return refund_cash_parts(refund)[1]

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_amount(refund: Refund) -> dict[str, object]:
        return {"amount_paise": refund.amount_paise, "currency": refund.currency}

    @staticmethod
    @extend_schema_field(
        serializers.ChoiceField(
            choices=RefundStartedByEnum.choices,
            help_text=(
                "Who set the refund going: AUTOMATIC (the system, e.g. a cancellation), "
                "CUSTOMER (their own action) or OPERATIONS (staff, from the console)."
            ),
        )
    )
    def get_started_by(refund: Refund) -> str:
        return refund_started_by(refund)

    @staticmethod
    @extend_schema_field(
        serializers.ChoiceField(
            choices=PaymentAttempt.Purpose.choices,
            allow_null=True,
            help_text="What the refunded payment was for: its payment attempt's purpose.",
        )
    )
    def get_paid_for(refund: Refund) -> str | None:
        attempt = refund.payment_attempt
        return attempt.purpose if attempt is not None else None


class CustomerRefundSerializer(RefundSerializer):
    """The same refund for the Customer it belongs to, without our internal codes.

    The fields stay, so the shape is unchanged; the values that only mean something to Operations
    are blank.
    """

    def to_representation(self, instance: Refund) -> dict[str, Any]:
        data = super().to_representation(instance)
        data["failure_code"] = ""
        if instance.provider_refund_id.startswith(WALLET_REFUND_PREFIX):
            data["provider_refund_id"] = ""
        return data


class RefundReferenceSerializer(serializers.Serializer[object]):
    refund_id = serializers.CharField(
        read_only=True, help_text="Our reference for the refund, such as VSH-RF-3F9A2C71."
    )
    amount = serializers.SerializerMethodField()
    processed_at = serializers.DateTimeField(read_only=True, allow_null=True)

    @extend_schema_field(MoneySerializer)
    def get_amount(self, reference: Any) -> dict[str, object]:
        return {"amount_paise": reference.amount_paise, "currency": self.context["currency"]}


class RefundDetailSerializer(serializers.Serializer[RefundDetail]):
    """The refund of one visit, or of a payment that belongs to no visit."""

    fulfilment_unit_id = serializers.UUIDField(read_only=True, allow_null=True)
    status = serializers.ChoiceField(choices=RefundState.choices, read_only=True)
    billed = serializers.SerializerMethodField(
        help_text="What the visit was billed. Zero when it is not on record."
    )
    refund = serializers.SerializerMethodField(
        help_text="All money going back. Never includes a coupon or V Coins."
    )
    processed = serializers.SerializerMethodField(
        help_text="The part of `refund` that has been processed."
    )
    to_original_payment = serializers.SerializerMethodField()
    to_wallet = serializers.SerializerMethodField()
    coins_value = serializers.SerializerMethodField(
        help_text="What the V Coins share is worth. Returned as coins, never as money."
    )
    coins_returned = serializers.IntegerField(
        read_only=True, help_text="V Coins already given back. Zero until the refund is processed."
    )
    coupon_not_refunded = serializers.SerializerMethodField(
        help_text="The share a coupon paid for. Never paid out."
    )
    kept = serializers.SerializerMethodField(
        help_text="What was actually kept. Null when the records do not say why it was kept."
    )
    kept_reason = serializers.ChoiceField(
        choices=KeptReason.choices, read_only=True, allow_null=True
    )
    initiated_at = serializers.DateTimeField(read_only=True, allow_null=True)
    processed_at = serializers.DateTimeField(read_only=True, allow_null=True)
    references = serializers.SerializerMethodField()
    is_duplicate = serializers.BooleanField(
        read_only=True,
        help_text="True when this returns a second payment for a booking already paid for.",
    )

    @staticmethod
    def _money(detail: RefundDetail, paise: int) -> dict[str, object]:
        return {"amount_paise": paise, "currency": detail.currency}

    @extend_schema_field(MoneySerializer)
    def get_billed(self, detail: RefundDetail) -> dict[str, object]:
        return self._money(detail, detail.billed_paise)

    @extend_schema_field(MoneySerializer)
    def get_refund(self, detail: RefundDetail) -> dict[str, object]:
        return self._money(detail, detail.refund_paise)

    @extend_schema_field(MoneySerializer)
    def get_processed(self, detail: RefundDetail) -> dict[str, object]:
        return self._money(detail, detail.processed_paise)

    @extend_schema_field(MoneySerializer)
    def get_to_original_payment(self, detail: RefundDetail) -> dict[str, object]:
        return self._money(detail, detail.original_paise)

    @extend_schema_field(MoneySerializer)
    def get_to_wallet(self, detail: RefundDetail) -> dict[str, object]:
        return self._money(detail, detail.wallet_paise)

    @extend_schema_field(MoneySerializer)
    def get_coins_value(self, detail: RefundDetail) -> dict[str, object]:
        return self._money(detail, detail.coins_paise)

    @extend_schema_field(MoneySerializer)
    def get_coupon_not_refunded(self, detail: RefundDetail) -> dict[str, object]:
        return self._money(detail, detail.coupon_paise)

    @extend_schema_field(MoneySerializer(allow_null=True))
    def get_kept(self, detail: RefundDetail) -> dict[str, object] | None:
        return None if detail.kept_paise is None else self._money(detail, detail.kept_paise)

    @extend_schema_field(RefundReferenceSerializer(many=True))
    def get_references(self, detail: RefundDetail) -> list[dict[str, object]]:
        return cast(
            list[dict[str, object]],
            RefundReferenceSerializer(
                detail.references, many=True, context={"currency": detail.currency}
            ).data,
        )


class RefundSummarySerializer(serializers.Serializer[object]):
    """Where the money of a home booking is, Scheduled or Instant."""

    booking_group_id = serializers.UUIDField(read_only=True)
    status = serializers.ChoiceField(
        choices=RefundState.choices,
        read_only=True,
        help_text="The most urgent status of any visit.",
    )
    visits = RefundDetailSerializer(many=True, read_only=True)
    unassigned = RefundDetailSerializer(
        read_only=True,
        allow_null=True,
        help_text="A refund of a payment that never became a booking.",
    )


class RefundPageSerializer(serializers.Serializer[dict[str, object]]):
    """Cursor page envelope for Operations refund list.

    Declared rather than implied: drf-spectacular cannot see a paginator
    instantiated inside a plain APIView, so a bare array schema would publish
    a shape the view never sends.
    """

    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = RefundSerializer(many=True)


class BookingSerializer(serializers.ModelSerializer[Booking]):
    fulfilment_unit_id = serializers.UUIDField(read_only=True, allow_null=True)
    reservation_id = serializers.UUIDField(read_only=True)
    partner_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = Booking
        fields = (
            "id",
            "fulfilment_unit_id",
            "reservation_id",
            "partner_id",
            "scheduled_start",
            "estimated_duration_minutes",
            "created_at",
        )
        read_only_fields = fields


class TaxDocumentLineSerializer(serializers.ModelSerializer[TaxDocumentLine]):
    total = serializers.SerializerMethodField()
    tax = serializers.SerializerMethodField()

    class Meta:
        model = TaxDocumentLine
        fields = ("id", "position", "code", "label", "quantity", "total", "tax")
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_total(line: TaxDocumentLine) -> dict[str, object]:
        return {"amount_paise": line.total_paise, "currency": line.currency}

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_tax(line: TaxDocumentLine) -> dict[str, object]:
        return {"amount_paise": line.tax_paise, "currency": line.currency}


class TaxDocumentSerializer(serializers.ModelSerializer[TaxDocument]):
    number = serializers.SerializerMethodField()
    total = serializers.SerializerMethodField()
    #: What the document is called (contract 1.78.0) — "Payment receipt" until a GSTIN is
    #: configured, then "Tax invoice"; "Credit note" for a credit note. The same words the PDF
    #: prints, so a screen can never call a receipt an invoice.
    title = serializers.SerializerMethodField()
    lines = TaxDocumentLineSerializer(many=True, read_only=True)

    class Meta:
        model = TaxDocument
        fields = (
            "id",
            "kind",
            "title",
            "number",
            "legal_entity_code",
            "financial_year",
            "is_test",
            "issued_at",
            "total",
            "tax_snapshot",
            "lines",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.CharField())
    def get_number(document: TaxDocument) -> str:
        return f"{document.series}-{document.sequence}"

    @staticmethod
    @extend_schema_field(serializers.CharField())
    def get_title(document: TaxDocument) -> str:
        return booking_document_title(document.kind)

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_total(document: TaxDocument) -> dict[str, object]:
        return {
            "amount_paise": document.total_paise,
            "currency": str(document.tax_snapshot.get("currency", "INR")),
        }


class OrderSerializer(serializers.ModelSerializer[Order]):
    checkout_id = serializers.UUIDField(read_only=True)
    booking_group_id = serializers.UUIDField(read_only=True, allow_null=True)
    quote_id = serializers.UUIDField(read_only=True)
    total = serializers.SerializerMethodField()
    #: The payment this Order was made from, and its refunds (contract 1.169.0).
    payment_summary = PaymentSummaryField(load=summaries_of("payment_attempt_id"))
    bookings = BookingSerializer(many=True, read_only=True)
    tax_documents = TaxDocumentSerializer(many=True, read_only=True)

    class Meta:
        model = Order
        fields = (
            "id",
            "checkout_id",
            "booking_group_id",
            "quote_id",
            "status",
            "version",
            "total",
            "payment_summary",
            "bookings",
            "tax_documents",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_total(order: Order) -> dict[str, object]:
        return {"amount_paise": order.total_paise, "currency": order.currency}


class WebhookAcceptedSerializer(serializers.Serializer[dict[str, object]]):
    accepted = serializers.BooleanField(read_only=True)
    duplicate = serializers.BooleanField(read_only=True)


class PublishedCancellationBandSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField(read_only=True)
    condition_text = serializers.CharField(read_only=True)
    fee = MoneySerializer(read_only=True)


class PublishedCancellationPolicySerializer(serializers.Serializer[dict[str, object]]):
    """The cancellation ladder a booking made today is given (contract 1.78.0).

    For the public Refund & Cancellation page, so the page states the live amounts rather than a
    copy that goes stale. A booking keeps the version frozen onto its quote; this is what new
    bookings get.
    """

    code = serializers.CharField(read_only=True)
    version = serializers.IntegerField(read_only=True)
    effective_from = serializers.DateTimeField(read_only=True)
    bands = PublishedCancellationBandSerializer(many=True, read_only=True)
    #: How many hours before the visit it can still be moved free of charge.
    reschedule_free_notice_hours = serializers.IntegerField(read_only=True)
    #: How long after a visit is completed a quality problem can still be reported.
    quality_dispute_window_hours = serializers.IntegerField(read_only=True)

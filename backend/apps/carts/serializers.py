from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from typing import Any, cast
from uuid import UUID

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.carts.line_labels import service_line_label
from apps.carts.models import (
    BookingGroup,
    Cart,
    CartItem,
    CheckoutSession,
    FulfilmentPlan,
    FulfilmentPlanSet,
    FulfilmentUnit,
    FulfilmentUnitLine,
    PlanUnit,
    PlanUnitItem,
    Quote,
    QuoteLine,
    QuoteUnit,
    ServiceCompatibilityRule,
)
from apps.carts.pricing_preview import cart_price_summary
from apps.carts.services import (
    BookingWindow,
    BookingWindowDay,
    BookingWindows,
    InstantAvailability,
)
from apps.catalog.serializers import ServiceCardSerializer
from apps.commerce.models import Booking
from apps.commerce.services.payment_preview import PendingPayment, pending_payment
from apps.commerce.services.payment_summary import (
    PaymentSummary,
    booking_group_payment_summaries,
)
from apps.commerce.summary_serializers import PaymentSummaryField
from apps.locations.serializers import CustomerServiceAddressSerializer
from apps.partners.models import PartnerProfile
from apps.pricing.selectors import current_task_rate
from common.serializers import MoneySerializer


class CartItemInputSerializer(serializers.Serializer[dict[str, object]]):
    variant_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    scope = serializers.DictField(child=serializers.JSONField(), required=False, default=dict)
    replace_existing = serializers.BooleanField(required=False, default=False)


class CartItemSerializer(serializers.ModelSerializer[CartItem]):
    class Meta:
        model = CartItem
        fields = ("id", "variant_id", "quantity", "scope_schema_snapshot")
        read_only_fields = fields


class CartItemDetailSerializer(serializers.ModelSerializer[CartItem]):
    category_slug = serializers.CharField(
        source="variant.service.subcategory.category.slug",
        read_only=True,
        default="",
    )
    service_slug = serializers.CharField(source="variant.service.slug", read_only=True)
    service_name = serializers.CharField(source="variant.service.name", read_only=True)
    variant_name = serializers.CharField(source="variant.name", read_only=True)
    scope = serializers.SerializerMethodField()
    amount = serializers.SerializerMethodField()

    class Meta:
        model = CartItem
        fields = (
            "id",
            "version",
            "variant_id",
            "category_slug",
            "service_slug",
            "service_name",
            "variant_name",
            "quantity",
            "amount",
            "scope",
            "scope_schema_snapshot",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.DictField(child=serializers.JSONField()))
    def get_scope(item: CartItem) -> dict[str, object]:
        return {entry.code: entry.value for entry in item.scope_values.all()}

    @staticmethod
    @extend_schema_field(MoneySerializer(allow_null=True))
    def get_amount(item: CartItem) -> dict[str, object] | None:
        """What this line costs at today's rate, before the visit-level floor and fees.

        `None` when the variant has no live rate. A cart line that cannot be priced has no
        price; rendering ₹0 would tell somebody the work is free.
        """

        rate = current_task_rate(variant=item.variant, task_code=item.variant.service.slug)
        if rate is None:
            return None
        return {
            "amount_paise": rate.unit_price_paise * item.quantity,
            "currency": rate.currency,
        }


class CartMoneySerializer(serializers.Serializer[dict[str, object]]):
    amount_paise = serializers.IntegerField()
    currency = serializers.CharField()


class CartVisitEstimateSerializer(serializers.Serializer[dict[str, object]]):
    """One professional's visit in the cart, priced on its own.

    `key` is the same `scheduling_group_key` the slot picker and the plan-set command use, and
    `label` the same heading, so a client can line the cart's visits up with the checkout's
    without deciding for itself which services share a professional.
    """

    key = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    cart_item_ids = serializers.ListField(child=serializers.UUIDField())
    subtotal = CartMoneySerializer()
    minimum_visit_topup = CartMoneySerializer()
    platform_fee = CartMoneySerializer()
    tax_included = serializers.BooleanField()
    tax = CartMoneySerializer()
    total = CartMoneySerializer()


class CartPriceSummarySerializer(serializers.Serializer[dict[str, object]]):
    """What the cart costs right now, as an estimate.

    Named `estimate` on the wire and nowhere called a quote. A `Quote` needs an address and a
    chosen arrival window and is the only number anybody is held to; this applies the same
    per-visit rule (`apps.pricing.visit_price`) to what a cart actually knows, so the two agree
    unless something real differs.

    `visits` is the breakdown, one entry per professional; the top-level figures are their sums.
    `minimum_visit_topup` is published rather than folded into the subtotal, because a customer
    who sees a ₹49 floor added to a ₹29 job is owed the reason. `platform_fee_per_visit` is the
    flat fee every visit carries, published so the fee can be stated before checkout; null when
    the fee is a percentage of the visit instead.
    """

    visits = CartVisitEstimateSerializer(many=True)
    subtotal = CartMoneySerializer()
    minimum_visit_topup = CartMoneySerializer()
    platform_fee = CartMoneySerializer()
    platform_fee_per_visit = CartMoneySerializer(allow_null=True)
    # True: the GST is already inside `total`. False: it is added on top, and `tax` is part of it.
    tax_included = serializers.BooleanField()
    tax = CartMoneySerializer()
    total = CartMoneySerializer()


class CartSerializer(serializers.ModelSerializer[Cart]):
    items = serializers.SerializerMethodField()
    estimate = serializers.SerializerMethodField()

    class Meta:
        model = Cart
        fields = ("id", "version", "items", "estimate", "updated_at")
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(CartItemDetailSerializer(many=True))
    def get_items(cart: Cart) -> list[dict[str, object]]:
        items = (
            cart.items.filter(removed_at__isnull=True)
            .select_related("variant__service")
            .prefetch_related("scope_values")
        )
        return cast(list[dict[str, object]], CartItemDetailSerializer(items, many=True).data)

    @staticmethod
    @extend_schema_field(CartPriceSummarySerializer(allow_null=True))
    def get_estimate(cart: Cart) -> dict[str, object] | None:
        summary = cart_price_summary(cart)
        if summary is None:
            return None

        def money(paise: int) -> dict[str, object]:
            return {"amount_paise": paise, "currency": summary.currency}

        per_visit_fee = summary.platform_fee_per_visit_paise
        return {
            "visits": [
                {
                    "key": visit.key,
                    "label": visit.label,
                    "cart_item_ids": list(visit.cart_item_ids),
                    "subtotal": money(visit.price.task_subtotal_paise),
                    "minimum_visit_topup": money(visit.price.minimum_adjustment_paise),
                    "platform_fee": money(visit.price.platform_fee_paise),
                    "tax_included": visit.price.tax_inclusive,
                    "tax": money(visit.price.tax_paise),
                    "total": money(visit.price.total_paise),
                }
                for visit in summary.visits
            ],
            "subtotal": money(summary.task_subtotal_paise),
            "minimum_visit_topup": money(summary.minimum_visit_adjustment_paise),
            "platform_fee": money(summary.platform_fee_paise),
            "platform_fee_per_visit": None if per_visit_fee is None else money(per_visit_fee),
            "tax_included": summary.tax_inclusive,
            "tax": money(summary.tax_paise),
            "total": money(summary.total_paise),
        }


class CartItemCreateSerializer(serializers.Serializer[dict[str, object]]):
    expected_cart_version = serializers.IntegerField(min_value=1)
    variant_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    scope = serializers.DictField(child=serializers.JSONField(), required=False, default=dict)


class CartItemUpdateSerializer(serializers.Serializer[dict[str, object]]):
    expected_cart_version = serializers.IntegerField(min_value=1)
    expected_item_version = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1)
    scope = serializers.DictField(child=serializers.JSONField(), required=False, default=dict)


class CartItemRemoveSerializer(serializers.Serializer[dict[str, object]]):
    expected_cart_version = serializers.IntegerField(min_value=1)
    expected_item_version = serializers.IntegerField(min_value=1)


class CartMergeDecisionSerializer(serializers.Serializer[dict[str, object]]):
    session_item_id = serializers.UUIDField()
    action = serializers.ChoiceField(choices=("KEEP_CUSTOMER", "KEEP_SESSION", "KEEP_BOTH"))


class CartMergeSerializer(serializers.Serializer[dict[str, object]]):
    expected_customer_cart_version = serializers.IntegerField(min_value=1)
    expected_session_cart_version = serializers.IntegerField(min_value=1)
    decisions = CartMergeDecisionSerializer(many=True)


class CompatibilityRuleSerializer(serializers.ModelSerializer[ServiceCompatibilityRule]):
    left_service_name = serializers.CharField(source="left_variant.service.name", read_only=True)
    left_variant_name = serializers.CharField(source="left_variant.name", read_only=True)
    right_service_name = serializers.CharField(source="right_variant.service.name", read_only=True)
    right_variant_name = serializers.CharField(source="right_variant.name", read_only=True)
    created_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    reviewed_by_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = ServiceCompatibilityRule
        fields = (
            "id",
            "left_variant_id",
            "left_service_name",
            "left_variant_name",
            "right_variant_id",
            "right_service_name",
            "right_variant_name",
            "version",
            "mode",
            "dependency",
            "conditions",
            "effective_from",
            "effective_to",
            "lifecycle_status",
            "change_reason",
            "created_by_id",
            "reviewed_by_id",
            "reviewed_at",
            "review_reason",
            "created_at",
        )
        read_only_fields = fields


class CompatibilityRuleListQuerySerializer(serializers.Serializer[dict[str, object]]):
    lifecycle_status = serializers.ChoiceField(
        choices=ServiceCompatibilityRule.LifecycleStatus.choices,
        required=False,
    )
    variant_id = serializers.UUIDField(required=False)


class CompatibilityRuleDraftSerializer(serializers.Serializer[dict[str, object]]):
    left_variant_id = serializers.UUIDField()
    right_variant_id = serializers.UUIDField()
    mode = serializers.ChoiceField(choices=ServiceCompatibilityRule.Mode.choices)
    dependency = serializers.ChoiceField(
        choices=ServiceCompatibilityRule.Dependency.choices,
        default=ServiceCompatibilityRule.Dependency.NONE,
    )
    conditions = serializers.DictField(child=serializers.JSONField(), required=False, default=dict)
    effective_from = serializers.DateTimeField()
    effective_to = serializers.DateTimeField(required=False, allow_null=True, default=None)
    change_reason = serializers.CharField(min_length=10, max_length=500)

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        if attrs["left_variant_id"] == attrs["right_variant_id"]:
            raise serializers.ValidationError("Choose two different variants.")
        effective_to = attrs.get("effective_to")
        effective_from = cast(datetime, attrs["effective_from"])
        if effective_to is not None and cast(datetime, effective_to) <= effective_from:
            raise serializers.ValidationError(
                {"effective_to": "Must be later than effective_from."}
            )
        if (
            attrs["mode"] == ServiceCompatibilityRule.Mode.PARALLEL_ALLOWED
            and attrs["dependency"] != ServiceCompatibilityRule.Dependency.NONE
        ):
            raise serializers.ValidationError(
                {"dependency": "Parallel rules cannot declare an ordering dependency."}
            )
        return attrs


class CompatibilityRuleReviewSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)
    review_reason = serializers.CharField(min_length=10, max_length=500)


class CompatibilityRuleRetireSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(min_length=10, max_length=500)


class CompatibilityRulePageSerializer(serializers.Serializer[dict[str, object]]):
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = CompatibilityRuleSerializer(many=True)


class CartSuggestionsSerializer(serializers.Serializer[dict[str, object]]):
    """Services one Partner could add to a visit this cart already has.

    `suggestions` reuses the catalog's own `ServiceCard`, so the cart renders the
    same card the catalog does rather than a second, drifting shape. An empty list
    is a real answer and the client renders nothing for it.
    """

    cart_version = serializers.IntegerField()
    suggestions = ServiceCardSerializer(many=True)


class SchedulingGroupsRequestSerializer(serializers.Serializer[dict[str, object]]):
    address_id = serializers.UUIDField()
    expected_cart_version = serializers.IntegerField(min_value=1)


class SchedulingGroupSerializer(serializers.Serializer[dict[str, object]]):
    """One separately-schedulable visit.

    `key` is opaque to the client and is sent back with the chosen start. It
    identifies the visit by its membership, so a cart edit produces different keys
    and the server can refuse a schedule aimed at visits that no longer exist.
    """

    key = serializers.CharField()
    # `label` shadows `Field.label`; the same ignore is used by `QuoteLineSerializer`
    # and the catalog's own label field for exactly this DRF/mypy clash.
    label = serializers.CharField()  # type: ignore[assignment]
    estimated_duration_minutes = serializers.IntegerField()
    cart_item_ids = serializers.ListField(child=serializers.UUIDField())


class SchedulingGroupsSerializer(serializers.Serializer[dict[str, object]]):
    cart_version = serializers.IntegerField()
    groups = SchedulingGroupSerializer(many=True)


class PreferredStartSerializer(serializers.Serializer[dict[str, object]]):
    """One visit's chosen start, keyed by the scheduling group it belongs to."""

    group_key = serializers.CharField(max_length=64)
    starts_at = serializers.DateTimeField()


class FulfilmentPlanSetCreateSerializer(serializers.Serializer[dict[str, object]]):
    """Plan a cart against one start time **per visit**.

    `preferred_starts` replaced a single `preferred_start` in 1.18.0. One time for
    the whole cart made "electrician on Monday, salon on Friday" inexpressible:
    every unit was derived by cascading a single clock forward.

    Every group the server publishes must carry a start, and no group may carry
    two. A missing one is refused rather than defaulted, because defaulting picks
    a time on the Customer's behalf for work they never scheduled.
    """

    address_id = serializers.UUIDField()
    expected_cart_version = serializers.IntegerField(min_value=1)
    booking_mode = serializers.ChoiceField(
        choices=("INSTANT", "SCHEDULED"),
        default="SCHEDULED",
        required=False,
    )
    preferred_starts = PreferredStartSerializer(many=True, required=False, allow_empty=True)

    @staticmethod
    def validate_preferred_starts(
        value: list[dict[str, object]] | None,
    ) -> list[dict[str, object]]:
        if not value:
            return []
        keys = [entry["group_key"] for entry in value]
        if len(keys) != len(set(keys)):
            raise serializers.ValidationError("Each visit may be given only one start time.")
        return value

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        mode = attrs.get("booking_mode", "SCHEDULED")
        starts = attrs.get("preferred_starts")
        if mode == "SCHEDULED" and not starts:
            raise serializers.ValidationError(
                {"preferred_starts": ["This field is required for scheduled bookings."]}
            )
        return attrs


class PlanUnitItemSerializer(serializers.ModelSerializer[PlanUnitItem]):
    cart_item_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = PlanUnitItem
        fields = (
            "id",
            "cart_item_id",
            "cart_item_version",
            "position",
            "quantity",
            "estimated_duration_minutes",
            "variant_snapshot",
            "scope_snapshot",
            "configuration_snapshot",
        )
        read_only_fields = fields


class PlanUnitSerializer(serializers.ModelSerializer[PlanUnit]):
    items = PlanUnitItemSerializer(many=True, read_only=True)
    starts_at = serializers.DateTimeField(source="requested_start", read_only=True)
    ends_at = serializers.SerializerMethodField()
    subtotal = serializers.SerializerMethodField()
    minimum_visit_adjustment = serializers.SerializerMethodField()
    platform_fee_allocation = serializers.SerializerMethodField()
    tax_included = serializers.BooleanField(source="tax_inclusive", read_only=True)
    tax = serializers.SerializerMethodField()
    total = serializers.SerializerMethodField()

    class Meta:
        model = PlanUnit
        fields = (
            "id",
            "position",
            "starts_at",
            "ends_at",
            "arrival_window_minutes",
            "estimated_duration_minutes",
            "items",
            "reason_codes",
            "subtotal",
            "minimum_visit_adjustment",
            "platform_fee_allocation",
            "tax_included",
            "tax",
            "total",
        )
        read_only_fields = fields

    @staticmethod
    def _money(unit: PlanUnit, amount_paise: int) -> dict[str, object]:
        return {"amount_paise": amount_paise, "currency": unit.currency}

    @staticmethod
    @extend_schema_field(serializers.DateTimeField())
    def get_ends_at(unit: PlanUnit) -> str:
        return (unit.requested_start + timedelta(minutes=unit.arrival_window_minutes)).isoformat()

    @extend_schema_field(MoneySerializer)
    def get_subtotal(self, unit: PlanUnit) -> dict[str, object]:
        return self._money(unit, unit.task_subtotal_paise + unit.minimum_visit_adjustment_paise)

    @extend_schema_field(MoneySerializer)
    def get_minimum_visit_adjustment(self, unit: PlanUnit) -> dict[str, object]:
        return self._money(unit, unit.minimum_visit_adjustment_paise)

    @extend_schema_field(MoneySerializer)
    def get_platform_fee_allocation(self, unit: PlanUnit) -> dict[str, object]:
        return self._money(unit, unit.platform_fee_allocation_paise)

    @extend_schema_field(MoneySerializer)
    def get_tax(self, unit: PlanUnit) -> dict[str, object]:
        return self._money(unit, unit.tax_paise)

    @extend_schema_field(MoneySerializer)
    def get_total(self, unit: PlanUnit) -> dict[str, object]:
        return self._money(unit, unit.total_paise)


class FulfilmentPlanSerializer(serializers.ModelSerializer[FulfilmentPlan]):
    units = PlanUnitSerializer(many=True, read_only=True)
    subtotal = serializers.SerializerMethodField()
    platform_fee = serializers.SerializerMethodField()
    tax_included = serializers.BooleanField(source="tax_inclusive", read_only=True)
    tax = serializers.SerializerMethodField()
    total = serializers.SerializerMethodField()

    class Meta:
        model = FulfilmentPlan
        fields = (
            "id",
            "rank",
            "structure",
            "confirmation_policy",
            "is_recommended",
            "professional_count",
            "visit_count",
            "decisive_reasons",
            "units",
            "subtotal",
            "platform_fee",
            "tax_included",
            "tax",
            "total",
        )
        read_only_fields = fields

    @staticmethod
    def _money(plan: FulfilmentPlan, amount_paise: int) -> dict[str, object]:
        return {"amount_paise": amount_paise, "currency": plan.currency}

    @extend_schema_field(MoneySerializer)
    def get_subtotal(self, plan: FulfilmentPlan) -> dict[str, object]:
        return self._money(
            plan,
            plan.task_subtotal_paise + plan.minimum_visit_adjustment_paise,
        )

    @extend_schema_field(MoneySerializer)
    def get_platform_fee(self, plan: FulfilmentPlan) -> dict[str, object]:
        return self._money(plan, plan.platform_fee_paise)

    @extend_schema_field(MoneySerializer)
    def get_tax(self, plan: FulfilmentPlan) -> dict[str, object]:
        return self._money(plan, plan.tax_paise)

    @extend_schema_field(MoneySerializer)
    def get_total(self, plan: FulfilmentPlan) -> dict[str, object]:
        return self._money(plan, plan.total_paise)


class FulfilmentPlanSetSerializer(serializers.ModelSerializer[FulfilmentPlanSet]):
    server_now = serializers.SerializerMethodField()
    booking_mode = serializers.SerializerMethodField()
    plans = FulfilmentPlanSerializer(many=True, read_only=True)

    class Meta:
        model = FulfilmentPlanSet
        fields = (
            "id",
            "cart_version",
            "status",
            "booking_mode",
            "server_now",
            "expires_at",
            "plans",
            "created_at",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(_plan_set: FulfilmentPlanSet) -> str:
        return timezone.now().isoformat()

    @staticmethod
    @extend_schema_field(serializers.CharField())
    def get_booking_mode(plan_set: FulfilmentPlanSet) -> str:
        snapshot = plan_set.planning_snapshot or {}
        return str(snapshot.get("booking_mode", "SCHEDULED"))


class PlanQuoteCreateSerializer(serializers.Serializer[dict[str, object]]):
    plan_id = serializers.UUIDField()


class GroupQuoteLineSerializer(serializers.ModelSerializer[QuoteLine]):
    amount = serializers.SerializerMethodField()
    cart_item_id = serializers.UUIDField(source="plan_unit_item.cart_item_id", read_only=True)

    class Meta:
        model = QuoteLine
        fields = (
            "id",
            "position",
            "kind",
            "code",
            "label",
            "quantity",
            "cart_item_id",
            "amount",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_amount(line: QuoteLine) -> dict[str, object]:
        return {"amount_paise": line.amount_paise, "currency": line.currency}


class GroupQuoteUnitSerializer(serializers.ModelSerializer[QuoteUnit]):
    lines = GroupQuoteLineSerializer(many=True, read_only=True)
    starts_at = serializers.DateTimeField(source="requested_start", read_only=True)
    ends_at = serializers.SerializerMethodField()
    tax_included = serializers.BooleanField(source="tax_inclusive", read_only=True)
    total = serializers.SerializerMethodField()

    class Meta:
        model = QuoteUnit
        fields = (
            "id",
            "position",
            "starts_at",
            "ends_at",
            "arrival_window_minutes",
            "estimated_duration_minutes",
            "lines",
            "tax_included",
            "total",
            "cancellation_policy_snapshot",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.DateTimeField())
    def get_ends_at(unit: QuoteUnit) -> str:
        return (unit.requested_start + timedelta(minutes=unit.arrival_window_minutes)).isoformat()

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_total(unit: QuoteUnit) -> dict[str, object]:
        return {"amount_paise": unit.total_paise, "currency": unit.currency}


class GroupQuoteSerializer(serializers.ModelSerializer[Quote]):
    server_now = serializers.SerializerMethodField()
    plan_id = serializers.UUIDField(source="fulfilment_plan_id", read_only=True)
    plan_set_id = serializers.UUIDField(source="fulfilment_plan.plan_set_id", read_only=True)
    structure = serializers.CharField(source="fulfilment_plan.structure", read_only=True)
    confirmation_policy = serializers.CharField(
        source="fulfilment_plan.confirmation_policy",
        read_only=True,
    )
    units = GroupQuoteUnitSerializer(many=True, read_only=True)
    tax_included = serializers.BooleanField(source="tax_inclusive", read_only=True)
    total = serializers.SerializerMethodField()

    class Meta:
        model = Quote
        fields = (
            "id",
            "version",
            "status",
            "cart_version",
            "plan_set_id",
            "plan_id",
            "structure",
            "confirmation_policy",
            "server_now",
            "expires_at",
            "units",
            "tax_included",
            "total",
            "created_at",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(_quote: Quote) -> str:
        return timezone.now().isoformat()

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_total(quote: Quote) -> dict[str, object]:
        return {"amount_paise": quote.total_paise, "currency": quote.currency}


class QuoteCreateSerializer(serializers.Serializer[dict[str, object]]):
    address_id = serializers.UUIDField()
    window_id = serializers.CharField(max_length=1000)


class BookingWindowsRequestSerializer(serializers.Serializer[dict[str, object]]):
    address_id = serializers.UUIDField()
    group_key = serializers.CharField(required=False, allow_blank=False)


class BookingWindowSerializer(serializers.Serializer[BookingWindow]):
    id = serializers.CharField(read_only=True)
    starts_at = serializers.DateTimeField(read_only=True)
    ends_at = serializers.DateTimeField(read_only=True)
    is_available = serializers.BooleanField(read_only=True)
    unavailable_reason = serializers.ChoiceField(
        choices=("PAST", "TOO_SOON", "OUTSIDE_OPERATING_WINDOW", "NO_CAPACITY"),
        read_only=True,
        allow_null=True,
    )
    capacity = serializers.IntegerField(read_only=True)


class BookingWindowDaySerializer(serializers.Serializer[BookingWindowDay]):
    date = serializers.DateField(read_only=True)
    is_today = serializers.BooleanField(read_only=True)
    windows = BookingWindowSerializer(many=True, read_only=True)


class InstantAvailabilitySerializer(serializers.Serializer[InstantAvailability]):
    is_available = serializers.BooleanField(read_only=True)
    earliest_starts_at = serializers.DateTimeField(read_only=True, allow_null=True)
    eta_minutes = serializers.IntegerField(read_only=True, allow_null=True)
    unavailable_reason = serializers.CharField(read_only=True, allow_null=True)


class BookingWindowsSerializer(serializers.Serializer[BookingWindows]):
    server_now = serializers.DateTimeField(read_only=True)
    estimated_duration_minutes = serializers.IntegerField(read_only=True)
    availability_is_preliminary = serializers.BooleanField(read_only=True)
    timezone = serializers.CharField(read_only=True)
    instant = InstantAvailabilitySerializer(read_only=True)
    days = BookingWindowDaySerializer(many=True, read_only=True)


class QuoteLineSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField(read_only=True)
    label = serializers.CharField(read_only=True)  # type: ignore[assignment]
    amount = MoneySerializer(read_only=True)


class QuoteTaxSerializer(QuoteLineSerializer):
    included_in_total = serializers.BooleanField(read_only=True)


class CancellationBandSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField(read_only=True)
    condition_text = serializers.CharField(read_only=True)
    fee = MoneySerializer(read_only=True)


class CancellationPolicySerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField(read_only=True)
    version = serializers.IntegerField(read_only=True)
    bands = CancellationBandSerializer(many=True, read_only=True)
    #: How many hours before the visit it can still be moved, free of charge.
    #:
    #: Published beside the cancellation ladder because it is the same disclosure and the same
    #: moment: F2 requires the Customer be told what changing their mind costs *before* they
    #: pay, and "you can move it instead" is half of that answer. It sits on the policy object
    #: rather than in frontend copy for the reason the bands do — copy in the browser is the
    #: half that goes stale when the number moves.
    reschedule_free_notice_hours = serializers.IntegerField(read_only=True)


class QuoteArrivalWindowSerializer(serializers.Serializer[dict[str, object]]):
    id = serializers.CharField(read_only=True)
    starts_at = serializers.DateTimeField(read_only=True)
    ends_at = serializers.DateTimeField(read_only=True)


class QuoteSerializer(serializers.ModelSerializer[Quote]):
    server_now = serializers.SerializerMethodField()
    lines = serializers.SerializerMethodField()
    subtotal = serializers.SerializerMethodField()
    platform_fee = serializers.SerializerMethodField()
    tax_included = serializers.BooleanField(source="tax_inclusive", read_only=True)
    tax = serializers.SerializerMethodField()
    total = serializers.SerializerMethodField()
    arrival_window = serializers.SerializerMethodField()
    cancellation_policy = serializers.SerializerMethodField()

    class Meta:
        model = Quote
        fields = (
            "id",
            "version",
            "server_now",
            "expires_at",
            "estimated_duration_minutes",
            "arrival_window",
            "lines",
            "subtotal",
            "platform_fee",
            "tax_included",
            "tax",
            "total",
            "cancellation_policy",
            "created_at",
        )
        read_only_fields = fields

    @staticmethod
    def _money(quote: Quote, amount_paise: int) -> dict[str, object]:
        return {"amount_paise": amount_paise, "currency": quote.currency}

    @staticmethod
    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(_quote: Quote) -> str:
        return timezone.now().isoformat()

    @extend_schema_field(QuoteLineSerializer(many=True))
    def get_lines(self, quote: Quote) -> list[dict[str, object]]:
        rate = cast(dict[str, Any], quote.task_rate_snapshot)
        inputs = cast(dict[str, Any], quote.quote_inputs_snapshot)
        quantity = int(inputs["quantity"])
        task_code = str(rate["task_code"])
        label = str(rate["label"])
        lines: list[dict[str, object]] = [
            {
                "code": f"task.{task_code}",
                "label": service_line_label(label, quantity),
                "amount": self._money(quote, quote.task_subtotal_paise),
            },
        ]
        # Only when it actually tops something up. This line used to be non-zero on most quotes,
        # so always emitting it was harmless; lowering the minimum visit charge to ₹49 put every
        # current service above the floor, which would have put a ₹0 line on every bill. A
        # charge of nothing is not a charge, and a customer reading one is being asked to work
        # out that it means nothing.
        if quote.minimum_visit_adjustment_paise > 0:
            lines.append(
                {
                    "code": "minimum_visit_topup",
                    "label": "Minimum visit charge top-up",
                    "amount": self._money(quote, quote.minimum_visit_adjustment_paise),
                }
            )
        return lines

    @extend_schema_field(MoneySerializer)
    def get_subtotal(self, quote: Quote) -> dict[str, object]:
        return self._money(
            quote,
            quote.task_subtotal_paise + quote.minimum_visit_adjustment_paise,
        )

    @extend_schema_field(QuoteLineSerializer)
    def get_platform_fee(self, quote: Quote) -> dict[str, object]:
        return {
            "code": "platform_fee",
            "label": "Platform fee",
            "amount": self._money(quote, quote.platform_fee_paise),
        }

    @extend_schema_field(QuoteTaxSerializer)
    def get_tax(self, quote: Quote) -> dict[str, object]:
        return {
            "code": "tax.gst",
            "label": "GST (included in total)"
            if quote.tax_inclusive
            else "GST (added to the total)",
            "amount": self._money(quote, quote.tax_paise),
            "included_in_total": quote.tax_inclusive,
        }

    @extend_schema_field(MoneySerializer)
    def get_total(self, quote: Quote) -> dict[str, object]:
        return self._money(quote, quote.total_paise)

    @extend_schema_field(QuoteArrivalWindowSerializer)
    def get_arrival_window(self, quote: Quote) -> dict[str, object]:
        return {
            "id": quote.arrival_window_id,
            "starts_at": quote.requested_start,
            "ends_at": quote.requested_start + timedelta(minutes=quote.arrival_window_minutes),
        }

    @extend_schema_field(CancellationPolicySerializer)
    def get_cancellation_policy(self, quote: Quote) -> dict[str, object]:
        snapshot = cast(dict[str, Any], quote.cancellation_policy_snapshot)
        return {
            "code": snapshot["code"],
            "version": snapshot["version"],
            "reschedule_free_notice_hours": settings.M1_RESCHEDULE_FREE_NOTICE_HOURS,
            "bands": [
                {
                    "code": band["code"],
                    "condition_text": band["condition_text"],
                    "fee": self._money(quote, int(band["fee_paise"])),
                }
                for band in cast(list[dict[str, Any]], snapshot["bands"])
            ],
        }


class CheckoutCreateSerializer(serializers.Serializer[dict[str, object]]):
    quote_id = serializers.UUIDField()
    coupon_code = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    expected_to_pay_paise = serializers.IntegerField(min_value=0, required=False)


class AssistedCheckoutCreateSerializer(serializers.Serializer[dict[str, object]]):
    customer_id = serializers.UUIDField()
    quote_id = serializers.UUIDField()
    consent_purpose = serializers.SlugField(max_length=100)
    consent_version = serializers.CharField(max_length=100)


class FulfilmentUnitLineSerializer(serializers.ModelSerializer[FulfilmentUnitLine]):
    amount = serializers.SerializerMethodField()

    class Meta:
        model = FulfilmentUnitLine
        fields = ("id", "position", "kind", "code", "label", "quantity", "amount")
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_amount(line: FulfilmentUnitLine) -> dict[str, object]:
        return {"amount_paise": line.amount_paise, "currency": line.currency}


def _professional_headline(partner: PartnerProfile) -> str:
    """A one-line credential: what this Partner is approved to do.

    Built from their active service links rather than a free-text title, so it
    cannot claim a skill Operations has not approved. Empty when they have none,
    and the view renders nothing rather than an empty pair of quotes.
    """
    names = sorted(
        {link.variant.service.name for link in partner.service_links.all() if link.is_active}
    )
    if not names:
        return ""
    return names[0] if len(names) == 1 else f"{names[0]} +{len(names) - 1} more"


class AssignedProfessionalSerializer(serializers.Serializer[dict[str, object]]):
    """The person coming, as the Customer may see them.

    Deliberately thin. A Partner's phone number, documents and application are
    theirs; what a Customer needs is who is arriving and what they do. There is
    no rating here because the platform has no review model yet — publishing a
    number with nothing behind it would be worse than publishing none.
    """

    display_name = serializers.CharField()
    #: What they are approved to do, for a one-line credential under the name.
    headline = serializers.CharField(allow_blank=True)
    experience_years = serializers.IntegerField(allow_null=True)
    experience_band = serializers.CharField(allow_blank=True)


class FulfilmentUnitSerializer(serializers.ModelSerializer[FulfilmentUnit]):
    lines = FulfilmentUnitLineSerializer(many=True, read_only=True)
    starts_at = serializers.DateTimeField(source="requested_start", read_only=True)
    total = serializers.SerializerMethodField()
    state_deadline = serializers.SerializerMethodField()
    booking_id = serializers.SerializerMethodField()
    professional = serializers.SerializerMethodField()
    booking_status = serializers.SerializerMethodField()

    class Meta:
        model = FulfilmentUnit
        fields = (
            "id",
            "position",
            "status",
            "version",
            "starts_at",
            "arrival_window_minutes",
            "estimated_duration_minutes",
            "state_deadline",
            "booking_id",
            "booking_status",
            "professional",
            "lines",
            "total",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.ChoiceField(choices=Booking.Status.choices, allow_null=True))
    def get_booking_status(unit: FulfilmentUnit) -> str | None:
        """How far the actual visit has got.

        A unit's own status stops at `BOOKED` — everything after that (`EN_ROUTE`,
        `ARRIVED`, `IN_PROGRESS`, `COMPLETED`) belongs to the Booking. Without
        this the group screen can say a visit is booked but never that somebody is
        on their way, which is the only question a Customer waiting at home is
        actually asking.

        `null` until the unit becomes a Booking at capture.
        """
        booking = getattr(unit, "booking", None)
        return None if booking is None else str(booking.status)

    @staticmethod
    @extend_schema_field(AssignedProfessionalSerializer(allow_null=True))
    def get_professional(unit: FulfilmentUnit) -> dict[str, object] | None:
        """Who is coming, once somebody actually is.

        `null` until a Booking exists — before capture nobody is assigned, and a
        placeholder professional is exactly the kind of invented certainty that
        makes a Customer plan around a person who may never turn up.

        Read from the Booking rather than a held Reservation for the same reason:
        a reservation can still be released, and the Customer should not be shown
        a name that is not yet a commitment.

        `RECOVERY_REQUIRED` is `null` too, and for the strongest version of that
        reason. `Booking.partner` still points at whoever stepped back — the column
        is only rewritten when a replacement is adopted — so publishing it while a
        replacement is being searched for shows the Customer a card reading "Home
        Cleaning Pro" directly under a badge reading "Assigning a new professional".
        The two contradict each other and the card is the one that is wrong.
        """
        booking = getattr(unit, "booking", None)
        if booking is None or booking.status == Booking.Status.RECOVERY_REQUIRED:
            return None
        partner = booking.partner
        return {
            "display_name": partner.display_name,
            "headline": _professional_headline(partner),
            "experience_years": partner.experience_years,
            "experience_band": partner.experience_band,
        }

    @staticmethod
    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_booking_id(unit: FulfilmentUnit) -> str | None:
        """The visit this unit became, once it was paid for.

        Without this the whole post-payment surface is unreachable. Every 1.16.0
        Customer command is keyed by `booking_id`, and the only projection that lists a
        Customer's units is this one — so a group detail could describe three visits and
        offer no way to open any of them. That is the identical break proposal 0011 fixed
        for payment: `recovery_action` said `PAYMENT_REQUIRED` while the group published
        neither `checkout_id` nor `checkout_version` to act on it with.

        Null before capture, and correctly so: a unit that is still being matched has no
        Booking, and inventing an id for one would be inventing a visit.
        """

        booking = getattr(unit, "booking", None)
        return None if booking is None else str(booking.id)

    @staticmethod
    @extend_schema_field(MoneySerializer)
    def get_total(unit: FulfilmentUnit) -> dict[str, object]:
        return {"amount_paise": unit.total_paise, "currency": unit.currency}

    @staticmethod
    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_state_deadline(unit: FulfilmentUnit) -> str | None:
        live_offers = [
            offer
            for offer in unit.offers.all()
            if offer.status in ("OFFERED", "ACCEPTED_PENDING_UNDO")
        ]
        deadlines: list[datetime] = []
        for offer in live_offers:
            deadline = (
                offer.undo_deadline if offer.status == "ACCEPTED_PENDING_UNDO" else offer.expires_at
            )
            if deadline is not None:
                deadlines.append(deadline)
        reservation = next(
            (r for r in unit.reservations.all() if r.status in ("TENTATIVE", "CONFIRMED")),
            None,
        )
        if reservation is not None:
            deadlines.append(reservation.expires_at)
        return min(deadlines).isoformat() if deadlines else None


class PendingPaymentSerializer(serializers.Serializer[PendingPayment]):
    """What a booking that is not paid yet will ask for. Never evidence of a payment."""

    currency = serializers.CharField(read_only=True)
    bill_paise = serializers.IntegerField(read_only=True)
    coupon_code = serializers.CharField(read_only=True, allow_blank=True)
    coupon_discount_paise = serializers.IntegerField(read_only=True)
    coupon_error = serializers.CharField(
        read_only=True,
        allow_blank=True,
        help_text="Why the chosen coupon no longer applies. `to_pay_paise` is then without it.",
    )
    payment_attempt_id = serializers.UUIDField(read_only=True, allow_null=True)
    to_pay_paise = serializers.IntegerField(read_only=True)


def _group_payment_summaries(groups: Sequence[BookingGroup]) -> Mapping[UUID, PaymentSummary]:
    return booking_group_payment_summaries([group.id for group in groups])


class BookingGroupSerializer(serializers.ModelSerializer[BookingGroup]):
    units = FulfilmentUnitSerializer(many=True, read_only=True)
    #: Where the visits are. Only ever served to the Customer who booked.
    service_address = CustomerServiceAddressSerializer(source="address", read_only=True)
    server_now = serializers.SerializerMethodField()
    recovery_action = serializers.SerializerMethodField()
    next_transition_at = serializers.SerializerMethodField()
    checkout_id = serializers.SerializerMethodField()
    checkout_version = serializers.SerializerMethodField()
    pending_payment = serializers.SerializerMethodField()
    payment_summary = PaymentSummaryField(load=_group_payment_summaries)
    order_id = serializers.SerializerMethodField()

    class Meta:
        model = BookingGroup
        fields = (
            "id",
            "status",
            "booking_mode",
            "version",
            "confirmation_policy",
            "expires_at",
            "server_now",
            "recovery_action",
            "next_transition_at",
            "checkout_id",
            "checkout_version",
            "pending_payment",
            "payment_summary",
            "order_id",
            "service_address",
            "units",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    @staticmethod
    @extend_schema_field(serializers.DateTimeField())
    def get_server_now(_group: BookingGroup) -> str:
        return timezone.now().isoformat()

    @staticmethod
    @extend_schema_field(
        serializers.ChoiceField(choices=("WAIT", "PAYMENT_REQUIRED", "REPLAN", "NONE"))
    )
    def get_recovery_action(group: BookingGroup) -> str:
        if group.status in (
            BookingGroup.Status.CONFIRMED,
            BookingGroup.Status.MATCHING,
            BookingGroup.Status.PARTIALLY_HELD,
            BookingGroup.Status.ALL_UNITS_HELD,
        ):
            return "WAIT"
        if group.status == BookingGroup.Status.PAYMENT_PENDING:
            return "PAYMENT_REQUIRED"
        if group.status == BookingGroup.Status.REPLAN_REQUIRED:
            return "REPLAN"
        return "NONE"

    @staticmethod
    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_checkout_id(group: BookingGroup) -> str | None:
        """The CheckoutSession to pay against (proposal 0011).

        `recovery_action` can say `PAYMENT_REQUIRED`, but the command it points at
        needs a checkout id and there is no `GET /checkouts/{id}/` to look one up.
        Without this the instruction is unexecutable outside the tab that created
        the checkout, and the reservation expires while the client holds nothing.

        Django's reverse one-to-one descriptor raises a `DoesNotExist` that also
        subclasses `AttributeError`, so `getattr(..., None)` is the supported way
        to say "there may not be one" without a try/except.
        """
        checkout = getattr(group, "checkout", None)
        return None if checkout is None else str(checkout.id)

    @staticmethod
    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_checkout_version(group: BookingGroup) -> int | None:
        """Sent back as `expected_checkout_version`.

        Travels with the id deliberately. Publishing one without the other would
        force clients to guess a version, which defeats the guard that stops a
        payment being raised against a checkout that has since moved.
        """
        checkout = getattr(group, "checkout", None)
        return None if checkout is None else int(checkout.version)

    @staticmethod
    @extend_schema_field(PendingPaymentSerializer(allow_null=True))
    def get_pending_payment(group: BookingGroup) -> dict[str, object] | None:
        pending = pending_payment(group=group)
        if pending is None:
            return None
        return cast(dict[str, object], PendingPaymentSerializer(pending).data)

    @staticmethod
    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_order_id(group: BookingGroup) -> str | None:
        """The Order created at capture, or null before it.

        A pointer only — `GET /orders/{id}/` remains the read and keeps its own
        ownership check. Without it a Customer who has paid cannot reach their own
        allocations, invoice or credit note, because orders are retrievable by id
        alone with no list and no filter.
        """
        order = getattr(group, "order", None)
        return None if order is None else str(order.id)

    @staticmethod
    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_next_transition_at(group: BookingGroup) -> str | None:
        deadlines = [
            value
            for unit in group.units.all()
            if (value := FulfilmentUnitSerializer.get_state_deadline(unit)) is not None
        ]
        if group.status in (
            BookingGroup.Status.CONFIRMED,
            BookingGroup.Status.MATCHING,
            BookingGroup.Status.PARTIALLY_HELD,
            BookingGroup.Status.ALL_UNITS_HELD,
        ):
            deadlines.append(group.expires_at.isoformat())
        return min(deadlines) if deadlines else None


class BookingGroupPageSerializer(serializers.Serializer[dict[str, object]]):
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = BookingGroupSerializer(many=True)


class BookingGroupCancelSerializer(serializers.Serializer[dict[str, object]]):
    expected_version = serializers.IntegerField(min_value=1)
    # Both optional: an older app that sends only the version still cancels.
    reason = serializers.ChoiceField(
        choices=BookingGroup.CancellationReason.choices, required=False
    )
    feedback = serializers.CharField(required=False, allow_blank=True, max_length=500)


class CheckoutSerializer(serializers.ModelSerializer[CheckoutSession]):
    booking_group = BookingGroupSerializer(read_only=True, allow_null=True)

    class Meta:
        model = CheckoutSession
        fields = (
            "id",
            "status",
            "version",
            "coupon_code",
            "coupon_discount_paise",
            "expires_at",
            "booking_group",
            "created_at",
        )
        read_only_fields = fields

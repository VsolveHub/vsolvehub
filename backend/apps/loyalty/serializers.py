"""DRF serializers for V Coins and Referral endpoints."""

from itertools import pairwise
from typing import Any

from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.catalog.models import Category
from apps.loyalty.models import (
    PAYMENT_KINDS_BY_BOOKING_TYPE,
    BookingType,
    CoinBurnPolicy,
    CoinEarnTier,
    CoinGrantRule,
    CoinTransaction,
    Coupon,
    CouponUse,
    LoyaltySettings,
    PaymentKind,
    ReferralAttribution,
    ReferralProgramRewardTier,
    ReferralProgramVersion,
    ReferralReward,
)


class CoinBurnPolicySerializer(serializers.ModelSerializer[CoinBurnPolicy]):
    class Meta:
        model = CoinBurnPolicy
        fields = ("max_burn_percent", "coin_value_paise")


class CustomerCoinsSummarySerializer(serializers.Serializer[dict[str, object]]):
    spendable_coins = serializers.IntegerField()
    promised_coins = serializers.IntegerField()
    locked_coins = serializers.IntegerField()
    pending_coins = serializers.IntegerField()
    next_pending_available_at = serializers.DateTimeField(allow_null=True)
    next_pending_coins = serializers.IntegerField()
    expiring_soon_coins = serializers.IntegerField()
    active_burn_policy = CoinBurnPolicySerializer()


class CouponOfferSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField()
    title = serializers.CharField()
    customer_line = serializers.CharField()
    saving_paise = serializers.IntegerField()


class CouponOffersSerializer(serializers.Serializer[dict[str, object]]):
    results = CouponOfferSerializer(many=True)


class CoinBurnPreviewRequestSerializer(serializers.Serializer[dict[str, object]]):
    order_payable_paise = serializers.IntegerField(min_value=1)
    requested_coins = serializers.IntegerField(min_value=0)


class CoinBurnPreviewResponseSerializer(serializers.Serializer[dict[str, object]]):
    order_payable_paise = serializers.IntegerField()
    spendable_coins = serializers.IntegerField()
    max_burn_paise = serializers.IntegerField()
    max_burn_coins = serializers.IntegerField()
    applied_burn_coins = serializers.IntegerField()
    discount_paise = serializers.IntegerField()
    remaining_payable_paise = serializers.IntegerField()


class CoinTransactionSerializer(serializers.ModelSerializer[CoinTransaction]):
    """One line of the Customer's coin history.

    `description` is what customers read ("Fan installation, 4 Aug"). `notes` is kept for older
    apps; it is written for Operations and can name internal rules, so new screens never show it.
    """

    description = serializers.SerializerMethodField()

    class Meta:
        model = CoinTransaction
        fields = (
            "id",
            "kind",
            "status",
            "amount",
            "description",
            "notes",
            "created_at",
        )

    def get_description(self, instance: CoinTransaction) -> str:
        """What the coins were for, in the Customer's words. Show this, never `notes`."""

        # Built once per page by the view (`coin_transaction_descriptions`), not per row.
        descriptions: dict[Any, str] = self.context.get("descriptions", {})
        return descriptions.get(instance.id, "V Coins")


class ReferralRewardTierSerializer(serializers.ModelSerializer[ReferralProgramRewardTier]):
    class Meta:
        model = ReferralProgramRewardTier
        fields = (
            "min_qualified_referrals",
            "referrer_wallet_paise",
            "referrer_coins_amount",
            "referee_wallet_paise",
            "referee_coins_amount",
        )


class ReferralProgramSummarySerializer(serializers.ModelSerializer[ReferralProgramVersion]):
    tiers = ReferralRewardTierSerializer(many=True, read_only=True)

    class Meta:
        model = ReferralProgramVersion
        fields = (
            "version_code",
            "reward_sides",
            "referee_wallet_paise",
            "referee_coins_amount",
            "tiers",
        )


class WelcomeRewardSerializer(serializers.Serializer[dict[str, object]]):
    """The new customer's own reward for joining with a code, while it is on its way."""

    status = serializers.ChoiceField(
        choices=[ReferralAttribution.Status.PENDING, ReferralAttribution.Status.QUALIFIED]
    )
    wallet_paise = serializers.IntegerField()
    coins = serializers.IntegerField()
    reward_available_at = serializers.DateTimeField(allow_null=True)


class CustomerReferralSummarySerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField()
    share_url = serializers.CharField()
    share_message = serializers.CharField()
    total_earned_paise = serializers.IntegerField()
    total_earned_coins = serializers.IntegerField()
    invited_count = serializers.IntegerField()
    successful_referral_count = serializers.IntegerField()
    pending_referral_count = serializers.IntegerField()
    #: Friends who joined but have not completed a booking yet.
    waiting_booking_count = serializers.IntegerField()
    #: Friends who booked; their reward is waiting out the hold.
    reward_on_the_way_count = serializers.IntegerField()
    on_the_way_paise = serializers.IntegerField()
    on_the_way_coins = serializers.IntegerField()
    #: Working days (Monday to Friday) a reward is held after the friend's booking, in case it
    #: is cancelled.
    referral_hold_working_days = serializers.IntegerField()
    #: Deprecated since 1.130.0: the same number as `referral_hold_working_days`, kept for
    #: older screens. It now counts working days, not calendar days.
    reward_hold_days = serializers.IntegerField()
    welcome_reward = WelcomeRewardSerializer(allow_null=True)
    current_tier_min = serializers.IntegerField(allow_null=True)
    next_tier_min = serializers.IntegerField(allow_null=True)
    referrals_to_next_tier = serializers.IntegerField(allow_null=True)
    active_program = ReferralProgramSummarySerializer()


class ReferralAttributionSerializer(serializers.ModelSerializer[ReferralAttribution]):
    referee_display = serializers.SerializerMethodField()
    reward_wallet_paise = serializers.SerializerMethodField()
    reward_coins = serializers.SerializerMethodField()
    reward_is_estimate = serializers.SerializerMethodField()

    class Meta:
        model = ReferralAttribution
        fields = (
            "id",
            "referee_display",
            "status",
            "attributed_at",
            "qualified_at",
            "reward_available_at",
            "rewarded_at",
            "reward_wallet_paise",
            "reward_coins",
            "reward_is_estimate",
        )

    def _shown(self, obj: ReferralAttribution) -> Any:
        return self.context.get("rewards", {}).get(obj.id)

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_reward_wallet_paise(self, obj: ReferralAttribution) -> int | None:
        """Your reward for this friend: paid, or expected. `null` when there is none."""
        shown = self._shown(obj)
        return None if shown is None else int(shown.wallet_paise)

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_reward_coins(self, obj: ReferralAttribution) -> int | None:
        shown = self._shown(obj)
        return None if shown is None else int(shown.coins)

    @extend_schema_field(serializers.BooleanField())
    def get_reward_is_estimate(self, obj: ReferralAttribution) -> bool:
        """True until paid: a tier, the monthly cap or a refund can still change it."""
        shown = self._shown(obj)
        return True if shown is None else bool(shown.is_estimate)

    def get_referee_display(self, obj: ReferralAttribution) -> str:
        return _mask_phone(obj.referee.phone_number, obj.referee_id)


def _mask_phone(phone: str | None, user_id: object) -> str:
    minimum_phone_digits = 10
    if phone and len(phone) >= minimum_phone_digits:
        return f"{phone[:3]}***{phone[-4:]}"
    return f"User {str(user_id)[:6]}"


class OpsReferralRewardSerializer(serializers.ModelSerializer[ReferralReward]):
    class Meta:
        model = ReferralReward
        fields = ("reward_side", "payout_sequence_n", "wallet_paise", "coins_amount", "paid_at")


class OpsReferralAttributionSerializer(serializers.ModelSerializer[ReferralAttribution]):
    """Operations view: full phone numbers, program version, terms and review trail."""

    referrer_id = serializers.UUIDField(read_only=True)
    referrer_phone = serializers.CharField(source="referrer.phone_number", read_only=True)
    referee_id = serializers.UUIDField(read_only=True)
    referee_phone = serializers.CharField(source="referee.phone_number", read_only=True)
    program_version_code = serializers.CharField(
        source="program_version.version_code", read_only=True
    )
    reviewed_by_phone = serializers.CharField(
        source="reviewed_by.phone_number", read_only=True, allow_null=True, default=None
    )
    rewards = OpsReferralRewardSerializer(many=True, read_only=True)

    class Meta:
        model = ReferralAttribution
        fields = (
            "id",
            "referrer_id",
            "referrer_phone",
            "referee_id",
            "referee_phone",
            "program_version_code",
            "terms_snapshot",
            "status",
            "attributed_at",
            "qualified_at",
            "qualifying_source_type",
            "qualifying_source_id",
            "reward_available_at",
            "rewarded_at",
            "reviewed_by_phone",
            "reviewed_at",
            "review_reason",
            "rewards",
        )


class ReferralReviewSerializer(serializers.Serializer[dict[str, object]]):
    reason = serializers.CharField(max_length=240)


class LoyaltySettingsSerializer(serializers.ModelSerializer[LoyaltySettings]):
    booking_coins_hold_working_days = serializers.IntegerField(
        min_value=0,
        max_value=90,
        required=False,
        help_text=(
            "Working days (Monday to Friday) after a booking completes before its coins can be"
            " spent. 0 = at once."
        ),
    )
    referral_hold_working_days = serializers.IntegerField(
        min_value=0,
        max_value=90,
        required=False,
        help_text=(
            "Working days (Monday to Friday) after the friend's booking completes before a"
            " referral reward is paid. 0 = at once."
        ),
    )

    class Meta:
        model = LoyaltySettings
        fields = (
            "booking_coins_hold_working_days",
            "referral_hold_working_days",
            "referral_monthly_cap",
            "updated_at",
        )
        read_only_fields = ("updated_at",)


class CoinAdjustmentSerializer(serializers.Serializer[dict[str, object]]):
    customer_id = serializers.UUIDField()
    amount = serializers.IntegerField(help_text="Positive adds coins, negative deducts.")
    reason = serializers.CharField(max_length=240)

    def validate_amount(self, value: int) -> int:
        if value == 0:
            raise serializers.ValidationError("Enter a non-zero amount.")
        return value


class OpsCustomerLedgerRequestSerializer(serializers.Serializer[dict[str, object]]):
    phone_number = serializers.CharField(max_length=32)


class OpsCoinTransactionSerializer(serializers.ModelSerializer[CoinTransaction]):
    source_type = serializers.CharField(source="grant.source_type", default="", read_only=True)
    source_id = serializers.UUIDField(source="grant.source_id", default=None, read_only=True)
    rule_name = serializers.CharField(source="grant.rule.name", default="", read_only=True)

    class Meta:
        model = CoinTransaction
        fields = (
            "id",
            "kind",
            "status",
            "amount",
            "notes",
            "source_type",
            "source_id",
            "rule_name",
            "payment_attempt",
            "created_at",
        )


class OpsWalletTransactionSerializer(serializers.Serializer[dict[str, object]]):
    id = serializers.UUIDField()
    amount_paise = serializers.IntegerField()
    kind = serializers.CharField()
    status = serializers.CharField()
    notes = serializers.CharField()
    order_id = serializers.UUIDField(allow_null=True)
    created_at = serializers.DateTimeField()


class OpsCustomerLedgerSerializer(serializers.Serializer[dict[str, object]]):
    customer_id = serializers.UUIDField()
    phone_number = serializers.CharField()
    wallet_available_paise = serializers.IntegerField()
    wallet_reserved_paise = serializers.IntegerField()
    coins = serializers.DictField(child=serializers.IntegerField(allow_null=True))
    referral_code = serializers.CharField(allow_blank=True)
    referred_by = OpsReferralAttributionSerializer(allow_null=True)
    referrals_made = OpsReferralAttributionSerializer(many=True)
    wallet_transactions = OpsWalletTransactionSerializer(many=True)
    coin_transactions = OpsCoinTransactionSerializer(many=True)


class ReferralValidateRequestSerializer(serializers.Serializer[dict[str, object]]):
    code = serializers.CharField(max_length=32)


class ReferralValidateResponseSerializer(serializers.Serializer[dict[str, object]]):
    valid = serializers.BooleanField()
    code = serializers.CharField()
    referrer_id = serializers.CharField()
    referee_reward_summary = serializers.CharField()


class CoinEarnTierSerializer(serializers.ModelSerializer[CoinEarnTier]):
    tier_kind = serializers.ChoiceField(choices=CoinEarnTier.TierKind.choices, required=False)
    coins_amount = serializers.IntegerField(
        min_value=1,
        help_text=(
            "The fewest coins this band gives (exactly this when `max_coins_amount` is null)."
        ),
    )
    max_coins_amount = serializers.IntegerField(
        min_value=1,
        required=False,
        allow_null=True,
        help_text=(
            "The most coins this band gives. Each completed visit gets a random whole number from"
            " `coins_amount` to this, picked once. Required on booking rules."
        ),
    )

    class Meta:
        model = CoinEarnTier
        fields = (
            "id",
            "tier_kind",
            "min_order_paise",
            "max_order_paise",
            "min_booking_sequence",
            "max_booking_sequence",
            "coins_amount",
            "max_coins_amount",
            "sort_order",
        )
        read_only_fields = ("id",)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        most = attrs.get("max_coins_amount")
        if most is not None and most < attrs.get("coins_amount", 0):
            raise serializers.ValidationError(
                {"max_coins_amount": "The most coins must be at least the fewest."}
            )
        return attrs


_TIER_KIND_FOR_MODE = {
    CoinGrantRule.EarnMode.TIERED_ORDER_VALUE: CoinEarnTier.TierKind.ORDER_VALUE,
    CoinGrantRule.EarnMode.TIERED_BOOKING_SEQUENCE: CoinEarnTier.TierKind.BOOKING_SEQUENCE,
}


class CoinGrantRuleSerializer(serializers.ModelSerializer[CoinGrantRule]):
    """An earn campaign. Tiered modes carry their bands inline in `tiers`."""

    tiers = CoinEarnTierSerializer(many=True, required=False)

    class Meta:
        model = CoinGrantRule
        fields = (
            "id",
            "name",
            "earn_mode",
            "coins_amount",
            "completions_required",
            "grant_trigger",
            "customer_eligibility",
            "reactivation_inactive_days",
            "expires_at",
            "is_active",
            "created_at",
            "tiers",
        )
        read_only_fields = ("id", "created_at")

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        instance = self.instance
        mode = attrs.get("earn_mode", getattr(instance, "earn_mode", CoinGrantRule.EarnMode.FLAT))
        trigger = attrs.get("grant_trigger", getattr(instance, "grant_trigger", None))
        tiers = attrs.get("tiers")
        if trigger == CoinGrantRule.GrantTrigger.BOOKING_COMPLETED and self._shapes_booking_rule(
            attrs
        ):
            self._validate_booking_rule(mode, tiers if tiers is not None else None)
        if mode == CoinGrantRule.EarnMode.FLAT:
            amount = attrs.get("coins_amount", getattr(instance, "coins_amount", 0))
            if amount <= 0:
                raise serializers.ValidationError({"coins_amount": "Enter the coins to give."})
            if tiers:
                raise serializers.ValidationError({"tiers": "A flat rule has no tiers."})
        elif tiers is not None or instance is None:
            if not tiers:
                raise serializers.ValidationError({"tiers": "Add at least one tier."})
            self._validate_bands(mode, tiers)
        return attrs

    def _shapes_booking_rule(self, attrs: dict[str, Any]) -> bool:
        """Creating, reshaping or switching on a booking rule; switching one off is always fine."""
        return (
            self.instance is None
            or bool({"earn_mode", "grant_trigger", "tiers"} & attrs.keys())
            or attrs.get("is_active") is True
        )

    @staticmethod
    def _validate_booking_rule(mode: str, tiers: list[dict[str, Any]] | None) -> None:
        """Booking coins: by bill size only, a random amount within each band's coin range
        (owner decision, 9 December 2026). Flat and booking-number rules are no longer offered.
        """
        if mode != CoinGrantRule.EarnMode.TIERED_ORDER_VALUE:
            raise serializers.ValidationError(
                {"earn_mode": "Booking coins are given by bill size only, as a range per band."}
            )
        if tiers is not None and any(t.get("max_coins_amount") is None for t in tiers):
            raise serializers.ValidationError(
                {"tiers": "Give every bill band the most coins as well as the fewest."}
            )

    @staticmethod
    def _validate_bands(mode: str, tiers: list[dict[str, Any]]) -> None:
        if mode == CoinGrantRule.EarnMode.TIERED_ORDER_VALUE:
            low_key, high_key = "min_order_paise", "max_order_paise"
        else:
            low_key, high_key = "min_booking_sequence", "max_booking_sequence"
        bands = sorted(((t.get(low_key) or 0), t.get(high_key)) for t in tiers)
        for low, high in bands:
            if high is not None and high < low:
                raise serializers.ValidationError({"tiers": "A tier ends before it starts."})
        for (_low, high), (next_low, _next_high) in pairwise(bands):
            if high is None or high >= next_low:
                raise serializers.ValidationError({"tiers": "Tiers overlap."})

    def _write_tiers(self, rule: CoinGrantRule, tiers: list[dict[str, Any]]) -> None:
        rule.tiers.all().delete()
        kind = _TIER_KIND_FOR_MODE.get(CoinGrantRule.EarnMode(rule.earn_mode))
        if kind is None:
            return
        for index, tier in enumerate(tiers):
            tier.pop("tier_kind", None)
            tier.setdefault("sort_order", index)
            CoinEarnTier.objects.create(grant_rule=rule, tier_kind=kind, **tier)

    def create(self, validated_data: dict[str, Any]) -> CoinGrantRule:
        tiers = validated_data.pop("tiers", [])
        rule = CoinGrantRule.objects.create(**validated_data)
        self._write_tiers(rule, tiers)
        return rule

    def update(self, instance: CoinGrantRule, validated_data: dict[str, Any]) -> CoinGrantRule:
        tiers = validated_data.pop("tiers", None)
        rule = super().update(instance, validated_data)
        if tiers is not None:
            self._write_tiers(rule, tiers)
        return rule


class CoinBurnPolicyWriteSerializer(serializers.ModelSerializer[CoinBurnPolicy]):
    class Meta:
        model = CoinBurnPolicy
        fields = ("id", "max_burn_percent", "coin_value_paise", "is_active", "effective_from")
        read_only_fields = ("id", "is_active", "effective_from")


class ReferralTierWriteSerializer(serializers.Serializer[dict[str, object]]):
    min_qualified_referrals = serializers.IntegerField(min_value=1)
    referrer_coins_amount = serializers.IntegerField(min_value=0, required=False, default=0)
    #: Cash wallet rewards are optional and off unless Operations sets an amount.
    referrer_wallet_paise = serializers.IntegerField(min_value=0, required=False, default=0)


class ReferralProgramWriteSerializer(serializers.Serializer[dict[str, object]]):
    version_code = serializers.CharField(max_length=32)
    reward_sides = serializers.ChoiceField(choices=ReferralProgramVersion.RewardSides.choices)
    referee_wallet_paise = serializers.IntegerField(min_value=0, required=False, default=0)
    referee_coins_amount = serializers.IntegerField(min_value=0)
    tiers = ReferralTierWriteSerializer(many=True, allow_empty=False)


class ReferralProgramVersionSerializer(serializers.ModelSerializer[ReferralProgramVersion]):
    tiers = ReferralRewardTierSerializer(many=True, read_only=True)

    class Meta:
        model = ReferralProgramVersion
        fields = (
            "id",
            "version_code",
            "reward_sides",
            "referee_wallet_paise",
            "referee_coins_amount",
            "is_active",
            "effective_from",
            "effective_until",
            "tiers",
        )


class OpsCouponTargetSerializer(serializers.Serializer[dict[str, Any]]):
    booking_type = serializers.ChoiceField(choices=BookingType.choices)
    all_categories = serializers.BooleanField(default=True)
    category_ids = serializers.ListField(child=serializers.UUIDField(), default=list)
    payment_kinds = serializers.ListField(
        child=serializers.ChoiceField(choices=PaymentKind.choices), allow_empty=False
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        allowed = PAYMENT_KINDS_BY_BOOKING_TYPE[BookingType(attrs["booking_type"])]
        if not set(attrs["payment_kinds"]) <= set(allowed):
            raise serializers.ValidationError(
                {"payment_kinds": "These payments don't belong to this booking type."}
            )
        attrs["payment_kinds"] = sorted(set(attrs["payment_kinds"]))
        ids = set(attrs.get("category_ids", []))
        if attrs.get("all_categories", True):
            attrs["all_categories"] = True
            attrs["category_ids"] = []
        elif not ids:
            raise serializers.ValidationError({"category_ids": "Choose at least one category."})
        elif Category.objects.filter(id__in=ids).count() != len(ids):
            raise serializers.ValidationError({"category_ids": "A category doesn't exist."})
        else:
            attrs["category_ids"] = sorted(ids)
        return attrs


class OpsCouponWriteSerializer(serializers.Serializer[Coupon]):
    """Create a coupon, or edit one when given the coupon as `instance` with `partial=True`."""

    code = serializers.RegexField(
        r"^[A-Za-z0-9]{4,20}$", error_messages={"invalid": "Use 4 to 20 letters or digits."}
    )
    title = serializers.CharField(max_length=120)
    customer_line = serializers.CharField(max_length=240)
    discount_type = serializers.ChoiceField(choices=Coupon.DiscountType.choices)
    flat_paise = serializers.IntegerField(min_value=1, allow_null=True, required=False)
    percent = serializers.IntegerField(min_value=1, max_value=100, allow_null=True, required=False)
    max_discount_paise = serializers.IntegerField(min_value=1, allow_null=True, required=False)
    min_amount_paise = serializers.IntegerField(min_value=1, allow_null=True, required=False)
    starts_at = serializers.DateTimeField()
    ends_at = serializers.DateTimeField()
    uses_per_customer = serializers.IntegerField(min_value=1, required=False)
    total_uses = serializers.IntegerField(min_value=1, allow_null=True, required=False)
    budget_paise = serializers.IntegerField(min_value=1, allow_null=True, required=False)
    first_booking_only = serializers.BooleanField(required=False)
    show_in_offers = serializers.BooleanField(required=False)
    targets = OpsCouponTargetSerializer(many=True, allow_empty=False)

    def validate_code(self, value: str) -> str:
        return value.upper()

    def validate_targets(self, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        for target in value:
            # A PATCH makes nested serializers partial too, but a target is always sent whole.
            if "booking_type" not in target or "payment_kinds" not in target:
                raise serializers.ValidationError("Send each booking type with its payments.")
        types = [target["booking_type"] for target in value]
        if len(types) != len(set(types)):
            raise serializers.ValidationError("Each booking type can appear once.")
        return value

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        def value(field: str) -> Any:
            # An edit sends only some fields; the rules are about the coupon as a whole.
            return attrs[field] if field in attrs else getattr(self.instance, field, None)

        errors: dict[str, str] = {}
        if value("discount_type") == Coupon.DiscountType.FLAT:
            if value("flat_paise") is None:
                errors["flat_paise"] = "Enter the amount off."
            for field in ("percent", "max_discount_paise"):
                if value(field) is not None:
                    errors[field] = "Leave this empty for a flat discount."
        else:
            if value("percent") is None:
                errors["percent"] = "Enter the percent off."
            if value("max_discount_paise") is None:
                errors["max_discount_paise"] = "A percent discount needs a maximum."
            if value("flat_paise") is not None:
                errors["flat_paise"] = "Leave this empty for a percent discount."
        if value("ends_at") <= value("starts_at"):
            errors["ends_at"] = "The end must be after the start."
        elif (
            "ends_at" in attrs
            and attrs["ends_at"] <= timezone.now()
            and attrs["ends_at"] != getattr(self.instance, "ends_at", None)
        ):
            errors["ends_at"] = "The end must be in the future. To stop a coupon now, end it."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class OpsCouponSerializer(serializers.ModelSerializer[Coupon]):
    status = serializers.SerializerMethodField(help_text="ENDED once the end date has passed.")
    uses = serializers.SerializerMethodField(help_text="Held and used.")
    spent_paise = serializers.SerializerMethodField(help_text="Discount on held and used uses.")

    class Meta:
        model = Coupon
        fields: tuple[str, ...] = (
            "id",
            "code",
            "title",
            "customer_line",
            "status",
            "discount_type",
            "flat_paise",
            "percent",
            "max_discount_paise",
            "min_amount_paise",
            "starts_at",
            "ends_at",
            "uses_per_customer",
            "total_uses",
            "budget_paise",
            "first_booking_only",
            "show_in_offers",
            "uses",
            "spent_paise",
            "created_at",
        )

    @extend_schema_field(serializers.ChoiceField(choices=Coupon.Status.choices))
    def get_status(self, coupon: Coupon) -> str:
        if coupon.ends_at <= timezone.now():
            return str(Coupon.Status.ENDED)
        return coupon.status

    def get_uses(self, coupon: Coupon) -> int:
        return int(getattr(coupon, "counted_uses", 0))

    def get_spent_paise(self, coupon: Coupon) -> int:
        return int(getattr(coupon, "counted_spent_paise", None) or 0)


class OpsCouponDetailSerializer(OpsCouponSerializer):
    targets = serializers.SerializerMethodField()
    rules_locked = serializers.SerializerMethodField(
        help_text="True once the coupon has any use: its discount and targets can't change."
    )

    class Meta(OpsCouponSerializer.Meta):
        fields = (*OpsCouponSerializer.Meta.fields, "targets", "rules_locked")

    @extend_schema_field(OpsCouponTargetSerializer(many=True))
    def get_targets(self, coupon: Coupon) -> list[dict[str, Any]]:
        return [
            {
                "booking_type": target.booking_type,
                "all_categories": target.all_categories,
                "category_ids": [str(category.id) for category in target.categories.all()],
                "payment_kinds": target.payment_kinds,
            }
            for target in coupon.targets.prefetch_related("categories").order_by("booking_type")
        ]

    def get_rules_locked(self, coupon: Coupon) -> bool:
        return coupon.uses.exists()


class OpsCouponCategoryOptionSerializer(serializers.Serializer[dict[str, Any]]):
    id = serializers.UUIDField()
    name = serializers.CharField()


class OpsCouponPaymentKindOptionSerializer(serializers.Serializer[dict[str, Any]]):
    kind = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]


class OpsCouponBookingTypeSerializer(serializers.Serializer[dict[str, Any]]):
    booking_type = serializers.CharField()
    label = serializers.CharField()  # type: ignore[assignment]
    live = serializers.BooleanField(help_text="False: show it greyed out, it takes no payments.")
    payment_kinds = OpsCouponPaymentKindOptionSerializer(many=True)
    categories = OpsCouponCategoryOptionSerializer(many=True)
    we_earn = serializers.ListField(
        child=serializers.CharField(),
        help_text="What VSolveHub earns on this type today, from the live policies.",
    )


class OpsCouponUseSerializer(serializers.ModelSerializer[CouponUse]):
    customer_name = serializers.CharField(source="customer.full_name", default="")
    customer_phone = serializers.CharField(source="customer.phone_number")
    reference_kind = serializers.SerializerMethodField(
        help_text="BOOKING_GROUP, BOOKING, REQUIREMENT or RENTAL_BOOKING: what to link to."
    )
    reference_id = serializers.SerializerMethodField()

    class Meta:
        model = CouponUse
        fields = (
            "id",
            "status",
            "booking_type",
            "payment_kind",
            "base_paise",
            "discount_paise",
            "customer_id",
            "customer_name",
            "customer_phone",
            "payment_attempt_id",
            "reference_kind",
            "reference_id",
            "created_at",
        )

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_reference_kind(self, use: CouponUse) -> str | None:
        reference = self.context["references"].get(use.payment_attempt_id)
        return str(reference[0]) if reference else None

    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_reference_id(self, use: CouponUse) -> str | None:
        reference = self.context["references"].get(use.payment_attempt_id)
        return str(reference[1]) if reference else None

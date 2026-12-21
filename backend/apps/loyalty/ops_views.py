"""Operations configuration for V Coins and referral programs."""

# Request is part of the DRF signature even when a read does not use it.
# ruff: noqa: ARG002

from typing import Any, cast
from uuid import UUID

from django.db import transaction
from django.db.models import Count, Q, QuerySet, Sum
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce.services.customer_payments import booking_references_for_attempts
from apps.identity.models import User
from apps.identity.phone import normalize_phone_number
from apps.loyalty.models import (
    CoinBurnPolicy,
    CoinGrant,
    CoinGrantRule,
    CoinTransaction,
    Coupon,
    CouponUse,
    ReferralAttribution,
    ReferralCode,
    ReferralProgramVersion,
)
from apps.loyalty.serializers import (
    CoinAdjustmentSerializer,
    CoinBurnPolicyWriteSerializer,
    CoinGrantRuleSerializer,
    LoyaltySettingsSerializer,
    OpsCouponBookingTypeSerializer,
    OpsCouponDetailSerializer,
    OpsCouponSerializer,
    OpsCouponUseSerializer,
    OpsCouponWriteSerializer,
    OpsCustomerLedgerRequestSerializer,
    OpsCustomerLedgerSerializer,
    OpsReferralAttributionSerializer,
    ReferralProgramVersionSerializer,
    ReferralProgramWriteSerializer,
    ReferralReviewSerializer,
)
from apps.loyalty.services.coins import (
    InsufficientCoinsError,
    adjust_coins,
    get_customer_coin_balances,
    get_loyalty_settings,
    keep_one_booking_rule_on,
)
from apps.loyalty.services.coupon_admin import (
    booking_type_options,
    change_status,
    create_coupon,
    update_coupon,
)
from apps.loyalty.services.referral import (
    ReferralReviewError,
    publish_referral_program,
    reject_referral,
    reverse_referral,
)
from apps.loyalty.views import OpsReferralPagination
from apps.ops_reports.customers import customer_search
from apps.partners.permissions import HasRecentOperationsStepUp, IsOperationsUser
from apps.wallet.services import get_or_create_wallet
from common.errors.serializers import ApiErrorSerializer
from common.pagination import (
    CURSOR_PARAMETER,
    OperationsNewestFirstPagination,
    page_serializer,
    paginated,
)

_IMMUTABLE_WHEN_USED = frozenset(
    {"earn_mode", "coins_amount", "completions_required", "grant_trigger", "tiers"}
)


class OpsCoinGrantRuleListView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(tags=["operations"], responses={200: CoinGrantRuleSerializer(many=True)})
    def get(self, request: Request) -> Response:
        rules = CoinGrantRule.objects.prefetch_related("tiers").order_by("-created_at")
        return Response(CoinGrantRuleSerializer(rules, many=True).data)

    @extend_schema(
        tags=["operations"],
        request=CoinGrantRuleSerializer,
        responses={201: CoinGrantRuleSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = CoinGrantRuleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            rule = serializer.save()
            # A new booking rule replaces the one that was on.
            keep_one_booking_rule_on(rule)
        return Response(CoinGrantRuleSerializer(rule).data, status=status.HTTP_201_CREATED)


class OpsCoinGrantRuleDetailView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(tags=["operations"], responses={200: CoinGrantRuleSerializer})
    def get(self, request: Request, rule_id: UUID) -> Response:
        rule = get_object_or_404(CoinGrantRule, id=rule_id)
        return Response(CoinGrantRuleSerializer(rule).data)

    @extend_schema(
        tags=["operations"],
        request=CoinGrantRuleSerializer,
        responses={200: CoinGrantRuleSerializer},
    )
    def patch(self, request: Request, rule_id: UUID) -> Response:
        rule = get_object_or_404(CoinGrantRule, id=rule_id)
        if CoinGrant.objects.filter(rule=rule).exists():
            blocked = _IMMUTABLE_WHEN_USED.intersection(request.data.keys())
            if blocked:
                raise ValidationError(
                    {"detail": "This rule has already granted coins. Publish a new rule instead."}
                )
        serializer = CoinGrantRuleSerializer(rule, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            rule = serializer.save()
            keep_one_booking_rule_on(rule)
        return Response(serializer.data)


class OpsCoinBurnPolicyListView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(tags=["operations"], responses={200: CoinBurnPolicyWriteSerializer(many=True)})
    def get(self, request: Request) -> Response:
        policies = CoinBurnPolicy.objects.all().order_by("-effective_from")
        return Response(CoinBurnPolicyWriteSerializer(policies, many=True).data)

    @extend_schema(
        tags=["operations"],
        request=CoinBurnPolicyWriteSerializer,
        responses={201: CoinBurnPolicyWriteSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = CoinBurnPolicyWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        CoinBurnPolicy.objects.filter(is_active=True).update(is_active=False)
        policy = serializer.save(is_active=True)
        return Response(CoinBurnPolicyWriteSerializer(policy).data, status=status.HTTP_201_CREATED)


class OpsReferralProgramListView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["operations"], responses={200: ReferralProgramVersionSerializer(many=True)}
    )
    def get(self, request: Request) -> Response:
        programs = ReferralProgramVersion.objects.prefetch_related("tiers").order_by(
            "-effective_from"
        )
        return Response(ReferralProgramVersionSerializer(programs, many=True).data)

    @extend_schema(
        tags=["operations"],
        request=ReferralProgramWriteSerializer,
        responses={201: ReferralProgramVersionSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = ReferralProgramWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            program = publish_referral_program(
                version_code=data["version_code"],
                reward_sides=data["reward_sides"],
                referee_wallet_paise=data.get("referee_wallet_paise", 0),
                referee_coins_amount=data["referee_coins_amount"],
                tiers=list(data["tiers"]),
            )
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        program = ReferralProgramVersion.objects.prefetch_related("tiers").get(id=program.id)
        return Response(
            ReferralProgramVersionSerializer(program).data, status=status.HTTP_201_CREATED
        )


class OpsReferralAttributionListView(APIView):
    """Referral review queue. Filter with `?status=PENDING|QUALIFIED|REWARDED|INELIGIBLE|REVERSED`
    and search either person with `?q=` (name or mobile number)."""

    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["operations"],
        parameters=[
            OpenApiParameter("status", str, required=False),
            OpenApiParameter("q", str, required=False, description="Name or mobile number."),
            CURSOR_PARAMETER,
        ],
        responses={
            200: page_serializer(OpsReferralAttributionSerializer, "OpsReferralAttributionPage")
        },
    )
    def get(self, request: Request) -> Response:
        rows = ReferralAttribution.objects.select_related(
            "referrer", "referee", "program_version", "reviewed_by"
        ).prefetch_related("rewards")
        status_filter = request.query_params.get("status", "").strip().upper()
        if status_filter:
            rows = rows.filter(status=status_filter)
        query = request.query_params.get("q", "").strip()
        if query:
            people = User.objects.filter(customer_search(query))
            rows = rows.filter(Q(referrer__in=people) | Q(referee__in=people))
        return paginated(
            request, self, rows, OpsReferralAttributionSerializer, pagination=OpsReferralPagination
        )


class _OpsReferralReviewView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser, HasRecentOperationsStepUp)
    review_command = staticmethod(reject_referral)

    def _review(self, request: Request, attribution_id: UUID) -> Response:
        serializer = ReferralReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        get_object_or_404(ReferralAttribution, id=attribution_id)
        try:
            attribution = type(self).review_command(
                attribution_id=attribution_id,
                actor=cast(User, request.user),
                reason=serializer.validated_data["reason"],
            )
        except ReferralReviewError as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        attribution = (
            ReferralAttribution.objects.select_related(
                "referrer", "referee", "program_version", "reviewed_by"
            )
            .prefetch_related("rewards")
            .get(id=attribution.id)
        )
        return Response(OpsReferralAttributionSerializer(attribution).data)


class OpsReferralRejectView(_OpsReferralReviewView):
    review_command = staticmethod(reject_referral)

    @extend_schema(
        tags=["operations"],
        request=ReferralReviewSerializer,
        responses={200: OpsReferralAttributionSerializer},
    )
    def post(self, request: Request, attribution_id: UUID) -> Response:
        return self._review(request, attribution_id)


class OpsReferralReverseView(_OpsReferralReviewView):
    review_command = staticmethod(reverse_referral)

    @extend_schema(
        tags=["operations"],
        request=ReferralReviewSerializer,
        responses={200: OpsReferralAttributionSerializer},
    )
    def post(self, request: Request, attribution_id: UUID) -> Response:
        return self._review(request, attribution_id)


class OpsLoyaltySettingsView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(tags=["operations"], responses={200: LoyaltySettingsSerializer})
    def get(self, request: Request) -> Response:
        return Response(LoyaltySettingsSerializer(get_loyalty_settings()).data)

    @extend_schema(
        tags=["operations"],
        request=LoyaltySettingsSerializer,
        responses={200: LoyaltySettingsSerializer},
    )
    def patch(self, request: Request) -> Response:
        row = get_loyalty_settings()
        serializer = LoyaltySettingsSerializer(row, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=cast(User, request.user))
        return Response(serializer.data)


class OpsCustomerLedgerView(APIView):
    """One customer's wallet, coin and referral history for support and audit."""

    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["operations"],
        parameters=[OpenApiParameter("phone_number", str, required=True)],
        responses={200: OpsCustomerLedgerSerializer},
    )
    def get(self, request: Request) -> Response:
        query = OpsCustomerLedgerRequestSerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        try:
            phone = normalize_phone_number(query.validated_data["phone_number"])
        except ValueError as exc:
            raise ValidationError({"phone_number": str(exc)}) from exc
        customer = get_object_or_404(User, phone_number=phone)
        wallet = get_or_create_wallet(customer)
        balances = get_customer_coin_balances(customer)
        referral_code = ReferralCode.objects.filter(user=customer).first()
        attributions = ReferralAttribution.objects.select_related(
            "referrer", "referee", "program_version", "reviewed_by"
        ).prefetch_related("rewards")
        data = {
            "customer_id": customer.id,
            "phone_number": customer.phone_number,
            "wallet_available_paise": wallet.available_balance_paise,
            "wallet_reserved_paise": wallet.reserved_paise,
            "coins": {k: v for k, v in balances.items() if isinstance(v, int)},
            "referral_code": referral_code.code if referral_code else "",
            "referred_by": attributions.filter(referee=customer).first(),
            "referrals_made": list(
                attributions.filter(referrer=customer).order_by("-attributed_at")[:100]
            ),
            "coin_transactions": list(
                CoinTransaction.objects.filter(customer=customer)
                .select_related("grant__rule")
                .order_by("-created_at")[:100]
            ),
        }
        return Response(OpsCustomerLedgerSerializer(data).data)


class OpsCoinAdjustmentView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser, HasRecentOperationsStepUp)

    @extend_schema(
        tags=["operations"],
        request=CoinAdjustmentSerializer,
        responses={201: CoinAdjustmentSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = CoinAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        customer = get_object_or_404(User, id=serializer.validated_data["customer_id"])
        reason = serializer.validated_data["reason"]
        try:
            adjust_coins(
                customer=customer,
                amount=serializer.validated_data["amount"],
                reason=f"{reason} (by {cast(User, request.user).phone_number})",
            )
        except (InsufficientCoinsError, ValueError) as exc:
            raise ValidationError({"detail": str(exc)}) from exc
        return Response(serializer.data, status=status.HTTP_201_CREATED)


# --- Coupons -----------------------------------------------------------------------------------


def _coupons_with_totals() -> QuerySet[Coupon]:
    counted = Q(uses__status__in=CouponUse.COUNTED_STATUSES)
    return Coupon.objects.annotate(
        counted_uses=Count("uses", filter=counted),
        counted_spent_paise=Sum("uses__discount_paise", filter=counted),
    )


def _coupon_detail(coupon_id: UUID) -> dict[str, object]:
    coupon = get_object_or_404(_coupons_with_totals(), id=coupon_id)
    return dict(OpsCouponDetailSerializer(coupon).data)


class OpsCouponBookingTypesView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(tags=["operations"], responses={200: OpsCouponBookingTypeSerializer(many=True)})
    def get(self, request: Request) -> Response:
        return Response(
            OpsCouponBookingTypeSerializer(cast(Any, booking_type_options()), many=True).data
        )


class OpsCouponListView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        permissions: list[BasePermission] = [IsAuthenticated(), IsOperationsUser()]
        if self.request.method == "POST":
            permissions.append(HasRecentOperationsStepUp())
        return permissions

    @extend_schema(
        tags=["operations"],
        parameters=[CURSOR_PARAMETER],
        responses={200: page_serializer(OpsCouponSerializer, "OpsCouponPage")},
    )
    def get(self, request: Request) -> Response:
        return paginated(
            request,
            self,
            _coupons_with_totals(),
            OpsCouponSerializer,
            pagination=OperationsNewestFirstPagination,
        )

    @extend_schema(
        tags=["operations"],
        request=OpsCouponWriteSerializer,
        responses={201: OpsCouponDetailSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = OpsCouponWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        coupon = create_coupon(actor=cast(User, request.user), data=serializer.validated_data)
        return Response(_coupon_detail(coupon.id), status=status.HTTP_201_CREATED)


class OpsCouponDetailView(APIView):
    def get_permissions(self) -> list[BasePermission]:
        permissions: list[BasePermission] = [IsAuthenticated(), IsOperationsUser()]
        if self.request.method == "PATCH":
            permissions.append(HasRecentOperationsStepUp())
        return permissions

    @extend_schema(tags=["operations"], responses={200: OpsCouponDetailSerializer})
    def get(self, request: Request, coupon_id: UUID) -> Response:
        return Response(_coupon_detail(coupon_id))

    @extend_schema(
        tags=["operations"],
        request=OpsCouponWriteSerializer,
        responses={200: OpsCouponDetailSerializer, 409: ApiErrorSerializer},
    )
    def patch(self, request: Request, coupon_id: UUID) -> Response:
        coupon = get_object_or_404(Coupon, id=coupon_id)
        serializer = OpsCouponWriteSerializer(coupon, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        update_coupon(
            coupon_id=coupon_id,
            actor=cast(User, request.user),
            changes=serializer.validated_data,
        )
        return Response(_coupon_detail(coupon_id))


class _OpsCouponStatusView(APIView):
    """Stopping a coupon needs no step-up, so spending can be stopped at once."""

    permission_classes: tuple[type[BasePermission], ...] = (IsAuthenticated, IsOperationsUser)
    #: Not called `action`: drf-spectacular reads that name as the view method to take its
    #: description from, and on Python 3.13 a missing one falls back to the docstring of `None`.
    status_action = ""

    @extend_schema(
        tags=["operations"],
        request=None,
        responses={200: OpsCouponDetailSerializer, 409: ApiErrorSerializer},
    )
    def post(self, request: Request, coupon_id: UUID) -> Response:
        get_object_or_404(Coupon, id=coupon_id)
        change_status(
            coupon_id=coupon_id, actor=cast(User, request.user), action=self.status_action
        )
        return Response(_coupon_detail(coupon_id))


class OpsCouponActivateView(_OpsCouponStatusView):
    permission_classes = (IsAuthenticated, IsOperationsUser, HasRecentOperationsStepUp)
    status_action = "activate"


class OpsCouponResumeView(_OpsCouponStatusView):
    permission_classes = (IsAuthenticated, IsOperationsUser, HasRecentOperationsStepUp)
    status_action = "resume"


class OpsCouponPauseView(_OpsCouponStatusView):
    status_action = "pause"


class OpsCouponEndView(_OpsCouponStatusView):
    status_action = "end"


class OpsCouponUseListView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["operations"],
        parameters=[CURSOR_PARAMETER],
        responses={200: page_serializer(OpsCouponUseSerializer, "OpsCouponUsePage")},
    )
    def get(self, request: Request, coupon_id: UUID) -> Response:
        get_object_or_404(Coupon, id=coupon_id)
        paginator = OperationsNewestFirstPagination()
        uses = CouponUse.objects.filter(coupon_id=coupon_id).select_related("customer")
        page = list(paginator.paginate_queryset(uses, request, self) or [])
        references = booking_references_for_attempts([use.payment_attempt_id for use in page])
        return paginator.get_paginated_response(
            OpsCouponUseSerializer(page, many=True, context={"references": references}).data
        )

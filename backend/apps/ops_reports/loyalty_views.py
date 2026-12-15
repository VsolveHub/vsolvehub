"""Operations V Coins and Referrals: totals, and the list of customers with coins."""

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.identity.models import User
from apps.partners.permissions import IsOperationsUser
from common.errors.serializers import ApiErrorSerializer
from common.pagination import (
    CURSOR_PARAMETER,
    OperationsNewestFirstPagination,
    page_serializer,
    paginated,
)

from .loyalty import COIN_FILTERS, coin_directory, coin_summary, referral_summary


class OperationsCoinSummarySerializer(serializers.Serializer[object]):
    usable_coins = serializers.IntegerField()
    usable_customers = serializers.IntegerField()
    usable_value_paise = serializers.IntegerField(
        help_text="What the usable coins are worth at the current coin value."
    )
    waiting_coins = serializers.IntegerField(
        help_text="Given, but still in a waiting period or locked until more bookings."
    )
    waiting_customers = serializers.IntegerField()
    expiring_coins = serializers.IntegerField(help_text="Usable now, and gone within 30 days.")
    expiring_customers = serializers.IntegerField()
    given_this_month_coins = serializers.IntegerField()
    given_this_month_customers = serializers.IntegerField()
    used_this_month_coins = serializers.IntegerField()
    used_this_month_customers = serializers.IntegerField()


class OperationsCoinRowSerializer(serializers.ModelSerializer[User]):
    customer_id = serializers.UUIDField(source="id", read_only=True)
    usable_coins = serializers.IntegerField(read_only=True)
    waiting_coins = serializers.IntegerField(read_only=True)
    used_coins = serializers.IntegerField(read_only=True)
    expired_coins = serializers.IntegerField(read_only=True)
    expiring_coins = serializers.IntegerField(read_only=True)

    class Meta:
        model = User
        fields = (
            "customer_id",
            "full_name",
            "phone_number",
            "usable_coins",
            "waiting_coins",
            "used_coins",
            "expired_coins",
            "expiring_coins",
        )
        read_only_fields = fields


class OperationsReferralSummarySerializer(serializers.Serializer[object]):
    joined = serializers.IntegerField(help_text="Friends who signed up with a referral code.")
    waiting = serializers.IntegerField(help_text="Not completed a first booking yet.")
    on_the_way = serializers.IntegerField(help_text="Booked; the reward is not paid yet.")
    paid = serializers.IntegerField()
    paid_coins = serializers.IntegerField()
    paid_wallet_paise = serializers.IntegerField()
    rejected = serializers.IntegerField()
    reversed = serializers.IntegerField()


class CoinDirectoryPagination(OperationsNewestFirstPagination):
    ordering = ("-usable_coins", "-id")
    # Many customers share one balance; see `WalletDirectoryPagination`.
    offset_cutoff = None  # type: ignore[assignment]


class _CoinQuerySerializer(serializers.Serializer[dict[str, str]]):
    q = serializers.CharField(required=False, allow_blank=True, default="", max_length=80)
    state = serializers.ChoiceField(
        choices=[(name, name) for name in COIN_FILTERS], required=False, default="all"
    )


class OperationsCoinSummaryView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_coins_summary",
        responses={200: OperationsCoinSummarySerializer, 403: ApiErrorSerializer},
    )
    def get(self, _request: Request) -> Response:
        return Response(OperationsCoinSummarySerializer(coin_summary()).data)


class OperationsCoinCollectionView(APIView):
    """Every customer who was ever given coins, most usable coins first."""

    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_coins_list",
        parameters=[
            OpenApiParameter("q", str, OpenApiParameter.QUERY, description="Name or mobile."),
            OpenApiParameter("state", str, OpenApiParameter.QUERY, enum=COIN_FILTERS),
            CURSOR_PARAMETER,
        ],
        responses={
            200: page_serializer(OperationsCoinRowSerializer, "OperationsCoinPage"),
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
        },
    )
    def get(self, request: Request) -> Response:
        query = _CoinQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        return paginated(
            request,
            self,
            coin_directory(query=query.validated_data["q"], state=query.validated_data["state"]),
            OperationsCoinRowSerializer,
            pagination=CoinDirectoryPagination,
        )


class OperationsReferralSummaryView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_referrals_summary",
        responses={200: OperationsReferralSummarySerializer, 403: ApiErrorSerializer},
    )
    def get(self, _request: Request) -> Response:
        return Response(OperationsReferralSummarySerializer(referral_summary()).data)

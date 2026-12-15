"""Operations Wallets: totals, the wallet list, its Excel file, and one customer's history."""

import uuid
from typing import Any

from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.permissions import IsOperationsUser
from apps.wallet.excel import workbook_bytes
from apps.wallet.models import WalletAccount, WalletTransaction
from common.errors.serializers import ApiErrorSerializer
from common.pagination import (
    CURSOR_PARAMETER,
    OperationsNewestFirstPagination,
    page_serializer,
    paginated,
)

from .customers import operations_customer
from .wallets import (
    WALLET_FILTERS,
    customer_wallet_history,
    top_up_failure_reason,
    wallet_directory,
    wallet_summary,
)


class OperationsWalletSummarySerializer(serializers.Serializer[object]):
    total_paise = serializers.IntegerField(help_text="Owed to customers: available plus on hold.")
    funded_customers = serializers.IntegerField()
    added_this_month_paise = serializers.IntegerField()
    added_this_month_customers = serializers.IntegerField()
    spent_this_month_paise = serializers.IntegerField()
    spent_this_month_customers = serializers.IntegerField()
    on_hold_paise = serializers.IntegerField()
    on_hold_customers = serializers.IntegerField()
    pending_paise = serializers.IntegerField(help_text="Top-ups not paid yet. Not in any balance.")
    pending_payments = serializers.IntegerField()
    attention_paise = serializers.IntegerField()
    attention_payments = serializers.IntegerField(
        help_text="Top-ups stuck past their window, or that disagree with the provider."
    )


class OperationsWalletRowSerializer(serializers.ModelSerializer[WalletAccount]):
    customer_id = serializers.UUIDField(read_only=True)
    full_name = serializers.CharField(source="customer.full_name", read_only=True)
    phone_number = serializers.CharField(source="customer.phone_number", read_only=True)
    available_paise = serializers.IntegerField(read_only=True)
    on_hold_paise = serializers.IntegerField(read_only=True)
    added_paise = serializers.IntegerField(read_only=True)
    spent_paise = serializers.IntegerField(read_only=True)
    refunded_paise = serializers.IntegerField(read_only=True)
    other_credits_paise = serializers.IntegerField(
        read_only=True, help_text="Referral rewards and manual changes. Can be negative."
    )
    last_activity_at = serializers.DateTimeField(read_only=True, allow_null=True)

    class Meta:
        model = WalletAccount
        fields = (
            "customer_id",
            "full_name",
            "phone_number",
            "available_paise",
            "on_hold_paise",
            "added_paise",
            "spent_paise",
            "refunded_paise",
            "other_credits_paise",
            "last_activity_at",
        )


class OperationsWalletEntrySerializer(serializers.ModelSerializer[WalletTransaction]):
    payment_reference = serializers.SerializerMethodField(
        help_text="The provider's payment id, or its order id while nothing is paid."
    )
    booking_id = serializers.UUIDField(read_only=True, allow_null=True)
    failure_reason = serializers.SerializerMethodField()
    needs_attention = serializers.BooleanField(source="is_stuck", read_only=True)
    adjusted_by = serializers.SerializerMethodField(
        help_text="Who in Operations made this change. Blank for automatic entries."
    )

    class Meta:
        model = WalletTransaction
        fields = (
            "id",
            "kind",
            "status",
            "amount_paise",
            "created_at",
            "payment_reference",
            "booking_id",
            "failure_reason",
            "needs_attention",
            "adjusted_by",
            "notes",
        )
        read_only_fields = fields

    def get_payment_reference(self, txn: WalletTransaction) -> str:
        attempt = txn.payment_attempt
        return (attempt.provider_payment_id or attempt.provider_order_id) if attempt else ""

    def get_failure_reason(self, txn: WalletTransaction) -> str:
        return top_up_failure_reason(txn)

    def get_adjusted_by(self, txn: WalletTransaction) -> str:
        actor = txn.adjusted_by
        return (actor.full_name or actor.phone_number) if actor else ""


class WalletDirectoryPagination(OperationsNewestFirstPagination):
    ordering = ("-total_paise", "-id")
    # Many wallets share one balance (₹0 above all). DRF pages equal values by offset and stops
    # counting at 1,000, which would repeat the same page forever.
    offset_cutoff = None  # type: ignore[assignment]


class _WalletQuerySerializer(serializers.Serializer[dict[str, str]]):
    q = serializers.CharField(required=False, allow_blank=True, default="", max_length=80)
    state = serializers.ChoiceField(
        choices=[(name, name) for name in WALLET_FILTERS], required=False, default="all"
    )


def _filters(request: Request) -> dict[str, Any]:
    query = _WalletQuerySerializer(data=request.query_params)
    query.is_valid(raise_exception=True)
    return {"query": query.validated_data["q"], "state": query.validated_data["state"]}


_FILTER_PARAMETERS = [
    OpenApiParameter("q", str, OpenApiParameter.QUERY, description="Name or mobile number."),
    OpenApiParameter("state", str, OpenApiParameter.QUERY, enum=WALLET_FILTERS),
]


class OperationsWalletSummaryView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_wallets_summary",
        responses={200: OperationsWalletSummarySerializer, 403: ApiErrorSerializer},
    )
    def get(self, _request: Request) -> Response:
        return Response(OperationsWalletSummarySerializer(wallet_summary()).data)


class OperationsWalletCollectionView(APIView):
    """Every wallet, highest balance first."""

    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_wallets_list",
        parameters=[*_FILTER_PARAMETERS, CURSOR_PARAMETER],
        responses={
            200: page_serializer(OperationsWalletRowSerializer, "OperationsWalletPage"),
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
        },
    )
    def get(self, request: Request) -> Response:
        return paginated(
            request,
            self,
            wallet_directory(**_filters(request)),
            OperationsWalletRowSerializer,
            pagination=WalletDirectoryPagination,
        )


class OperationsWalletExportView(APIView):
    """The same list as a spreadsheet, in rupees. A download, so it is not in the JSON contract."""

    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(exclude=True)
    def get(self, request: Request) -> HttpResponse:
        rows = wallet_directory(**_filters(request)).order_by("-total_paise", "-id")
        payload = workbook_bytes(
            sheet_name="Customer wallets",
            headers=[
                "Customer",
                "Phone number",
                "Customer ID",
                "Available (₹)",
                "On hold (₹)",
                "Total added (₹)",
                "Total spent (₹)",
                "Total refunded (₹)",
                "Other credits (₹)",
                "Last activity",
            ],
            rows=[_export_row(OperationsWalletRowSerializer(row).data, row) for row in rows],
        )
        today = timezone.localdate().isoformat()
        response = HttpResponse(
            payload,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        response["Content-Disposition"] = f'attachment; filename="customer-wallets-{today}.xlsx"'
        return response


def _export_row(data: dict[str, Any], wallet: Any) -> list[object]:
    last = wallet.last_activity_at
    return [
        data["full_name"],
        data["phone_number"],
        data["customer_id"],
        data["available_paise"] / 100,
        data["on_hold_paise"] / 100,
        data["added_paise"] / 100,
        data["spent_paise"] / 100,
        data["refunded_paise"] / 100,
        data["other_credits_paise"] / 100,
        timezone.localtime(last).strftime("%d/%m/%Y %H:%M") if last else "",
    ]


class OperationsCustomerWalletView(APIView):
    """One customer's full wallet history, newest first."""

    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_customer_wallet_list",
        parameters=[CURSOR_PARAMETER],
        responses={
            200: page_serializer(OperationsWalletEntrySerializer, "OperationsWalletEntryPage"),
            403: ApiErrorSerializer,
            404: ApiErrorSerializer,
        },
    )
    def get(self, request: Request, customer_id: uuid.UUID) -> Response:
        customer = operations_customer(customer_id)
        if customer is None:
            raise NotFound("No customer with that id.")
        return paginated(
            request,
            self,
            customer_wallet_history(customer),
            OperationsWalletEntrySerializer,
            pagination=OperationsNewestFirstPagination,
        )

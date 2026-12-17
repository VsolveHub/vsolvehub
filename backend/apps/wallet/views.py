"""Customer wallet DRF views (Proposal 0020)."""

import logging
from typing import cast

from drf_spectacular.utils import extend_schema
from rest_framework import permissions, status
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.identity.models import User
from apps.partners.permissions import IsOperationsUser
from apps.wallet.models import WalletAccount, WalletTransaction
from apps.wallet.serializers import (
    WalletAccountSerializer,
    WalletLiabilityReportSerializer,
    WalletTopUpRequestSerializer,
    WalletTopUpResponseSerializer,
    WalletTransactionSerializer,
)
from apps.wallet.services import (
    WalletTopUpPolicyViolationError,
    calculate_platform_wallet_liability_paise,
    get_or_create_wallet,
    initiate_wallet_top_up,
)
from common.pagination import CURSOR_PARAMETER, page_serializer, paginated

logger = logging.getLogger(__name__)


class CustomerWalletView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        summary="Customer wallet balance and policy",
        responses={200: WalletAccountSerializer},
        tags=["wallet"],
    )
    def get(self, request: Request) -> Response:
        from django.conf import settings  # noqa: PLC0415

        user = cast(User, request.user)
        wallet = get_or_create_wallet(user)

        if getattr(settings, "PAYMENTS_ALLOW_SIMULATED_CAPTURE", False):
            pending_topups = list(
                wallet.transactions.filter(
                    kind=WalletTransaction.Kind.TOP_UP,
                    status=WalletTransaction.Status.RESERVED,
                    payment_attempt__isnull=False,
                ).select_related("payment_attempt")
            )
            for txn in pending_topups:
                if txn.payment_attempt and txn.payment_attempt.provider == "fake":
                    try:
                        from apps.commerce.services.simulation import (  # noqa: PLC0415
                            simulate_capture,
                        )

                        simulate_capture(
                            attempt_id=txn.payment_attempt.id,
                            customer_id=user.id,
                        )
                    except Exception:
                        logger.exception("wallet_simulated_topup_capture_failed")
            if pending_topups:
                wallet.refresh_from_db()

        serializer = WalletAccountSerializer(wallet)
        return Response(serializer.data)


class CustomerWalletTransactionsView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        summary="Customer wallet transaction ledger",
        parameters=[CURSOR_PARAMETER],
        responses={200: page_serializer(WalletTransactionSerializer, "WalletTransactionPage")},
        tags=["wallet"],
    )
    def get(self, request: Request) -> Response:
        from django.conf import settings  # noqa: PLC0415

        user = cast(User, request.user)
        wallet = get_or_create_wallet(user)

        if getattr(settings, "PAYMENTS_ALLOW_SIMULATED_CAPTURE", False):
            pending_topups = list(
                wallet.transactions.filter(
                    kind=WalletTransaction.Kind.TOP_UP,
                    status=WalletTransaction.Status.RESERVED,
                    payment_attempt__isnull=False,
                ).select_related("payment_attempt")
            )
            for txn in pending_topups:
                if txn.payment_attempt and txn.payment_attempt.provider == "fake":
                    try:
                        from apps.commerce.services.simulation import (  # noqa: PLC0415
                            simulate_capture,
                        )

                        simulate_capture(
                            attempt_id=txn.payment_attempt.id,
                            customer_id=user.id,
                        )
                    except Exception:
                        logger.exception("wallet_simulated_topup_capture_failed")

        return paginated(request, self, wallet.transactions.all(), WalletTransactionSerializer)


class CustomerWalletTopUpView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        summary="Initiate wallet top-up payment attempt",
        request=WalletTopUpRequestSerializer,
        responses={202: WalletTopUpResponseSerializer},
        tags=["wallet"],
    )
    def post(self, request: Request) -> Response:
        serializer = WalletTopUpRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        amount_paise = serializer.validated_data["amount_paise"]
        idempotency_key = serializer.validated_data.get("idempotency_key", "")

        try:
            attempt = initiate_wallet_top_up(
                user=cast(User, request.user),
                amount_paise=amount_paise,
                idempotency_key=idempotency_key,
            )
        except WalletTopUpPolicyViolationError as exc:
            raise ValidationError({"amount_paise": str(exc)}) from exc

        response_data = {
            "payment_attempt_id": attempt.id,
            "purpose": attempt.purpose,
            "amount_paise": attempt.amount_paise,
            "currency": attempt.currency,
            "provider": attempt.provider,
            "provider_order_id": attempt.provider_order_id,
            "status": attempt.status,
        }
        return Response(response_data, status=status.HTTP_202_ACCEPTED)


class OpsWalletLiabilityView(APIView):
    permission_classes = (permissions.IsAuthenticated, IsOperationsUser)

    @extend_schema(
        summary="Total platform customer wallet liability",
        responses={200: WalletLiabilityReportSerializer},
        tags=["operations"],
    )
    def get(self, request: Request) -> Response:  # noqa: ARG002
        total = calculate_platform_wallet_liability_paise()
        count = WalletAccount.objects.count()
        return Response(
            {
                "total_liability_paise": total,
                "currency": "INR",
                "active_wallets_count": count,
            }
        )

"""HTTP surface for paid plans bought through Apple. The rules live in `apps.commerce.app_store`."""

from __future__ import annotations

from typing import Any

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce import app_store

_KINDS = (
    app_store.HOST_PLAN,
    app_store.FEATURED_SLOT,
    app_store.JOB_PLAN,
    app_store.CONTACT_PLAN,
)
#: A signed transaction is a few KB. Anything far larger is not one.
_MAX_SIGNED_LENGTH = 64_000


class AppStoreProductSerializer(serializers.Serializer[Any]):
    product_id = serializers.CharField()
    kind = serializers.ChoiceField(choices=_KINDS)
    plan_id = serializers.UUIDField(allow_null=True)
    period = serializers.CharField(allow_blank=True)
    days = serializers.IntegerField(allow_null=True)


class AppStoreCatalogueSerializer(serializers.Serializer[Any]):
    enabled = serializers.BooleanField()
    products = AppStoreProductSerializer(many=True)


class AppStoreCatalogueQuerySerializer(serializers.Serializer[Any]):
    app = serializers.ChoiceField(choices=app_store.APPS)


class StartAppStorePurchaseSerializer(serializers.Serializer[Any]):
    product_id = serializers.CharField(max_length=128)
    property_id = serializers.UUIDField(required=False, allow_null=True)


class AppStorePurchaseSerializer(serializers.Serializer[Any]):
    #: Also the `appAccountToken` the app must give Apple.
    payment_attempt_id = serializers.UUIDField()
    product_id = serializers.CharField()


class AppStoreTransactionSerializer(serializers.Serializer[Any]):
    app = serializers.ChoiceField(choices=app_store.APPS)
    signed_transaction = serializers.CharField(max_length=_MAX_SIGNED_LENGTH)


class AppStoreTransactionResultSerializer(serializers.Serializer[Any]):
    payment_attempt_id = serializers.UUIDField()
    #: False when Apple has since refunded it.
    delivered = serializers.BooleanField()


class AppStoreNotificationSerializer(serializers.Serializer[Any]):
    signedPayload = serializers.CharField(max_length=4 * _MAX_SIGNED_LENGTH)  # noqa: N815 - Apple's


class AppStoreNotificationResultSerializer(serializers.Serializer[Any]):
    handled = serializers.BooleanField()


class AppStoreCatalogueView(APIView):
    """What an iPhone app sells through Apple. The app shows Apple's own prices."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="app_store_products",
        parameters=[OpenApiParameter("app", str, required=True, enum=app_store.APPS)],
        responses=AppStoreCatalogueSerializer,
    )
    def get(self, request: Request) -> Response:
        query = AppStoreCatalogueQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        app = query.validated_data["app"]
        enabled = app_store.purchases_enabled(app)
        products = app_store.store_products(app) if enabled else []
        return Response(
            AppStoreCatalogueSerializer({"enabled": enabled, "products": products}).data
        )


class AppStorePurchaseView(APIView):
    """Record a purchase before Apple charges for it."""

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="app_store_purchase_start",
        request=StartAppStorePurchaseSerializer,
        responses={201: AppStorePurchaseSerializer},
    )
    def post(self, request: Request) -> Response:
        from apps.listings.services import ListingStateError  # noqa: PLC0415 - import cycle
        from apps.listings.views import _raise_listing_error  # noqa: PLC0415
        from apps.stay.services import StayStateError  # noqa: PLC0415
        from apps.stay.views import _raise_domain_error  # noqa: PLC0415

        body = StartAppStorePurchaseSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        product_id = body.validated_data["product_id"]
        key = str(request.headers.get("Idempotency-Key") or "")[:60]
        try:
            attempt = app_store.start_purchase(
                user=request.user,
                product_id=product_id,
                idempotency_key=key,
                property_id=body.validated_data.get("property_id"),
            )
        except ListingStateError as exc:
            _raise_listing_error(exc)
        except (StayStateError, PermissionError) as exc:
            _raise_domain_error(exc)
        return Response(
            AppStorePurchaseSerializer(
                {"payment_attempt_id": attempt.id, "product_id": product_id}
            ).data,
            status=status.HTTP_201_CREATED,
        )


class AppStoreTransactionView(APIView):
    """The app hands over the transaction Apple signed. Safe to send again.

    The buyer is the account that started the purchase, read from Apple's signature, not whoever
    is signed in: a purchase left unfinished can be delivered after a different sign-in.
    """

    permission_classes = (IsAuthenticated,)

    @extend_schema(
        operation_id="app_store_transaction_deliver",
        request=AppStoreTransactionSerializer,
        responses=AppStoreTransactionResultSerializer,
    )
    def post(self, request: Request) -> Response:
        body = AppStoreTransactionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        attempt = app_store.apply_signed_transaction(
            app=body.validated_data["app"], signed=body.validated_data["signed_transaction"]
        )
        return Response(
            AppStoreTransactionResultSerializer(
                {
                    "payment_attempt_id": attempt.id,
                    "delivered": attempt.status == attempt.Status.CAPTURED,
                }
            ).data
        )


class AppStoreNotificationView(APIView):
    """App Store Server Notifications (version 2). Apple's signature is the authentication."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        operation_id="app_store_notification",
        tags=["Payment Webhooks"],
        parameters=[OpenApiParameter("app", str, OpenApiParameter.PATH, enum=app_store.APPS)],
        request=AppStoreNotificationSerializer,
        responses=AppStoreNotificationResultSerializer,
        auth=[],
    )
    def post(self, request: Request, app: str) -> Response:
        AppStoreCatalogueQuerySerializer(data={"app": app}).is_valid(raise_exception=True)
        body = AppStoreNotificationSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        handled = app_store.apply_notification(app=app, signed=body.validated_data["signedPayload"])
        return Response(AppStoreNotificationResultSerializer({"handled": handled}).data)

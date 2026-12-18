"""HTTP surface for stays monetisation. Thin: every rule lives in ``apps.stay.monetisation``."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.stay import monetisation
from apps.stay.models import (
    Property,
    StayContactPlan,
    StayContactUnlock,
    StayFeaturedSlot,
    StaySubscription,
)
from apps.stay.serializers import (
    AssignFeaturedSlotSerializer,
    FlagUnlockSerializer,
    MyStayUnlockSerializer,
    OpsStayContactPlanSerializer,
    OpsStayPricingChangeSerializer,
    OpsStaySubscriptionSerializer,
    OpsStayUnlockSerializer,
    StartContactPlanPurchaseSerializer,
    StartFeaturedSlotPurchaseSerializer,
    StayContactBalanceSerializer,
    StayContactPassSerializer,
    StayContactPlanSerializer,
    StayContactSerializer,
    StayFeaturedSlotSerializer,
    StayMonetizationSettingsSerializer,
)
from apps.stay.services import StayStateError
from apps.stay.views import _partner, _raise_domain_error
from common.pagination import (
    CURSOR_PARAMETER,
    OperationsNewestFirstPagination,
    page_serializer,
    paginated,
)

_NO_STORE = {"Cache-Control": "private, no-store"}


def _idempotency_key(request: Any) -> str:
    return str(request.headers.get("Idempotency-Key") or timezone.now().timestamp())


def _property(property_id: UUID) -> Property:
    return get_object_or_404(
        Property.objects.select_related("host__user", "variant"), id=property_id
    )


def _contact_payload(user: Any, prop: Property) -> dict[str, Any]:
    state = monetisation.unlock_state(user, prop)
    contact = monetisation.contact_details(prop) if state["is_unlocked"] else None
    return {"unlock_state": state, "contact": contact}


# ---------------------------------------------------------------------------------------------
# Customer
# ---------------------------------------------------------------------------------------------


class StayContactView(APIView):
    """What the Contact Owner button should do, and the owner's details once unlocked."""

    permission_classes = (permissions.AllowAny,)

    @extend_schema(operation_id="stays_contact_retrieve", responses=StayContactSerializer)
    def get(self, request: Any, property_id: UUID) -> Response:
        prop = _property(property_id)
        data = StayContactSerializer(_contact_payload(request.user, prop)).data
        return Response(data, headers=_NO_STORE)


class StayUnlockView(APIView):
    """Spend a free contact or a plan credit on this property. Repeating it costs nothing.

    ``contact_plan_required`` means the customer has nothing left: show the plans.
    """

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="stays_contact_unlock", request=None, responses=StayContactSerializer
    )
    def post(self, request: Any, property_id: UUID) -> Response:
        prop = _property(property_id)
        try:
            monetisation.unlock_contact(customer=request.user, prop=prop)
        except StayStateError as exc:
            _raise_domain_error(exc)
        data = StayContactSerializer(_contact_payload(request.user, prop)).data
        return Response(data, headers=_NO_STORE)


class StayContactPlanListView(APIView):
    permission_classes = (permissions.AllowAny,)

    @extend_schema(
        operation_id="stays_contact_plans_list", responses=StayContactPlanSerializer(many=True)
    )
    def get(self, _request: Any) -> Response:
        plans = StayContactPlan.objects.filter(is_active=True)
        return Response(StayContactPlanSerializer(plans, many=True).data)


class MyStayContactPlanPurchaseView(APIView):
    """Pay for a plan from a property page. The property unlocks when the payment is captured.

    Open Razorpay with ``payment_attempt_id`` (``GET /payment-attempts/{id}/``).
    """

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_stay_contact_plans_purchase",
        request=StartContactPlanPurchaseSerializer,
        responses={201: StayContactPassSerializer},
    )
    def post(self, request: Any) -> Response:
        ser = StartContactPlanPurchaseSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        plan = get_object_or_404(StayContactPlan, id=ser.validated_data["plan_id"])
        prop = _property(ser.validated_data["property_id"])
        try:
            contact_pass = monetisation.start_contact_plan_purchase(
                customer=request.user,
                plan=plan,
                prop=prop,
                idempotency_key=_idempotency_key(request),
            )
        except StayStateError as exc:
            _raise_domain_error(exc)
        return Response(
            StayContactPassSerializer(contact_pass).data, status=status.HTTP_201_CREATED
        )


class MyStayContactBalanceView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(operation_id="me_stay_contact_balance", responses=StayContactBalanceSerializer)
    def get(self, request: Any) -> Response:
        data = {
            **monetisation.contact_balance(request.user),
            "unlocked_count": StayContactUnlock.objects.filter(customer=request.user).count(),
        }
        return Response(StayContactBalanceSerializer(data).data, headers=_NO_STORE)


class MyStayUnlocksView(APIView):
    """Every property this customer unlocked, with the owner's details."""

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_stay_unlocks_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(MyStayUnlockSerializer, "MyStayUnlockPage"),
    )
    def get(self, request: Any) -> Response:
        rows = StayContactUnlock.objects.filter(customer=request.user).select_related(
            "property__host__user", "property__variant__service"
        )
        return paginated(request, self, rows, MyStayUnlockSerializer)


class MyStayUnlockFlagView(APIView):
    """Report a wrong or unreachable number. Operations checks it and may replace the credit."""

    permission_classes = (permissions.IsAuthenticated,)

    @extend_schema(
        operation_id="me_stay_unlocks_flag",
        request=FlagUnlockSerializer,
        responses=MyStayUnlockSerializer,
    )
    def post(self, request: Any, unlock_id: UUID) -> Response:
        ser = FlagUnlockSerializer(data=request.data or {})
        ser.is_valid(raise_exception=True)
        unlock = get_object_or_404(
            StayContactUnlock.objects.select_related("property__host__user"),
            id=unlock_id,
            customer=request.user,
        )
        unlock = monetisation.flag_unlock(
            unlock=unlock, customer=request.user, reason=ser.validated_data["reason"]
        )
        return Response(MyStayUnlockSerializer(unlock).data)


# ---------------------------------------------------------------------------------------------
# Partner
# ---------------------------------------------------------------------------------------------


class PartnerFeaturedSlotCollectionView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_stays_featured_slots_list",
        responses=StayFeaturedSlotSerializer(many=True),
    )
    def get(self, request: Any) -> Response:
        partner = _partner(request.user)
        slots = StayFeaturedSlot.objects.filter(
            host=partner,
            status=StayFeaturedSlot.Status.ACTIVE,
            ends_at__gt=timezone.now(),
        ).select_related("property")
        return Response(StayFeaturedSlotSerializer(slots, many=True).data)

    @extend_schema(
        operation_id="partner_stays_featured_slots_purchase",
        request=StartFeaturedSlotPurchaseSerializer,
        responses={201: StayFeaturedSlotSerializer},
    )
    def post(self, request: Any) -> Response:
        partner = _partner(request.user)
        ser = StartFeaturedSlotPurchaseSerializer(data=request.data or {})
        ser.is_valid(raise_exception=True)
        try:
            slot = monetisation.start_featured_slot_purchase(
                host=partner,
                idempotency_key=_idempotency_key(request),
                days=ser.validated_data.get("days"),
            )
        except (StayStateError, PermissionError) as exc:
            _raise_domain_error(exc)
        return Response(StayFeaturedSlotSerializer(slot).data, status=status.HTTP_201_CREATED)


class PartnerFeaturedSlotAssignView(APIView):
    permission_classes = (IsPartnerUser,)

    @extend_schema(
        operation_id="partner_stays_featured_slots_assign",
        request=AssignFeaturedSlotSerializer,
        responses=StayFeaturedSlotSerializer,
    )
    def post(self, request: Any, slot_id: UUID) -> Response:
        ser = AssignFeaturedSlotSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        partner = _partner(request.user)
        slot = get_object_or_404(StayFeaturedSlot, id=slot_id, host=partner)
        prop_id = ser.validated_data["property_id"]
        prop = get_object_or_404(Property, id=prop_id, host=partner) if prop_id else None
        try:
            slot = monetisation.assign_featured_slot(host=partner, slot=slot, prop=prop)
        except (StayStateError, PermissionError) as exc:
            _raise_domain_error(exc)
        return Response(StayFeaturedSlotSerializer(slot).data)


# ---------------------------------------------------------------------------------------------
# Operations
# ---------------------------------------------------------------------------------------------


class OpsStayContactPlanCollectionView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stay_contact_plans_list",
        responses=OpsStayContactPlanSerializer(many=True),
    )
    def get(self, _request: Any) -> Response:
        plans = StayContactPlan.objects.all()
        return Response(OpsStayContactPlanSerializer(plans, many=True).data)

    @extend_schema(
        operation_id="ops_stay_contact_plans_create",
        request=OpsStayContactPlanSerializer,
        responses={201: OpsStayContactPlanSerializer},
    )
    def post(self, request: Any) -> Response:
        ser = OpsStayContactPlanSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        plan = monetisation.save_with_history(
            ser, actor=request.user, object_type="stay_contact_plan"
        )
        return Response(OpsStayContactPlanSerializer(plan).data, status=status.HTTP_201_CREATED)


class OpsStayContactPlanDetailView(APIView):
    """Price changes apply to new purchases only; passes already bought keep what they got."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stay_contact_plans_update",
        request=OpsStayContactPlanSerializer,
        responses=OpsStayContactPlanSerializer,
    )
    def patch(self, request: Any, plan_id: UUID) -> Response:
        plan = get_object_or_404(StayContactPlan, id=plan_id)
        ser = OpsStayContactPlanSerializer(plan, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        plan = monetisation.save_with_history(
            ser, actor=request.user, object_type="stay_contact_plan"
        )
        return Response(OpsStayContactPlanSerializer(plan).data)


class OpsStayMonetizationSettingsView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stay_monetization_settings_retrieve",
        responses=StayMonetizationSettingsSerializer,
    )
    def get(self, _request: Any) -> Response:
        return Response(StayMonetizationSettingsSerializer(monetisation.get_settings()).data)

    @extend_schema(
        operation_id="ops_stay_monetization_settings_update",
        request=StayMonetizationSettingsSerializer,
        responses=StayMonetizationSettingsSerializer,
    )
    def patch(self, request: Any) -> Response:
        ser = StayMonetizationSettingsSerializer(
            monetisation.get_settings(), data=request.data, partial=True
        )
        ser.is_valid(raise_exception=True)
        row = monetisation.save_with_history(
            ser, actor=request.user, object_type="stay_pricing_settings"
        )
        return Response(StayMonetizationSettingsSerializer(row).data)


class OpsStayUnlockCollectionView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stay_unlocks_list",
        parameters=[
            OpenApiParameter(
                "flagged",
                OpenApiTypes.BOOL,
                OpenApiParameter.QUERY,
                description="true: only contacts a customer reported as wrong.",
            ),
            CURSOR_PARAMETER,
        ],
        responses=page_serializer(OpsStayUnlockSerializer, "OpsStayUnlockPage"),
    )
    def get(self, request: Any) -> Response:
        rows = StayContactUnlock.objects.select_related("customer", "property")
        if (request.query_params.get("flagged") or "").lower() == "true":
            rows = rows.filter(flagged_at__isnull=False)
        return paginated(
            request, self, rows, OpsStayUnlockSerializer, pagination=OperationsNewestFirstPagination
        )


class OpsStayUnlockReplaceCreditView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stay_unlocks_replace_credit",
        request=None,
        responses=OpsStayUnlockSerializer,
    )
    def post(self, _request: Any, unlock_id: UUID) -> Response:
        unlock = get_object_or_404(StayContactUnlock, id=unlock_id)
        try:
            monetisation.replace_unlock_credit(unlock=unlock)
        except StayStateError as exc:
            _raise_domain_error(exc)
        unlock.refresh_from_db()
        return Response(OpsStayUnlockSerializer(unlock).data)


class OpsStaySubscriptionCollectionView(APIView):
    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stay_subscriptions_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(OpsStaySubscriptionSerializer, "OpsStaySubscriptionPage"),
    )
    def get(self, request: Any) -> Response:
        rows = StaySubscription.objects.exclude(
            status=StaySubscription.Status.PENDING_ACTIVATION
        ).select_related("plan", "host__user")
        return paginated(
            request,
            self,
            rows,
            OpsStaySubscriptionSerializer,
            pagination=OperationsNewestFirstPagination,
        )


class OpsStayPricingHistoryView(APIView):
    """Every change to Stays prices, limits and tax settings: who, when, old and new value."""

    permission_classes = (IsOperationsUser,)

    @extend_schema(
        operation_id="ops_stay_pricing_history_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(OpsStayPricingChangeSerializer, "OpsStayPricingChangePage"),
    )
    def get(self, request: Any) -> Response:
        from apps.identity.models import AccessAuditEvent  # noqa: PLC0415

        rows = AccessAuditEvent.objects.filter(
            action=monetisation.PRICING_CHANGE_ACTION
        ).select_related("actor")
        return paginated(
            request,
            self,
            rows,
            OpsStayPricingChangeSerializer,
            pagination=OperationsNewestFirstPagination,
        )

"""Operations review and resolution of financial exceptions."""

from typing import Any, cast
from uuid import UUID

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce.documents.money import format_money
from apps.commerce.models import Booking, FinancialException, Order
from apps.commerce.services.payment_summary import refund_cash_parts
from apps.identity.models import User
from apps.identity.services import record_access_event
from apps.partners.models import PartnerProfile
from apps.partners.permissions import IsOperationsUser
from apps.rental.models import RentalBooking
from apps.requirements.models import CustomerRequirement, Engagement
from apps.stay.models import StayDocument, StayReservation
from common.pagination import OperationsNewestFirstPagination, page_serializer

ALERT_TITLES = {
    "payment_reconciliation_failed": "Payment reconciliation failed",
    "refund_reconciliation_failed": "Refund reconciliation failed",
    "booking_not_cancellable_after_refund": "Refund completed but booking cancellation failed",
    "stay_reservation_not_cancellable_after_refund": "Refund completed, stay cancellation failed",
    "refund_after_partner_paid": "Refund after the partner was paid",
    "capture_after_terminal": "Payment received after checkout closed",
    "capture_without_capacity": "Payment received without available capacity",
    "provider_payment_amount_mismatch": "Payment amount differs from the expected amount",
    "provider_refund_failed": "Refund failed at the payment provider",
    "authorized_not_captured": "Payment authorized but awaiting capture",
    "provider_order_ambiguous": "Payment order needs confirmation",
    "provider_order_amount_mismatch": "Payment order amount differs",
    "provider_payment_reference_missing": "Payment reference is missing",
    "provider_refund_ambiguous": "Refund outcome needs confirmation",
    "provider_refund_rejected": "Payment provider rejected the refund",
    "provider_refund_not_found": "Refund sent, but not found at the payment provider",
    "provider_refund_mismatch": "Refund at the provider differs from ours",
    "provider_refund_failed_after_success": "Provider says a completed refund failed",
    "provider_refund_paid_after_failure": "Provider paid a refund we had marked failed",
    "multiple_provider_refunds": "Several provider refunds match one refund",
    "refund_result_not_applied": "Refund answer received but not recorded",
    "multiple_provider_orders": "Several payment orders were found",
    "reconciled_order_amount_mismatch": "Reconciliation found a different order amount",
    "capture_after_funding_released": "Payment received after the wallet and coins were released",
    "duplicate_capture": "Paid twice; the second payment is being returned",
    "capture_not_applied": "Payment received that could not be used",
    "rental_paid_after_cancellation": "Rental paid after the booking was cancelled",
    "rental_booking_not_cancellable_after_refund": "Refund completed, rental cancellation failed",
    "waived_fee_has_a_capture": "A waived booking fee has a payment on record",
    "charged_fee_without_a_capture": "A booking fee was charged but no payment is on record",
    "forfeit_split_does_not_reconcile": "Forfeited fee split does not add up",
    "refunded_fee_without_a_settled_refund": "Booking fee marked refunded without a settled refund",
    "unlock_without_a_capture": "Quote unlock granted without a captured payment",
    "refunded_unlock_without_a_settled_refund": "Quote unlock refunded without a settled refund",
    "visit_plan_does_not_reconcile": "Visit plan payments do not add up",
    "staged_total_does_not_reconcile": "Staged project payments do not add up",
    "refunded_more_than_funded": "More was refunded than was funded",
}


class FinancialAlertSerializer(serializers.ModelSerializer[FinancialException]):
    title = serializers.SerializerMethodField()
    payment_purpose = serializers.CharField(source="payment_attempt.purpose", default="")
    payment_online_paise = serializers.IntegerField(
        source="payment_attempt.gateway_amount_paise",
        default=0,
        help_text="What the payment took online, without any coupon, V Coins or wallet share.",
    )
    refund_cash_paise = serializers.SerializerMethodField(
        help_text="The money the refund returns, without its coupon and V Coins shares."
    )
    parties = serializers.SerializerMethodField()

    class Meta:
        model = FinancialException
        fields = (
            "id",
            "kind",
            "code",
            "status",
            "title",
            "context",
            "created_at",
            "resolved_at",
            "resolved_by",
            "resolution_note",
            "payment_purpose",
            "payment_online_paise",
            "refund_cash_paise",
            "parties",
        )

    def get_refund_cash_paise(self, obj: FinancialException) -> int:
        return sum(refund_cash_parts(obj.refund)) if obj.refund is not None else 0

    def get_title(self, obj: FinancialException) -> str:
        if obj.code == "refund_after_partner_paid":
            bookings = obj.context.get("bookings", [])
            partners = {
                str(partner.id): partner.display_name
                for partner in PartnerProfile.objects.filter(
                    id__in=[row["partner_id"] for row in bookings]
                )
            }
            details = [
                f"recover {format_money(row['reversed_paise'])} from "
                f"{partners.get(row['partner_id'], 'partner')} "
                f"(balance {format_money(row['partner_available_paise'])})"
                for row in bookings
            ]
            return ALERT_TITLES[obj.code] + (": " + ", ".join(details) if details else "")
        if obj.code.startswith("m2_chargeback_"):
            return "The customer's bank reversed the payment"
        return ALERT_TITLES.get(obj.code, obj.code.replace("_", " ").capitalize())

    def get_parties(self, obj: FinancialException) -> dict[str, Any]:
        return resolve_parties(obj)


def _name(user: Any) -> str:
    if user is None:
        return ""
    return str(getattr(user, "full_name", "") or getattr(user, "email", "") or user.pk)


class _Parties:
    """Collects the people and records one alert touches, from whichever handle it kept."""

    def __init__(self, alert: FinancialException) -> None:
        self.alert = alert
        self.context: dict[str, Any] = alert.context or {}
        self.customers: dict[str, str] = {}
        self.partners: dict[str, str] = {}
        self.bookings: list[dict[str, Any]] = []
        self.order_ids: set[Any] = set()
        self.group_ids: set[Any] = set()

    def customer(self, user: Any) -> None:
        if user is not None:
            self.customers[str(user.pk)] = _name(user)

    def partner(self, partner: Any) -> None:
        if partner is not None:
            self.partners[str(partner.pk)] = partner.display_name

    def booking(self, record: Any, kind: str, partner: Any) -> None:
        self.customer(record.customer)
        self.partner(partner)
        self.bookings.append(
            {
                "id": str(record.pk),
                "kind": kind,
                "status": record.status,
                "partner_name": partner.display_name if partner is not None else "",
            }
        )

    def from_payment_and_refund(self) -> None:
        attempt, refund = self.alert.payment_attempt, self.alert.refund
        if refund is not None and refund.order_id:
            self.order_ids.add(refund.order_id)
        if attempt is not None and attempt.booking_group_id:
            self.group_ids.add(attempt.booking_group_id)
        for key, ids in (("booking_group_id", self.group_ids), ("order_id", self.order_ids)):
            if self.context.get(key):
                ids.add(self.context[key])

    def from_bookings(self) -> None:
        rows = self.context.get("bookings", [])
        booking_ids = [row["booking_id"] for row in rows if row.get("booking_id")]
        if self.context.get("booking_id"):
            booking_ids.append(self.context["booking_id"])
        if booking_ids and self.alert.code.startswith("rental_"):
            rental = (
                RentalBooking.objects.filter(id__in=booking_ids)
                .select_related("customer", "asset__partner")
                .first()
            )
            if rental is not None:
                self.booking(rental, "rental", rental.asset.partner)
                return
        if booking_ids or self.group_ids or self.order_ids:
            found = Booking.objects.filter(
                Q(id__in=booking_ids)
                | Q(order_id__in=self.order_ids)
                | Q(order__booking_group_id__in=self.group_ids)
            ).select_related("customer", "partner", "order")
            for booking in found:
                self.order_ids.add(booking.order_id)
                self.booking(booking, "home_service", booking.partner)
        for row in rows:
            if row.get("partner_id"):
                self.partner(PartnerProfile.objects.filter(id=row["partner_id"]).first())

    def from_stay_and_requirement(self) -> None:
        if self.context.get("reservation_id"):
            reservation = (
                StayReservation.objects.filter(id=self.context["reservation_id"])
                .select_related("customer", "property__host")
                .first()
            )
            if reservation is not None:
                self.booking(reservation, "stay", reservation.property.host)
        requirement_id = self.context.get("requirement_id")
        if requirement_id:
            requirement = (
                CustomerRequirement.objects.filter(id=requirement_id)
                .select_related("customer")
                .first()
            )
            if requirement is not None:
                self.booking(requirement, "requirement", None)
            for engagement in Engagement.objects.filter(
                requirement_id=requirement_id
            ).select_related("partner"):
                self.partner(engagement.partner)
        if self.context.get("partner_id"):
            self.partner(PartnerProfile.objects.filter(id=self.context["partner_id"]).first())

    def from_stay_documents(self) -> None:
        documents = StayDocument.objects.filter(
            payment_attempt_id=self.alert.payment_attempt_id, kind="INVOICE"
        ).select_related("buyer", "partner")
        for document in documents:
            self.customer(document.buyer)
            self.partner(document.partner)

    def orders(self) -> list[dict[str, Any]]:
        rows = []
        orders = Order.objects.filter(
            Q(id__in=self.order_ids) | Q(booking_group_id__in=self.group_ids)
        ).select_related("customer")
        for order in orders:
            self.customer(order.customer)
            rows.append(
                {
                    "id": str(order.id),
                    "customer_name": _name(order.customer),
                    "status": order.status,
                    "total_paise": order.total_paise,
                }
            )
        return rows


def resolve_parties(alert: FinancialException) -> dict[str, Any]:
    """Every customer, partner, order and booking an alert touches, whatever recorded it.

    Alerts come from about twenty places and each keeps a different handle on the money: a refund,
    a payment, a booking group, a booking, a stay reservation, a rental booking or an M2
    requirement. This gathers them all so the Who column is never empty when the records exist.
    """
    found = _Parties(alert)
    found.from_payment_and_refund()
    found.from_bookings()
    found.from_stay_and_requirement()
    found.from_stay_documents()
    orders = found.orders()
    return {
        "customers": [{"id": key, "name": value} for key, value in found.customers.items()],
        "customer_names": list(found.customers.values()),
        "orders": orders,
        "partners": [{"id": key, "display_name": value} for key, value in found.partners.items()],
        "bookings": found.bookings,
        "booking_ids": [row["id"] for row in found.bookings],
    }


class ResolveFinancialAlertSerializer(serializers.Serializer[dict[str, Any]]):
    note = serializers.CharField(max_length=4000, allow_blank=False, trim_whitespace=True)


class FinancialAlertListView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        parameters=[OpenApiParameter(name, str) for name in ("status", "kind", "code", "cursor")],
        responses=page_serializer(FinancialAlertSerializer, "FinancialAlertPage"),
    )
    def get(self, request: Request) -> Response:
        rows = FinancialException.objects.select_related("payment_attempt", "refund", "resolved_by")
        for field in ("status", "kind", "code"):
            if value := request.query_params.get(field):
                rows = rows.filter(**{field: value})
        paginator = OperationsNewestFirstPagination()
        page = paginator.paginate_queryset(rows, request, self)
        return paginator.get_paginated_response(FinancialAlertSerializer(page, many=True).data)


class FinancialAlertResolveView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(request=ResolveFinancialAlertSerializer, responses=FinancialAlertSerializer)
    @transaction.atomic
    def post(self, request: Request, alert_id: UUID) -> Response:
        data = ResolveFinancialAlertSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        alert = get_object_or_404(FinancialException.objects.select_for_update(), pk=alert_id)
        if alert.status != FinancialException.Status.RESOLVED:
            alert.status = FinancialException.Status.RESOLVED
            alert.resolved_at = timezone.now()
            alert.resolved_by = cast(User, request.user)
            alert.resolution_note = data.validated_data["note"]
            alert.save(update_fields=("status", "resolved_at", "resolved_by", "resolution_note"))
            record_access_event(
                actor=cast(User, request.user),
                subject_user=None,
                action="commerce.financial_exception_resolved",
                object_type="financial_exception",
                object_id=alert.id,
                metadata={"note": alert.resolution_note},
            )
        return Response(FinancialAlertSerializer(alert).data)

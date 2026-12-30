"""Operations' side of shared trips: watching rides, settling problems, and setting the rules."""

from typing import Any
from uuid import UUID

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import status as http_status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.commerce.models import Refund
from apps.partners.models import PartnerProfile
from apps.partners.permissions import HasRecentOperationsStepUp, IsOperationsUser
from apps.rides.models import RideSosEvent
from apps.shared_trips import care, ops_selectors, setup, trip
from apps.shared_trips.access import current_rules
from apps.shared_trips.base import REFUND_RETRY
from apps.shared_trips.drivers import set_woman_verified
from apps.shared_trips.http import read, run_once
from apps.shared_trips.models import (
    DisputeStatus,
    RideStatus,
    SharedCar,
    SharedDispute,
    SharedReport,
    SharedRoute,
    SharedSos,
    SharedSuspension,
    SharedTripRules,
)
from apps.shared_trips.ops_serializers import (
    DecisionNoteSerializer,
    OpsBlockedSerializer,
    OpsCarOwnerSerializer,
    OpsCountsSerializer,
    OpsDecideDisputeSerializer,
    OpsDecideReportSerializer,
    OpsDisputeRowSerializer,
    OpsDisputeSerializer,
    OpsNoShowSerializer,
    OpsReportRowSerializer,
    OpsReportSerializer,
    OpsRideFilterSerializer,
    OpsRouteSerializer,
    OpsRouteWriteSerializer,
    OpsRulesPageSerializer,
    OpsRulesSerializer,
    OpsRulesWriteSerializer,
    OpsSharedRefundSerializer,
    OpsSharedRideRowSerializer,
    OpsSharedRideSerializer,
    OpsSharedSosSerializer,
    OpsWomanCheckSerializer,
    ReasonSerializer,
    SosNoteSerializer,
)
from common.pagination import (
    CURSOR_PARAMETER,
    STATUS_PARAMETER,
    OperationsNewestFirstPagination,
    filter_statuses,
    page_serializer,
    paginated,
)
from common.schema import IDEMPOTENCY_KEY_HEADER

_OPERATIONS = (IsOperationsUser,)
#: Money and rules: the operator confirmed a code in the last few minutes.
_STEPPED_UP = (IsAuthenticated, IsOperationsUser, HasRecentOperationsStepUp)
_HISTORY_SHOWN = 50


class SoonestRide(OperationsNewestFirstPagination):
    ordering = ("departs_at", "id")


class LatestRide(OperationsNewestFirstPagination):
    ordering = ("-departs_at", "-id")


class OldestFirst(OperationsNewestFirstPagination):
    ordering = ("created_at", "id")


def _done() -> Response:
    return Response(status=http_status.HTTP_204_NO_CONTENT)


# Rides ----------------------------------------------------------------------------------------


class OpsRidesView(APIView):
    """Shared rides. Coming ones soonest first; finished ones latest first."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_rides_list",
        parameters=[OpsRideFilterSerializer, STATUS_PARAMETER, CURSOR_PARAMETER],
        responses=page_serializer(OpsSharedRideRowSerializer, "PaginatedOperationsSharedRides"),
    )
    def get(self, request: Any) -> Response:
        query = read(OpsRideFilterSerializer, request.query_params)
        route = get_object_or_404(SharedRoute, pk=query["route"]) if "route" in query else None
        rows = filter_statuses(
            ops_selectors.rides(leaving_on=query.get("leaving_on"), route=route),
            request,
            RideStatus.values,
        )
        ended = {RideStatus.COMPLETED, RideStatus.CANCELLED}
        wanted = {
            part.strip().upper()
            for part in request.query_params.get("status", "").split(",")
            if part.strip()
        }
        soonest = bool(wanted) and not wanted & ended
        return paginated(
            request,
            self,
            rows,
            OpsSharedRideRowSerializer,
            pagination=SoonestRide if soonest else LatestRide,
        )


class OpsRideView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_rides_retrieve", responses=OpsSharedRideSerializer
    )
    def get(self, request: Any, ride_id: UUID) -> Response:
        del request
        ride = get_object_or_404(ops_selectors.ride_details(), pk=ride_id)
        return Response(OpsSharedRideSerializer(ride).data)


class OpsCancelRideView(APIView):
    """Force cancel. Everyone waiting or travelling is refunded in full."""

    permission_classes = _STEPPED_UP

    @extend_schema(
        operation_id="operations_shared_trips_rides_cancel",
        request=ReasonSerializer,
        responses={204: None},
    )
    def post(self, request: Any, ride_id: UUID) -> Response:
        care.operations_cancel(
            operator=request.user,
            ride_id=ride_id,
            reason=read(ReasonSerializer, request.data)["reason"],
        )
        return _done()


class OpsUnlockPinView(APIView):
    """Give the driver new tries at a boarding PIN, after checking who the passenger is."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_bookings_unlock_pin",
        request=None,
        responses={204: None},
    )
    def post(self, request: Any, booking_id: UUID) -> Response:
        trip.unlock_pin(operator=request.user, booking_id=booking_id)
        return _done()


# SOS ------------------------------------------------------------------------------------------


class OpsSharedSosView(APIView):
    """SOS alerts from shared rides, oldest first."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_sos_list",
        parameters=[STATUS_PARAMETER, CURSOR_PARAMETER],
        responses=page_serializer(OpsSharedSosSerializer, "PaginatedOperationsSharedSos"),
    )
    def get(self, request: Any) -> Response:
        rows = filter_statuses(
            SharedSos.objects.select_related("ride__driver__user", "raised_by", "resolved_by"),
            request,
            SharedSos.Status.values,
        )
        return paginated(request, self, rows, OpsSharedSosSerializer, pagination=OldestFirst)


class OpsResolveSosView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_sos_resolve",
        request=SosNoteSerializer,
        responses={204: None},
    )
    def post(self, request: Any, sos_id: UUID) -> Response:
        care.resolve_sos(
            operator=request.user, sos_id=sos_id, note=read(SosNoteSerializer, request.data)["note"]
        )
        return _done()


# Disputes, no-shows and refunds ---------------------------------------------------------------


class OpsDisputesView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_disputes_list",
        parameters=[STATUS_PARAMETER, CURSOR_PARAMETER],
        responses=page_serializer(OpsDisputeRowSerializer, "PaginatedOperationsSharedDisputes"),
    )
    def get(self, request: Any) -> Response:
        rows = filter_statuses(ops_selectors.disputes(), request, DisputeStatus.values)
        return paginated(
            request,
            self,
            rows,
            OpsDisputeRowSerializer,
            pagination=OperationsNewestFirstPagination,
        )


class OpsDisputeView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_disputes_retrieve", responses=OpsDisputeSerializer
    )
    def get(self, request: Any, dispute_id: UUID) -> Response:
        del request
        dispute = get_object_or_404(ops_selectors.disputes(), pk=dispute_id)
        return Response(OpsDisputeSerializer(dispute).data)


class OpsDecideDisputeView(APIView):
    """Refund the passenger in full, or keep the charge and release the driver's money."""

    permission_classes = _STEPPED_UP

    @extend_schema(
        operation_id="operations_shared_trips_disputes_decide",
        request=OpsDecideDisputeSerializer,
        responses={204: None},
    )
    def post(self, request: Any, dispute_id: UUID) -> Response:
        care.decide_dispute(
            operator=request.user,
            dispute_id=dispute_id,
            **read(OpsDecideDisputeSerializer, request.data),
        )
        return _done()


class OpsNoShowsView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_no_shows_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(OpsNoShowSerializer, "PaginatedOperationsSharedNoShows"),
    )
    def get(self, request: Any) -> Response:
        return paginated(
            request,
            self,
            ops_selectors.no_shows(),
            OpsNoShowSerializer,
            pagination=OperationsNewestFirstPagination,
        )


class OpsRefundsView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_refunds_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(OpsSharedRefundSerializer, "PaginatedOperationsSharedRefunds"),
    )
    def get(self, request: Any) -> Response:
        sent_again = {
            key.removeprefix(REFUND_RETRY)
            for key in Refund.objects.filter(idempotency_key__startswith=REFUND_RETRY).values_list(
                "idempotency_key", flat=True
            )
        }
        return paginated(
            request,
            self,
            ops_selectors.refunds(),
            OpsSharedRefundSerializer,
            pagination=OperationsNewestFirstPagination,
            context={"sent_again": sent_again},
        )


class OpsRetryRefundView(APIView):
    """Send a failed refund again."""

    permission_classes = _STEPPED_UP

    @extend_schema(
        operation_id="operations_shared_trips_refunds_retry", request=None, responses={204: None}
    )
    def post(self, request: Any, refund_id: UUID) -> Response:
        care.retry_refund(operator=request.user, refund_id=refund_id)
        return _done()


# Reports and blocked people -------------------------------------------------------------------


class OpsReportsView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_reports_list",
        parameters=[STATUS_PARAMETER, CURSOR_PARAMETER],
        responses=page_serializer(OpsReportRowSerializer, "PaginatedOperationsSharedReports"),
    )
    def get(self, request: Any) -> Response:
        rows = filter_statuses(ops_selectors.reports(), request, SharedReport.Status.values)
        return paginated(
            request,
            self,
            rows,
            OpsReportRowSerializer,
            pagination=OperationsNewestFirstPagination,
        )


class OpsReportView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_reports_retrieve", responses=OpsReportSerializer
    )
    def get(self, request: Any, report_id: UUID) -> Response:
        del request
        report = get_object_or_404(ops_selectors.reports(), pk=report_id)
        return Response(OpsReportSerializer(report).data)


class OpsDecideReportView(APIView):
    """Close a report, with or without a warning to the person it is about."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_reports_decide",
        request=OpsDecideReportSerializer,
        responses={204: None},
    )
    def post(self, request: Any, report_id: UUID) -> Response:
        care.decide_report(
            operator=request.user,
            report_id=report_id,
            **read(OpsDecideReportSerializer, request.data),
        )
        return _done()


class OpsBlockView(APIView):
    """Block the person a report is about: their upcoming rides and bookings are cancelled and
    refunded."""

    permission_classes = _STEPPED_UP

    @extend_schema(
        operation_id="operations_shared_trips_reports_block",
        request=DecisionNoteSerializer,
        responses={204: None},
    )
    def post(self, request: Any, report_id: UUID) -> Response:
        care.decide_report(
            operator=request.user,
            report_id=report_id,
            outcome=SharedReport.Status.BLOCKED,
            **read(DecisionNoteSerializer, request.data),
        )
        return _done()


class OpsBlockedView(APIView):
    """People who can't use shared trips now."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_blocked_list",
        parameters=[CURSOR_PARAMETER],
        responses=page_serializer(OpsBlockedSerializer, "PaginatedOperationsSharedBlocked"),
    )
    def get(self, request: Any) -> Response:
        return paginated(
            request,
            self,
            ops_selectors.blocked(),
            OpsBlockedSerializer,
            pagination=OperationsNewestFirstPagination,
        )


class OpsUnblockView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_blocked_lift",
        request=ReasonSerializer,
        responses={204: None},
    )
    def post(self, request: Any, suspension_id: UUID) -> Response:
        get_object_or_404(SharedSuspension, pk=suspension_id)
        care.lift_suspension(
            operator=request.user,
            suspension_id=suspension_id,
            reason=read(ReasonSerializer, request.data)["reason"],
        )
        return _done()


# Rules and routes -----------------------------------------------------------------------------


def _rules_page() -> Response:
    versions = list(SharedTripRules.objects.select_related("created_by")[:_HISTORY_SHOWN])
    current = next((rules for rules in versions if rules.is_active), None)
    return Response(OpsRulesPageSerializer({"current": current, "history": versions}).data)


class OpsRulesView(APIView):
    """The rules in force and every earlier version."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_rules_retrieve", responses=OpsRulesPageSerializer
    )
    def get(self, request: Any) -> Response:
        del request
        return _rules_page()


class OpsSaveRulesView(APIView):
    """Save a new version. Bookings already made keep theirs."""

    permission_classes = _STEPPED_UP

    @extend_schema(
        operation_id="operations_shared_trips_rules_create",
        request=OpsRulesWriteSerializer,
        responses={201: OpsRulesSerializer},
    )
    def post(self, request: Any) -> Response:
        data = read(OpsRulesWriteSerializer, request.data)
        rules = setup.save_rules(
            operator=request.user, base_version=data.pop("base_version"), changes=data
        )
        return Response(OpsRulesSerializer(rules).data, status=http_status.HTTP_201_CREATED)


def _route(route: SharedRoute, status: int = http_status.HTTP_200_OK) -> Response:
    return Response(
        OpsRouteSerializer(route, context={"rules": current_rules()}).data, status=status
    )


class OpsRoutesView(APIView):
    """The routes suggested to drivers and shown as popular."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_routes_list",
        responses=OpsRouteSerializer(many=True),
    )
    def get(self, request: Any) -> Response:
        del request
        rows = SharedRoute.objects.prefetch_related("stops")
        return Response(
            OpsRouteSerializer(rows, many=True, context={"rules": current_rules()}).data
        )

    @extend_schema(
        operation_id="operations_shared_trips_routes_create",
        request=OpsRouteWriteSerializer,
        parameters=[IDEMPOTENCY_KEY_HEADER],
        responses={201: OpsRouteSerializer},
    )
    def post(self, request: Any) -> Response:
        data = read(OpsRouteWriteSerializer, request.data)

        def command() -> tuple[int, dict[str, Any]]:
            route = setup.save_route(operator=request.user, route_id=None, **data)
            return http_status.HTTP_201_CREATED, {"id": str(route.pk)}

        status, body = run_once(request, "route", data, command)
        route = SharedRoute.objects.get(pk=body["id"])
        return _route(route, status)


class OpsRouteView(APIView):
    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_routes_update",
        request=OpsRouteWriteSerializer,
        responses=OpsRouteSerializer,
    )
    def put(self, request: Any, route_id: UUID) -> Response:
        data = read(OpsRouteWriteSerializer, request.data)
        return _route(setup.save_route(operator=request.user, route_id=route_id, **data))


# People ---------------------------------------------------------------------------------------


class OpsCarOwnerView(APIView):
    """A car owner's car and agreement, for the partner review."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_car_owners_retrieve",
        responses=OpsCarOwnerSerializer,
    )
    def get(self, request: Any, partner_id: UUID) -> Response:
        del request
        return Response(
            OpsCarOwnerSerializer(get_object_or_404(SharedCar, partner_id=partner_id)).data
        )


class OpsWomanCheckView(APIView):
    """Confirm, or take back, that a car owner is a woman and may offer women-only rides."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_car_owners_woman_check",
        request=OpsWomanCheckSerializer,
        responses=OpsCarOwnerSerializer,
    )
    def post(self, request: Any, partner_id: UUID) -> Response:
        get_object_or_404(PartnerProfile, pk=partner_id)
        car = set_woman_verified(
            operator=request.user,
            partner_id=partner_id,
            verified=read(OpsWomanCheckSerializer, request.data)["verified"],
        )
        return Response(OpsCarOwnerSerializer(car).data)


class OpsCountsView(APIView):
    """How many things wait in each Rides tab."""

    permission_classes = _OPERATIONS

    @extend_schema(
        operation_id="operations_shared_trips_counts_retrieve", responses=OpsCountsSerializer
    )
    def get(self, request: Any) -> Response:
        del request
        return Response(
            OpsCountsSerializer(
                {
                    # The SOS tab shows alerts from shared trips and private rides together.
                    "sos": SharedSos.objects.filter(status=SharedSos.Status.OPEN).count()
                    + RideSosEvent.objects.filter(status=RideSosEvent.Status.OPEN).count(),
                    "disputes": SharedDispute.objects.filter(status=DisputeStatus.OPEN).count(),
                    "reports": SharedReport.objects.filter(status=SharedReport.Status.OPEN).count(),
                }
            ).data
        )

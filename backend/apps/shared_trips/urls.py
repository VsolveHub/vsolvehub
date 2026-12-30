"""Routes under `/api/v1/`."""

from django.urls import path

from apps.shared_trips import driver_views as driver
from apps.shared_trips import ops_views as ops
from apps.shared_trips import views

app_name = "shared_trips"

_ME = "shared-trips/"
_BOOKING = f"{_ME}bookings/<uuid:booking_id>/"
_DRIVER = "partner/shared-trips/"
_DRIVER_RIDE = f"{_DRIVER}rides/<uuid:ride_id>/"
_DRIVER_BOOKING = f"{_DRIVER}bookings/<uuid:booking_id>/"
_OPS = "operations/shared-trips/"

urlpatterns = [
    path(f"{_ME}home/", views.HomeView.as_view(), name="home"),
    path(f"{_ME}search/", views.SearchView.as_view(), name="search"),
    path(f"{_ME}rides/<uuid:ride_id>/", views.RideView.as_view(), name="ride"),
    path(f"{_ME}rides/<uuid:ride_id>/driver/", views.DriverProfileView.as_view(), name="profile"),
    path(f"{_ME}saved-routes/", views.SavedRoutesView.as_view(), name="saved-routes"),
    path(f"{_ME}saved-routes/<uuid:route_id>/", views.SavedRouteView.as_view(), name="saved-route"),
    path(f"{_ME}alerts/", views.AlertsView.as_view(), name="alerts"),
    path(f"{_ME}alerts/<uuid:alert_id>/", views.AlertView.as_view(), name="alert"),
    path(f"{_ME}bookings/", views.BookingsView.as_view(), name="bookings"),
    path(_BOOKING, views.BookingView.as_view(), name="booking"),
    path(f"{_BOOKING}pay/", views.PayView.as_view(), name="pay"),
    path(f"{_BOOKING}withdraw/", views.WithdrawView.as_view(), name="withdraw"),
    path(f"{_BOOKING}cancel-preview/", views.CancelPreviewView.as_view(), name="cancel-preview"),
    path(f"{_BOOKING}cancel/", views.CancelSeatsView.as_view(), name="cancel"),
    path(f"{_BOOKING}accept-change/", views.AcceptChangeView.as_view(), name="accept-change"),
    path(f"{_BOOKING}messages/", views.MessagesView.as_view(), name="messages"),
    path(f"{_BOOKING}rating/", views.RateView.as_view(), name="rate"),
    path(f"{_BOOKING}sos/", views.SosView.as_view(), name="sos"),
    path(f"{_BOOKING}report/", views.ReportView.as_view(), name="report"),
    path(f"{_BOOKING}dispute/", views.DisputeView.as_view(), name="dispute"),
    # The car owner
    path(f"{_DRIVER}home/", driver.DriverHomeView.as_view(), name="driver-home"),
    path(f"{_DRIVER}car/", driver.DriverCarView.as_view(), name="driver-car"),
    path(f"{_DRIVER}plan/", driver.PlanView.as_view(), name="driver-plan"),
    path(f"{_DRIVER}earnings/", driver.DriverEarningsView.as_view(), name="driver-earnings"),
    path(f"{_DRIVER}rides/", driver.DriverRidesView.as_view(), name="driver-rides"),
    path(_DRIVER_RIDE, driver.DriverRideView.as_view(), name="driver-ride"),
    path(f"{_DRIVER_RIDE}cancel/", driver.CancelRideView.as_view(), name="driver-cancel"),
    path(f"{_DRIVER_RIDE}set-off/", driver.SetOffView.as_view(), name="driver-set-off"),
    path(f"{_DRIVER_RIDE}position/", driver.PositionView.as_view(), name="driver-position"),
    path(f"{_DRIVER_RIDE}arrive/", driver.ArriveView.as_view(), name="driver-arrive"),
    path(f"{_DRIVER_RIDE}leave-stop/", driver.LeaveStopView.as_view(), name="driver-leave"),
    path(f"{_DRIVER_RIDE}complete/", driver.CompleteView.as_view(), name="driver-complete"),
    path(f"{_DRIVER_RIDE}sos/", driver.DriverSosView.as_view(), name="driver-sos"),
    path(f"{_DRIVER}requests/", driver.DriverRequestsView.as_view(), name="driver-requests"),
    path(f"{_DRIVER_BOOKING}approve/", driver.ApproveRequestView.as_view(), name="approve"),
    path(f"{_DRIVER_BOOKING}decline/", driver.DeclineRequestView.as_view(), name="decline"),
    path(f"{_DRIVER_BOOKING}board/", driver.BoardView.as_view(), name="board"),
    path(f"{_DRIVER_BOOKING}no-show/", driver.NoShowView.as_view(), name="no-show"),
    path(f"{_DRIVER_BOOKING}drop-off/", driver.DropOffView.as_view(), name="drop-off"),
    path(
        f"{_DRIVER_BOOKING}messages/", driver.DriverMessagesView.as_view(), name="driver-messages"
    ),
    path(f"{_DRIVER_BOOKING}rating/", driver.DriverRateView.as_view(), name="driver-rate"),
    path(f"{_DRIVER_BOOKING}report/", driver.DriverReportView.as_view(), name="driver-report"),
    # Operations
    path(f"{_OPS}counts/", ops.OpsCountsView.as_view(), name="ops-counts"),
    path(f"{_OPS}rides/", ops.OpsRidesView.as_view(), name="ops-rides"),
    path(f"{_OPS}rides/<uuid:ride_id>/", ops.OpsRideView.as_view(), name="ops-ride"),
    path(f"{_OPS}rides/<uuid:ride_id>/cancel/", ops.OpsCancelRideView.as_view(), name="ops-cancel"),
    path(
        f"{_OPS}bookings/<uuid:booking_id>/unlock-pin/",
        ops.OpsUnlockPinView.as_view(),
        name="ops-unlock-pin",
    ),
    path(f"{_OPS}sos/", ops.OpsSharedSosView.as_view(), name="ops-sos"),
    path(
        f"{_OPS}sos/<uuid:sos_id>/resolve/", ops.OpsResolveSosView.as_view(), name="ops-sos-resolve"
    ),
    path(f"{_OPS}disputes/", ops.OpsDisputesView.as_view(), name="ops-disputes"),
    path(f"{_OPS}disputes/<uuid:dispute_id>/", ops.OpsDisputeView.as_view(), name="ops-dispute"),
    path(
        f"{_OPS}disputes/<uuid:dispute_id>/decide/",
        ops.OpsDecideDisputeView.as_view(),
        name="ops-dispute-decide",
    ),
    path(f"{_OPS}no-shows/", ops.OpsNoShowsView.as_view(), name="ops-no-shows"),
    path(f"{_OPS}refunds/", ops.OpsRefundsView.as_view(), name="ops-refunds"),
    path(
        f"{_OPS}refunds/<uuid:refund_id>/retry/",
        ops.OpsRetryRefundView.as_view(),
        name="ops-refund-retry",
    ),
    path(f"{_OPS}reports/", ops.OpsReportsView.as_view(), name="ops-reports"),
    path(f"{_OPS}reports/<uuid:report_id>/", ops.OpsReportView.as_view(), name="ops-report"),
    path(
        f"{_OPS}reports/<uuid:report_id>/decide/",
        ops.OpsDecideReportView.as_view(),
        name="ops-report-decide",
    ),
    path(
        f"{_OPS}reports/<uuid:report_id>/block/",
        ops.OpsBlockView.as_view(),
        name="ops-report-block",
    ),
    path(f"{_OPS}blocked/", ops.OpsBlockedView.as_view(), name="ops-blocked"),
    path(
        f"{_OPS}blocked/<uuid:suspension_id>/lift/",
        ops.OpsUnblockView.as_view(),
        name="ops-unblock",
    ),
    path(f"{_OPS}rules/", ops.OpsRulesView.as_view(), name="ops-rules"),
    path(f"{_OPS}rules/save/", ops.OpsSaveRulesView.as_view(), name="ops-rules-save"),
    path(f"{_OPS}routes/", ops.OpsRoutesView.as_view(), name="ops-routes"),
    path(f"{_OPS}routes/<uuid:route_id>/", ops.OpsRouteView.as_view(), name="ops-route"),
    path(
        f"{_OPS}car-owners/<uuid:partner_id>/", ops.OpsCarOwnerView.as_view(), name="ops-car-owner"
    ),
    path(
        f"{_OPS}car-owners/<uuid:partner_id>/woman-check/",
        ops.OpsWomanCheckView.as_view(),
        name="ops-woman-check",
    ),
]

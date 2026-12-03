from django.urls import path

from apps.mobile.views import (
    AppConfigView,
    MobileOtpVerifyView,
    PartnerJobAlertReceiptsView,
    PartnerJobAlertSetupView,
    PartnerJobAlertsView,
    PartnerJobAlertTestView,
    PushDeviceRegisterView,
    PushDeviceUnregisterView,
)

app_name = "mobile"

urlpatterns = [
    path("auth/mobile/otp/verify/", MobileOtpVerifyView.as_view(), name="mobile-otp-verify"),
    path("mobile/devices/", PushDeviceRegisterView.as_view(), name="mobile-device-register"),
    path(
        "mobile/devices/unregister/",
        PushDeviceUnregisterView.as_view(),
        name="mobile-device-unregister",
    ),
    path("mobile/app-config/", AppConfigView.as_view(), name="mobile-app-config"),
    path(
        "mobile/partner/job-alerts/",
        PartnerJobAlertsView.as_view(),
        name="mobile-partner-job-alerts",
    ),
    path(
        "mobile/partner/job-alerts/setup/",
        PartnerJobAlertSetupView.as_view(),
        name="mobile-partner-job-alerts-setup",
    ),
    path(
        "mobile/partner/job-alerts/test/",
        PartnerJobAlertTestView.as_view(),
        name="mobile-partner-job-alerts-test",
    ),
    path(
        "mobile/partner/job-alerts/receipts/",
        PartnerJobAlertReceiptsView.as_view(),
        name="mobile-partner-job-alerts-receipts",
    ),
]

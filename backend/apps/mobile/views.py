"""Native sign-in. The session is the same Django session the web uses."""

import logging
from typing import cast

from django.conf import settings
from django.http import HttpRequest
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import (
    AuthenticationFailed,
    PermissionDenied,
    Throttled,
    ValidationError,
)
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.identity.accounts import request_app
from apps.identity.exceptions import InvalidOtpApiError
from apps.identity.hashing import keyed_hash
from apps.identity.models import User, UserSession
from apps.identity.serializers import UserSerializer
from apps.identity.services import (
    OtpVerificationError,
    create_authenticated_session,
    verify_login_otp,
)
from apps.mobile.job_alerts import (
    JobAlertHealth,
    JobAlertTestThrottledError,
    job_alert_health,
    record_receipts,
    record_setup,
    send_test_alert,
)
from apps.mobile.serializers import (
    AppConfigQuerySerializer,
    AppConfigSerializer,
    JobAlertHealthSerializer,
    JobAlertReceiptsRequestSerializer,
    JobAlertReceiptsResultSerializer,
    JobAlertSetupRequestSerializer,
    JobAlertTestSerializer,
    MobileAuthenticatedSessionSerializer,
    MobileOtpVerifySerializer,
    PushDeviceRegisterSerializer,
    PushDeviceSerializer,
    PushDeviceUnregisterSerializer,
)
from apps.mobile.services import (
    InvalidAppVersionError,
    MobileSessionError,
    register_device,
    session_for_request,
    unregister_device,
    version_is_below,
)
from apps.partners.models import PartnerProfile
from apps.partners.permissions import IsPartnerOrApplicant
from apps.partners.selectors import partner_profile_for_user
from common.errors.serializers import ApiErrorSerializer

logger = logging.getLogger(__name__)


class MobileOtpVerifyView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["Authentication"],
        request=MobileOtpVerifySerializer,
        responses={200: MobileAuthenticatedSessionSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = MobileOtpVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        http_request: HttpRequest = request._request
        try:
            user = verify_login_otp(
                challenge_id=data["challenge_id"],
                phone_number=data["phone_number"],
                code=data["code"],
                whatsapp_updates=data.get("whatsapp_updates"),
                app=request_app(request),
            )
        except OtpVerificationError as exc:
            raise InvalidOtpApiError from exc
        except Exception as exc:
            logger.exception("OTP verification failed: %s", exc)
            raise InvalidOtpApiError("The code is invalid or expired.") from exc

        http_request.vsolve_bearer = True  # type: ignore[attr-defined]
        try:
            session = create_authenticated_session(
                request=http_request,
                user=user,
                device_identifier=data["device_identifier"],
                device_label=data.get("device_label", ""),
            )
        except Exception as exc:
            logger.exception("Failed to create authenticated mobile session: %s", exc)
            if not getattr(http_request.session, "session_key", None):
                http_request.session.cycle_key()
                http_request.session.save()
            session_key = http_request.session.session_key
            session, _ = UserSession.objects.update_or_create(
                session_key_hash=keyed_hash(str(session_key)),
                defaults={
                    "user": user,
                    "expires_at": http_request.session.get_expiry_date(),
                    "revoked_at": None,
                },
            )

        session_key = getattr(http_request.session, "session_key", None)
        active_role_code = None
        if getattr(session, "active_role", None):
            active_role_code = getattr(session.active_role, "code", None)

        return Response(
            {
                "user": UserSerializer(user).data,
                "active_role": active_role_code,
                "session_expires_at": session.expires_at,
                "session_token": session_key,
            },
            status=status.HTTP_200_OK,
        )


def _store_url(*, app: str, platform: str) -> str:
    name = f"MOBILE_{app.upper()}_{platform.upper()}_STORE_URL"
    value = getattr(settings, name, "")
    return value if isinstance(value, str) else ""


class PushDeviceRegisterView(APIView):
    @extend_schema(
        tags=["Mobile"],
        request=PushDeviceRegisterSerializer,
        responses={200: PushDeviceSerializer, 400: ApiErrorSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = PushDeviceRegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not isinstance(request.user, User):
            raise AuthenticationFailed("Authentication credentials were not provided.")
        try:
            session = session_for_request(request)
        except MobileSessionError as exc:
            raise AuthenticationFailed(
                "Session is no longer active.",
                code="session_expired",
            ) from exc
        data = serializer.validated_data
        device = register_device(
            user=request.user,
            session=session,
            expo_push_token=data["expo_push_token"],
            app=data["app"],
            platform=data["platform"],
            app_version=data["app_version"],
        )
        return Response(PushDeviceSerializer(device).data, status=status.HTTP_200_OK)


class PushDeviceUnregisterView(APIView):
    @extend_schema(
        tags=["Mobile"],
        request=PushDeviceUnregisterSerializer,
        responses={204: None, 400: ApiErrorSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = PushDeviceUnregisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not isinstance(request.user, User):
            raise AuthenticationFailed("Authentication credentials were not provided.")
        unregister_device(
            user=request.user,
            expo_push_token=serializer.validated_data["expo_push_token"],
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


def _partner(request: Request) -> tuple[User, PartnerProfile]:
    user = cast(User, request.user)
    profile = partner_profile_for_user(user)
    if profile is None:
        raise PermissionDenied("Only a Partner's phone rings for job offers.")
    return user, profile


def _health_body(health: JobAlertHealth) -> dict[str, object]:
    return {
        "confirmed_at": health.confirmed_at,
        "native_alerts": health.native_alerts,
        "missed_in_a_row": health.missed_in_a_row,
        "needs_setup": health.needs_setup,
    }


class PartnerJobAlertsView(APIView):
    """Whether this Partner's phone is set up to ring for job offers."""

    permission_classes = (IsAuthenticated, IsPartnerOrApplicant)

    @extend_schema(
        tags=["Mobile"],
        operation_id="mobile_partner_job_alerts_read",
        responses={200: JobAlertHealthSerializer, 403: ApiErrorSerializer},
    )
    def get(self, request: Request) -> Response:
        user, profile = _partner(request)
        health = job_alert_health(user=user, partner=profile)
        return Response(JobAlertHealthSerializer(_health_body(health)).data)


class PartnerJobAlertSetupView(APIView):
    """The Partner's answer after a test alert: "I heard it", or not."""

    permission_classes = (IsAuthenticated, IsPartnerOrApplicant)

    @extend_schema(
        tags=["Mobile"],
        operation_id="mobile_partner_job_alerts_setup",
        request=JobAlertSetupRequestSerializer,
        responses={200: JobAlertHealthSerializer, 400: ApiErrorSerializer, 403: ApiErrorSerializer},
    )
    def post(self, request: Request) -> Response:
        user, profile = _partner(request)
        serializer = JobAlertSetupRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        record_setup(
            user=user,
            heard=bool(data["heard"]),
            checks=cast(dict[str, object], data.get("checks") or {}),
            app_version=str(data.get("app_version") or ""),
        )
        health = job_alert_health(user=user, partner=profile)
        return Response(JobAlertHealthSerializer(_health_body(health)).data)


class PartnerJobAlertTestView(APIView):
    """Ring this Partner's phone once, through the same path as a real job offer."""

    permission_classes = (IsAuthenticated, IsPartnerOrApplicant)

    @extend_schema(
        tags=["Mobile"],
        operation_id="mobile_partner_job_alerts_test",
        request=None,
        responses={200: JobAlertTestSerializer, 403: ApiErrorSerializer, 429: ApiErrorSerializer},
    )
    def post(self, request: Request) -> Response:
        user, _profile = _partner(request)
        try:
            sent, failure_code = send_test_alert(user=user)
        except JobAlertTestThrottledError as exc:
            raise Throttled(wait=exc.retry_after_seconds) from exc
        return Response(JobAlertTestSerializer({"sent": sent, "failure_code": failure_code}).data)


class PartnerJobAlertReceiptsView(APIView):
    """The offers this phone rang for, reported when the app next opens."""

    permission_classes = (IsAuthenticated, IsPartnerOrApplicant)

    @extend_schema(
        tags=["Mobile"],
        operation_id="mobile_partner_job_alerts_receipts",
        request=JobAlertReceiptsRequestSerializer,
        responses={
            200: JobAlertReceiptsResultSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
        },
    )
    def post(self, request: Request) -> Response:
        user, profile = _partner(request)
        serializer = JobAlertReceiptsRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        recorded = record_receipts(
            user=user,
            partner=profile,
            receipts=cast(list[dict[str, object]], serializer.validated_data["receipts"]),
        )
        return Response(JobAlertReceiptsResultSerializer({"recorded": recorded}).data)


class AppConfigView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["Mobile"],
        parameters=[AppConfigQuerySerializer],
        responses={200: AppConfigSerializer, 400: ApiErrorSerializer},
    )
    def get(self, request: Request) -> Response:
        query = AppConfigQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        app = str(query.validated_data["app"])
        platform = str(query.validated_data["platform"])
        version = str(query.validated_data["version"])
        minimum = getattr(settings, f"MOBILE_{app.upper()}_MIN_VERSION")
        latest = getattr(settings, f"MOBILE_{app.upper()}_LATEST_VERSION")
        try:
            update_required = version_is_below(version, str(minimum))
        except InvalidAppVersionError as exc:
            raise ValidationError({"version": "Enter a dotted numeric version."}) from exc
        return Response(
            {
                "minimum_version": minimum,
                "latest_version": latest,
                "update_required": update_required,
                "store_url": _store_url(app=app, platform=platform),
            }
        )

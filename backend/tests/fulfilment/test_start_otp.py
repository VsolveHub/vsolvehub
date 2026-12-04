"""Start OTP: single-use, rate-limited, hashed challenge; Operations-assisted outage fallback."""

from http import HTTPStatus

import pytest
from django.core.cache import cache
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.commerce.models import Booking
from apps.fulfilment.exceptions import BookingCommandInvalidApiError, OtpInvalidApiError
from apps.fulfilment.models import BookingOtp, WorkSession, WorkTask
from apps.fulfilment.otp import (
    OtpRateLimitError,
    operations_assisted_start,
    request_start_otp,
    verify_start_otp,
)
from apps.fulfilment.services import mark_arrived, mark_en_route
from apps.identity.models import Role, User, UserRole
from tests.fulfilment.conftest import BookedGroup, create_booked_group
from tests.helpers import force_role_client

pytestmark = [
    pytest.mark.django_db(transaction=True),
    # Walks visits booked for tomorrow through en route and arrival; the clock gates on those
    # steps are tested in tests/fulfilment/test_partner_time_gates.py.
    pytest.mark.usefixtures("partner_gates_open"),
]


def _partner_client(booked: BookedGroup) -> APIClient:
    role, _created = Role.objects.get_or_create(code="partner", defaults={"name": "Partner"})
    UserRole.objects.get_or_create(user=booked.partner.user, role=role, revoked_at=None)
    return force_role_client(user=booked.partner.user, role_code="partner")


def _arrived(key_prefix: str) -> object:
    booked = create_booked_group(key_prefix=key_prefix)
    booking = mark_en_route(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        expected_version=booked.booking.version,
    )
    booking = mark_arrived(
        booking_id=booking.id, partner_id=booked.partner.id, expected_version=booking.version
    )
    booked.booking.refresh_from_db()
    return booked


def test_request_start_otp_requires_arrival_first() -> None:
    booked = create_booked_group(key_prefix="otp-not-arrived")
    with pytest.raises(BookingCommandInvalidApiError):
        request_start_otp(booking_id=booked.booking.id, customer_id=booked.customer.id)


def test_request_then_verify_start_otp_starts_work_and_materializes_tasks() -> None:
    booked = _arrived("otp-happy")
    booking = booked.booking

    issued = request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)
    assert issued.development_code is not None
    # Four digits (`JOB_CODE_LENGTH`): read out at the door, unlike the six-digit sign-in code.
    assert len(issued.development_code) == 4

    started = verify_start_otp(
        booking_id=booking.id,
        partner_id=booked.partner.id,
        expected_version=booking.version,
        code=issued.development_code,
    )
    assert started.status == Booking.Status.IN_PROGRESS
    session = WorkSession.objects.get(booking=started)
    assert session.started_via == WorkSession.StartedVia.CUSTOMER_OTP
    assert session.started_at is not None

    tasks = list(WorkTask.objects.filter(booking=started, kind=WorkTask.Kind.ORIGINAL))
    assert len(tasks) == booked.unit.lines.count()
    assert all(task.amount_paise >= 0 for task in tasks)

    otp = BookingOtp.objects.get(booking=started)
    assert otp.is_consumed


def test_verify_start_otp_with_wrong_code_is_refused_and_counts_the_attempt() -> None:
    booked = _arrived("otp-wrong-code")
    booking = booked.booking
    request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)

    with pytest.raises(OtpInvalidApiError):
        verify_start_otp(
            booking_id=booking.id,
            partner_id=booked.partner.id,
            expected_version=booking.version,
            code="000000",
        )
    otp = BookingOtp.objects.get(booking=booking)
    assert otp.failed_attempts == 1
    booking.refresh_from_db()
    assert booking.status == Booking.Status.ARRIVED


def test_a_wrong_start_code_says_how_many_tries_are_left() -> None:
    booked = _arrived("otp-tries-left")
    booking = booked.booking
    request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)
    otp = BookingOtp.objects.get(booking=booking)

    with pytest.raises(OtpInvalidApiError) as first:
        verify_start_otp(
            booking_id=booking.id,
            partner_id=booked.partner.id,
            expected_version=booking.version,
            code="99999",
        )
    assert first.value.api_details == {"attempts_remaining": otp.max_attempts - 1}

    for _ in range(otp.max_attempts - 1):
        with pytest.raises(OtpInvalidApiError):
            verify_start_otp(
                booking_id=booking.id,
                partner_id=booked.partner.id,
                expected_version=booking.version,
                code="99999",
            )
    # Locked: no tries left, so the Partner's screen asks for a new code instead of a retype.
    with pytest.raises(OtpInvalidApiError) as locked:
        verify_start_otp(
            booking_id=booking.id,
            partner_id=booked.partner.id,
            expected_version=booking.version,
            code="99999",
        )
    assert locked.value.api_details == {"attempts_remaining": 0}


def test_the_partner_verify_endpoint_publishes_tries_left_in_the_error_details() -> None:
    booked = _arrived("otp-tries-left-api")
    booking = booked.booking
    request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)
    partner = _partner_client(booked)

    response = partner.post(
        f"/api/v1/partner/bookings/{booking.id}/start-otp/verify/",
        {"expected_version": booking.version, "code": "99999"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="otp-tries-left-api-1",
    )

    assert response.status_code == HTTPStatus.BAD_REQUEST
    error = response.json()["error"]
    assert error["code"] == "otp_invalid"
    otp = BookingOtp.objects.get(booking=booking)
    assert error["details"]["attempts_remaining"] == otp.max_attempts - 1
    # The regression: the spent guess used to roll back with the refusal inside the idempotent
    # command's transaction, so over HTTP the five-try limit never applied.
    assert otp.failed_attempts == 1


def test_job_codes_are_four_digits_and_sign_in_codes_stay_six(settings: SettingsWrapper) -> None:
    """The split is the decision: a sign-in code is guessable from anywhere, a job code is not."""

    assert settings.JOB_CODE_LENGTH == 4
    assert settings.OTP_CODE_LENGTH == 6


def test_the_partner_job_read_publishes_the_start_code_length() -> None:
    booked = _arrived("otp-length-read")
    partner = _partner_client(booked)

    response = partner.get(f"/api/v1/partner/bookings/{booked.booking.id}/")

    assert response.status_code == HTTPStatus.OK
    assert response.json()["start_code_length"] == 4


def test_verify_start_otp_locks_out_after_max_attempts() -> None:
    booked = _arrived("otp-lockout")
    booking = booked.booking
    request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)
    otp = BookingOtp.objects.get(booking=booking)

    for _ in range(otp.max_attempts):
        with pytest.raises(OtpInvalidApiError):
            verify_start_otp(
                booking_id=booking.id,
                partner_id=booked.partner.id,
                expected_version=booking.version,
                code="000000",
            )

    otp.refresh_from_db()
    assert otp.is_locked
    with pytest.raises(OtpInvalidApiError):
        verify_start_otp(
            booking_id=booking.id,
            partner_id=booked.partner.id,
            expected_version=booking.version,
            code="000000",
        )


def test_a_fresh_request_retires_the_previous_active_challenge() -> None:
    booked = _arrived("otp-superseded")
    booking = booked.booking
    first = request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)

    with pytest.raises(OtpInvalidApiError):
        verify_start_otp(
            booking_id=booking.id,
            partner_id=booked.partner.id,
            expected_version=booking.version,
            code="999999",
        )
    first_otp = BookingOtp.objects.get(id=first.otp.id)
    assert not first_otp.is_expired  # first attempt above used a wrong code, not expiry

    cache.delete(f"booking-otp:cooldown:{booking.id}")
    request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)
    first_otp.refresh_from_db()
    assert first_otp.is_expired


def test_request_start_otp_is_rate_limited_against_resend_spam() -> None:
    booked = _arrived("otp-rate-limit")
    booking = booked.booking
    request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)
    with pytest.raises(OtpRateLimitError):
        request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)


def test_operations_assisted_start_requires_a_reason() -> None:
    booked = _arrived("otp-assisted-blank")
    operator = User.objects.create_user(phone_number="+919821000001")
    with pytest.raises(BookingCommandInvalidApiError):
        operations_assisted_start(
            booking_id=booked.booking.id,
            operator=operator,
            outage_reason="  ",
            expected_version=booked.booking.version,
        )


def test_operations_assisted_start_moves_to_in_progress_and_audits_the_outage() -> None:
    booked = _arrived("otp-assisted-ok")
    operator = User.objects.create_user(phone_number="+919821000002")

    started = operations_assisted_start(
        booking_id=booked.booking.id,
        operator=operator,
        outage_reason="SMS provider outage confirmed with Partner by phone.",
        expected_version=booked.booking.version,
    )
    assert started.status == Booking.Status.IN_PROGRESS
    session = WorkSession.objects.get(booking=started)
    assert session.started_via == WorkSession.StartedVia.OPERATIONS_ASSISTED
    assert session.assisted_by_id == operator.id
    assert "outage" in session.assisted_reason

    tasks = WorkTask.objects.filter(booking=started, kind=WorkTask.Kind.ORIGINAL).count()
    assert tasks == booked.unit.lines.count()


def test_verify_start_otp_after_work_already_started_is_refused() -> None:
    booked = _arrived("otp-already-started")
    booking = booked.booking
    issued = request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)
    started = verify_start_otp(
        booking_id=booking.id,
        partner_id=booked.partner.id,
        expected_version=booking.version,
        code=issued.development_code,
    )

    with pytest.raises(BookingCommandInvalidApiError):
        request_start_otp(booking_id=started.id, customer_id=booked.customer.id)


def test_start_code_is_returned_to_the_customer_when_development_codes_are_off(
    settings: SettingsWrapper,
) -> None:
    """P0-6: production shows the code on the Customer's screen; the legacy field stays empty."""

    settings.OTP_DEVELOPMENT_CODE_ENABLED = False
    booked = _arrived("otp-prod-display")
    booking = booked.booking

    response = booked.client.post(
        f"/api/v1/bookings/{booking.id}/start-otp/",
        {"expected_version": booking.version},
        format="json",
    )

    assert response.status_code == HTTPStatus.OK
    body = response.json()
    assert len(body["code"]) == settings.JOB_CODE_LENGTH
    assert body["development_code"] is None
    started = verify_start_otp(
        booking_id=booking.id,
        partner_id=booked.partner.id,
        expected_version=booking.version,
        code=body["code"],
    )
    assert started.status == Booking.Status.IN_PROGRESS


def test_job_start_does_not_depend_on_the_sms_provider(settings: SettingsWrapper) -> None:
    settings.OTP_PROVIDER = "unconfigured"
    booked = _arrived("otp-sms-outage")
    booking = booked.booking

    issued = request_start_otp(booking_id=booking.id, customer_id=booked.customer.id)

    assert len(issued.code) == settings.JOB_CODE_LENGTH
    started = verify_start_otp(
        booking_id=booking.id,
        partner_id=booked.partner.id,
        expected_version=booking.version,
        code=issued.code,
    )
    assert started.status == Booking.Status.IN_PROGRESS


def test_customer_start_otp_view_replays_active_code_during_cooldown() -> None:
    booked = _arrived("otp-view-cooldown")
    booking = booked.booking

    response1 = booked.client.post(
        f"/api/v1/bookings/{booking.id}/start-otp/",
        {"expected_version": booking.version},
        format="json",
    )
    assert response1.status_code == HTTPStatus.OK
    code1 = response1.json()["code"]

    response2 = booked.client.post(
        f"/api/v1/bookings/{booking.id}/start-otp/",
        {"expected_version": booking.version},
        format="json",
    )
    assert response2.status_code == HTTPStatus.OK
    assert response2.json()["code"] == code1
    assert BookingOtp.objects.filter(booking=booking).count() == 1


def test_the_start_code_is_issued_to_a_customer_whose_screen_is_a_read_behind() -> None:
    """Regression, 2026-12-04: the app learned "Arrived" from the bookings read while its visit
    read still held the en-route version, and the request sent that version. The guard refused it
    as "This Booking changed since it was read", so the customer got Try again, not the code."""

    booked = create_booked_group(key_prefix="otp-stale-read")
    en_route = mark_en_route(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        expected_version=booked.booking.version,
    )
    stale_version = en_route.version
    arrived = mark_arrived(
        booking_id=en_route.id, partner_id=booked.partner.id, expected_version=stale_version
    )
    assert arrived.version != stale_version

    response = booked.client.post(
        f"/api/v1/bookings/{arrived.id}/start-otp/",
        {"expected_version": stale_version},
        format="json",
    )

    assert response.status_code == HTTPStatus.OK
    code = response.json()["code"]
    assert len(code) == 4
    # The code issued against the stale read is the live one: the Partner can start with it.
    started = verify_start_otp(
        booking_id=arrived.id,
        partner_id=booked.partner.id,
        expected_version=arrived.version,
        code=code,
    )
    assert started.status == Booking.Status.IN_PROGRESS


def test_start_code_is_visible_only_to_the_bookings_own_customer() -> None:
    booked = _arrived("otp-only-customer")
    booking = booked.booking
    url = f"/api/v1/bookings/{booking.id}/start-otp/"
    stranger = APIClient()
    stranger.force_authenticate(User.objects.create_user(phone_number="+919876555771"))
    partner = APIClient()
    partner.force_authenticate(booked.partner.user)

    for client in (stranger, partner):
        response = client.post(url, {"expected_version": booking.version}, format="json")
        assert response.status_code == HTTPStatus.FORBIDDEN
        assert not BookingOtp.objects.filter(booking=booking).exists()
    with pytest.raises(PermissionError):
        request_start_otp(booking_id=booking.id, customer_id=booked.partner.user.id)

"""Account deletion: closing, the grace period, holds, erasure and the Operations queue."""

import uuid
from datetime import date, timedelta
from decimal import Decimal
from http import HTTPStatus
from typing import Any

import pytest
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone
from rest_framework.test import APIClient

from apps.identity import account_deletion
from apps.identity.account_deletion import (
    AccountDeletionHeldError,
    AccountDeletionRefusedError,
    DeletionHold,
    hold_deletion,
    process_due_account_deletions,
    release_deletion,
    request_account_deletion,
)
from apps.identity.models import AccountScope, PrivacyRequest, Role, User, UserRole, UserSession
from apps.locations.models import Address
from apps.notifications.models import NotificationIntent
from apps.partners.capabilities import has_approved_application
from apps.partners.models import (
    EmployerProfile,
    PartnerApplication,
    PartnerBusinessProfile,
    PartnerDocument,
    PartnerProfile,
)
from apps.payouts.models import PartnerPayoutAccount
from apps.rides.models import CaptainDailyFee, CaptainDutySession, CaptainVehicle, Ride, RideState
from apps.rides.serializers import RideSerializer
from apps.rides.services import complete_fee_payment, pay_fees
from tests.fulfilment.conftest import create_booked_group
from tests.helpers import force_role_client
from tests.rides.ride_world import make_area, quote_for

pytestmark = pytest.mark.django_db

PHONE = "9876543210"
CANONICAL = "+919876543210"


@pytest.fixture(autouse=True)
def clear_rate_limit_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    cache.clear()
    monkeypatch.setattr("apps.rides.location.forget", lambda _partner_id: None)


def _sign_in(phone: str = PHONE) -> APIClient:
    # A second code for the same number inside the resend cooldown is refused; the cooldown lives
    # in the cache, and these tests sign the same number in more than once on purpose.
    cache.clear()
    client = APIClient()
    issued = client.post("/api/v1/auth/otp/request/", {"phone_number": phone}, format="json").json()
    verified = client.post(
        "/api/v1/auth/otp/verify/",
        {
            "challenge_id": issued["challenge_id"],
            "phone_number": phone,
            "code": issued["development_code"],
        },
        format="json",
    )
    assert verified.status_code == HTTPStatus.OK, verified.json()
    return client


def _make_due(privacy_request: PrivacyRequest) -> None:
    PrivacyRequest.objects.filter(id=privacy_request.id).update(
        scheduled_for=timezone.now() - timedelta(minutes=1)
    )


def _operations_client(*, stepped_up: bool = False) -> APIClient:
    user = User.objects.create_user(
        phone_number=f"+919{uuid.uuid4().int % 10**9:09d}", full_name="Asha Ops"
    )
    role, _ = Role.objects.get_or_create(code="operations", defaults={"name": "Operations"})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    client = force_role_client(user=user, role_code="operations")
    if stepped_up:
        UserSession.objects.filter(user=user, active_role=role).update(stepped_up_at=timezone.now())
    return client


def _address(user: User) -> Address:
    return Address.objects.create(
        customer=user,
        label="Home",
        line1="Flat 402, Lake View Apartments",
        line2="Road 12",
        landmark="Opposite the park",
        locality="Banjara Hills",
        city="Hyderabad",
        state="Telangana",
        postal_code="500034",
        latitude=Decimal("17.412345"),
        longitude=Decimal("78.443210"),
        confirmed_at=timezone.now(),
        is_default=True,
    )


class _FakeStorage:
    def __init__(self) -> None:
        self.deleted: list[str] = []

    def delete_object(self, *, object_key: str) -> None:
        self.deleted.append(object_key)


def test_erasure_request_closes_the_account_and_schedules_the_deletion() -> None:
    other_device = _sign_in()
    this_device = _sign_in()
    user = User.objects.get(phone_number=CANONICAL)

    response = this_device.post(
        "/api/v1/auth/privacy/requests/", {"kind": "ERASURE"}, format="json"
    )

    assert response.status_code == HTTPStatus.CREATED, response.json()
    body = response.json()
    assert body["status"] == "RECEIVED"
    privacy_request = PrivacyRequest.objects.get(id=body["id"])
    assert privacy_request.scheduled_for is not None
    expected = privacy_request.requested_at + timedelta(days=30)
    assert abs((privacy_request.scheduled_for - expected).total_seconds()) < 1
    # Signed out everywhere else at once; this device only for a few minutes.
    assert other_device.get("/api/v1/auth/session/").status_code in {
        HTTPStatus.UNAUTHORIZED,
        HTTPStatus.FORBIDDEN,
    }
    live = UserSession.objects.filter(user=user, revoked_at__isnull=True)
    assert live.count() == 1
    remaining = live.get().expires_at - timezone.now()
    assert remaining <= account_deletion.CURRENT_SESSION_GRACE


def test_repeating_the_request_returns_the_open_one() -> None:
    user = User.objects.create_user(phone_number=CANONICAL)

    first = request_account_deletion(user=user, current_session_key=None)
    second = request_account_deletion(user=user, current_session_key=None)

    assert first.id == second.id
    assert PrivacyRequest.objects.filter(user=user, kind="ERASURE").count() == 1


# The booking factory pays through on-commit hooks, so it needs real transactions.
@pytest.mark.django_db(transaction=True)
def test_open_bookings_refuse_the_request() -> None:
    booked = create_booked_group(key_prefix="deletion-open-work")

    with pytest.raises(AccountDeletionRefusedError) as refused:
        request_account_deletion(user=booked.customer, current_session_key=None)

    assert refused.value.code == "account_deletion_open_work"
    assert not PrivacyRequest.objects.filter(user=booked.customer, kind="ERASURE").exists()


def test_signing_in_again_cancels_the_deletion_and_says_so(
    django_capture_on_commit_callbacks: Any,
) -> None:
    _sign_in()
    user = User.objects.get(phone_number=CANONICAL)
    privacy_request = request_account_deletion(user=user, current_session_key=None)

    # The notice is sent once the cancellation commits.
    with django_capture_on_commit_callbacks(execute=True):
        _sign_in()

    privacy_request.refresh_from_db()
    assert privacy_request.status == PrivacyRequest.Status.CANCELLED
    assert privacy_request.cancelled_at is not None
    assert NotificationIntent.objects.filter(
        recipient=user, template_code="account_deletion_cancelled"
    ).exists()


def test_a_due_deletion_erases_the_identity_and_scrubs_addresses() -> None:
    _sign_in()
    user = User.objects.get(phone_number=CANONICAL)
    User.objects.filter(pk=user.pk).update(full_name="Ravi Kumar", email="ravi@example.com")
    address = _address(user)
    privacy_request = request_account_deletion(user=user, current_session_key=None)
    _make_due(privacy_request)

    result = process_due_account_deletions()

    assert result == {"erased": 1, "held": 0, "failed": 0}
    privacy_request.refresh_from_db()
    assert privacy_request.status == PrivacyRequest.Status.COMPLETED
    user.refresh_from_db()
    assert user.phone_number.startswith("erased-")
    assert user.full_name == ""
    assert user.email == ""
    assert user.is_active is False
    assert not user.has_usable_password()
    address.refresh_from_db()
    assert address.line1 == ""
    assert address.landmark == ""
    assert address.archived_at is not None
    assert address.latitude == Decimal("17.41")
    assert not UserSession.objects.filter(user=user, revoked_at__isnull=True).exists()
    # The same number can sign up again as a new, empty account.
    _sign_in()
    assert User.objects.filter(phone_number=CANONICAL).exclude(pk=user.pk).exists()


def test_partner_erasure_deletes_files_offboards_and_retires_the_payout_account(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeStorage()
    monkeypatch.setattr("apps.partners.storage.get_document_storage", lambda: storage)
    user = User.objects.create_user(phone_number=CANONICAL, full_name="Ravi Kumar")
    partner = PartnerProfile.objects.create(
        user=user,
        display_name="Ravi Electricals",
        photo_object_key="partners/photos/ravi.jpg",
        photo_status=PartnerProfile.PhotoStatus.PENDING,
    )
    application = PartnerApplication.objects.create(
        partner=partner, status=PartnerApplication.Status.APPROVED
    )
    PartnerDocument.objects.create(
        application=application,
        kind=PartnerDocument.Kind.GOVERNMENT_ID,
        version=1,
        object_key="partners/documents/ravi-aadhaar.pdf",
        content_type="application/pdf",
        size_bytes=1024,
        sha256="a" * 64,
    )
    PartnerPayoutAccount.objects.create(
        partner=partner,
        status=PartnerPayoutAccount.Status.VERIFIED,
        account_last4="4321",
        ifsc="HDFC0001234",
        holder_name="Ravi Kumar",
        effective_from=timezone.now(),
    )
    privacy_request = request_account_deletion(user=user, current_session_key=None)
    _make_due(privacy_request)

    assert process_due_account_deletions()["erased"] == 1

    assert sorted(storage.deleted) == [
        "partners/documents/ravi-aadhaar.pdf",
        "partners/photos/ravi.jpg",
    ]
    partner.refresh_from_db()
    assert partner.display_name == account_deletion.ERASED_PARTNER_NAME
    assert partner.photo_object_key == ""
    assert partner.photo_status == PartnerProfile.PhotoStatus.NONE
    application.refresh_from_db()
    assert application.status == PartnerApplication.Status.OFFBOARDED
    assert not PartnerDocument.objects.filter(application=application).exclude(object_key="")
    account = PartnerPayoutAccount.objects.get(partner=partner)
    assert account.status == PartnerPayoutAccount.Status.REPLACED
    assert account.account_last4 == "4321"
    assert account.holder_name == ""
    assert account.name_at_bank == ""


def test_employer_erasure_blanks_personal_and_business_details_and_the_logo(
    monkeypatch: pytest.MonkeyPatch,
    django_capture_on_commit_callbacks: Any,
) -> None:
    monkeypatch.setattr("apps.partners.storage.get_document_storage", _FakeStorage)
    user = User.objects.create_user(phone_number=CANONICAL, full_name="Priya Sharma")
    partner = PartnerProfile.objects.create(user=user, display_name="Priya Sharma")
    PartnerApplication.objects.create(
        partner=partner,
        track=PartnerApplication.Track.EMPLOYER,
        status=PartnerApplication.Status.APPROVED,
    )
    EmployerProfile.objects.create(
        partner=partner,
        hiring_as=EmployerProfile.HiringAs.BUSINESS,
        poster_role=EmployerProfile.PosterRole.OWNER,
        email="priya@example.com",
    )
    logo_name = default_storage.save(
        "images/employer-logos/erasure-test/logo.png", ContentFile(b"x")
    )
    PartnerBusinessProfile.objects.create(
        partner=partner,
        business_type=PartnerBusinessProfile.BusinessType.EMPLOYER,
        legal_name="Sri Sai Mobiles",
        trade_name="Sai Mobiles",
        address="12 Main Road",
        area="Kondapur",
        city="Hyderabad",
        pin_code="500084",
        latitude=Decimal("17.469000"),
        longitude=Decimal("78.358000"),
        website_url="https://saimobiles.example",
        gst_registered=True,
        gstin="27AAPFU0939F1ZV",
        business_proof_type="GST_CERTIFICATE",
        logo=logo_name,
    )
    privacy_request = request_account_deletion(user=user, current_session_key=None)
    _make_due(privacy_request)

    with django_capture_on_commit_callbacks(execute=True):
        assert process_due_account_deletions()["erased"] == 1

    employer = EmployerProfile.objects.get(partner=partner)
    assert (employer.email, employer.area, employer.city, employer.pin_code) == ("", "", "", "")
    business = PartnerBusinessProfile.objects.get(partner=partner)
    assert business.legal_name == ""
    assert (business.trade_name, business.address, business.area, business.pin_code) == (
        "",
        "",
        "",
        "",
    )
    assert business.website_url == ""
    assert business.latitude is None
    assert business.longitude is None
    assert business.gstin == ""
    assert business.gst_registered is False
    assert business.business_proof_type == ""
    assert not business.logo
    assert not default_storage.exists(logo_name)


def test_unpaid_daily_fees_hold_a_partner_deletion() -> None:
    user = User.objects.create_user(phone_number=CANONICAL)
    partner = PartnerProfile.objects.create(user=user, display_name="Ravi")
    CaptainDailyFee.objects.create(
        partner=partner,
        day=date(2026, 11, 9),
        vehicle_type="BIKE",
        earned_paise=8000,
        fee_paise=900,
    )

    (hold,) = account_deletion.deletion_holds(user, AccountScope.PARTNER)
    assert hold.kind == account_deletion.HOLD_MONEY_OWED
    assert "₹9" in hold.detail

    payment = pay_fees(partner=partner, idempotency_key="k-1")
    complete_fee_payment(payment_attempt_id=payment.id)
    assert account_deletion.deletion_holds(user, AccountScope.PARTNER) == []


def test_a_hold_moves_the_request_to_review_and_is_rechecked_every_run(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user = User.objects.create_user(phone_number=CANONICAL)
    privacy_request = request_account_deletion(user=user, current_session_key=None)
    _make_due(privacy_request)
    owed = DeletionHold(kind=account_deletion.HOLD_MONEY_OWED, detail="₹120.00 still to pay.")
    monkeypatch.setattr(account_deletion, "deletion_holds", lambda _user, _scope: [owed])

    assert process_due_account_deletions() == {"erased": 0, "held": 1, "failed": 0}
    privacy_request.refresh_from_db()
    assert privacy_request.status == PrivacyRequest.Status.IN_REVIEW
    assert privacy_request.handled_by is None
    assert "₹120.00 still to pay." in privacy_request.notes

    monkeypatch.setattr(account_deletion, "deletion_holds", lambda _user, _scope: [])
    assert process_due_account_deletions()["erased"] == 1
    privacy_request.refresh_from_db()
    assert privacy_request.status == PrivacyRequest.Status.COMPLETED


def test_an_operator_hold_waits_for_a_release() -> None:
    operator = User.objects.create_user(phone_number="+919811112222")
    user = User.objects.create_user(phone_number=CANONICAL)
    privacy_request = request_account_deletion(user=user, current_session_key=None)
    _make_due(privacy_request)

    hold_deletion(
        privacy_request_id=privacy_request.id, actor=operator, reason="Open police request."
    )
    assert process_due_account_deletions()["erased"] == 0
    privacy_request.refresh_from_db()
    assert privacy_request.status == PrivacyRequest.Status.IN_REVIEW

    release_deletion(privacy_request_id=privacy_request.id, actor=operator)
    assert process_due_account_deletions()["erased"] == 1


def test_the_operations_queue_and_erase_now_need_the_right_access() -> None:
    customer = _sign_in()
    user = User.objects.get(phone_number=CANONICAL)
    privacy_request = request_account_deletion(user=user, current_session_key=None)

    assert customer.get("/api/v1/operations/privacy-requests/").status_code in {
        HTTPStatus.UNAUTHORIZED,
        HTTPStatus.FORBIDDEN,
    }

    operations = _operations_client()
    queue = operations.get("/api/v1/operations/privacy-requests/")
    assert queue.status_code == HTTPStatus.OK
    row = next(item for item in queue.json() if item["id"] == str(privacy_request.id))
    assert row["person"]["phone_number"] == CANONICAL
    assert row["holds"] == []

    erase_url = f"/api/v1/operations/privacy-requests/{privacy_request.id}/erase/"
    assert operations.post(erase_url).status_code == HTTPStatus.FORBIDDEN

    stepped_up = _operations_client(stepped_up=True)
    erased = stepped_up.post(erase_url)
    assert erased.status_code == HTTPStatus.OK, erased.json()
    assert erased.json()["status"] == "COMPLETED"


def test_operations_can_file_a_deletion_for_someone_who_called_support() -> None:
    user = User.objects.create_user(phone_number=CANONICAL)
    operations = _operations_client()

    response = operations.post(
        f"/api/v1/operations/users/{user.id}/deletion-request/",
        {"reason": "Called from the registered number; identity checked by OTP."},
        format="json",
    )

    assert response.status_code == HTTPStatus.CREATED, response.json()
    body: dict[str, Any] = response.json()
    assert body["status"] == "RECEIVED"
    assert body["notes"].startswith("Filed by Operations:")
    assert body["handled_by_name"] == "Asha Ops"


@pytest.mark.parametrize("as_captain", [False, True])
def test_open_ride_blocks_deletion_for_rider_and_captain(as_captain: bool) -> None:

    rider = User.objects.create_user(phone_number="+919811111111")
    driver = User.objects.create_user(phone_number="+919822222222")
    partner = PartnerProfile.objects.create(user=driver, display_name="Captain")
    area = make_area()
    quote = quote_for(rider, area)
    ride = Ride.objects.create(
        rider=rider,
        captain=partner,
        quote=quote,
        service_area=area,
        vehicle_type="BIKE",
        state=RideState.IN_TRIP,
        pickup_latitude=quote.pickup_latitude,
        pickup_longitude=quote.pickup_longitude,
        pickup_label=quote.pickup_label,
        drop_latitude=quote.drop_latitude,
        drop_longitude=quote.drop_longitude,
        drop_label=quote.drop_label,
        fare_paise=quote.fare_paise,
    )
    user = driver if as_captain else rider
    with pytest.raises(AccountDeletionRefusedError):
        request_account_deletion(user=user, current_session_key=None)
    assert not PrivacyRequest.objects.filter(user=user).exists()
    Ride.objects.filter(pk=ride.pk).update(
        state=RideState.COMPLETED, final_fare_paise=ride.fare_paise
    )
    assert account_deletion._open_booking_count(user) == 0


def test_deletion_ends_captain_duty() -> None:

    user = User.objects.create_user(phone_number="+919833333333")
    partner = PartnerProfile.objects.create(user=user, display_name="Captain")
    duty = CaptainDutySession.objects.create(partner=partner)
    request_account_deletion(user=user, current_session_key=None)
    duty.refresh_from_db()
    assert duty.ended_at is not None
    assert duty.end_reason == CaptainDutySession.EndReason.OPERATIONS


def test_manual_hold_blocks_direct_erasure_until_released() -> None:
    user = User.objects.create_user(phone_number="+919844444444")
    actor = User.objects.create_user(phone_number="+919855555555")
    privacy_request = request_account_deletion(user=user, current_session_key=None)
    hold_deletion(privacy_request_id=privacy_request.id, actor=actor, reason="Manual dispute")
    with pytest.raises(AccountDeletionHeldError):
        account_deletion.erase_account(privacy_request_id=privacy_request.id, actor=actor)
    user.refresh_from_db()
    assert user.is_active
    release_deletion(privacy_request_id=privacy_request.id, actor=actor)
    account_deletion.erase_account(privacy_request_id=privacy_request.id, actor=actor)
    user.refresh_from_db()
    assert not user.is_active


def test_deletion_temporarily_removes_eligibility_and_erases_vehicle() -> None:

    user = User.objects.create_user(phone_number="+919866666666")
    partner = PartnerProfile.objects.create(user=user, display_name="Captain")
    PartnerApplication.objects.create(partner=partner, status=PartnerApplication.Status.APPROVED)
    CaptainVehicle.objects.create(
        partner=partner,
        vehicle_type="BIKE",
        registration_number="TS09AB1234",
        make_model="Bike",
        colour="Black",
    )
    assert has_approved_application(partner)
    request_account_deletion(user=user, current_session_key=None)
    assert not has_approved_application(partner)
    account_deletion.cancel_deletion_on_sign_in(user)
    assert has_approved_application(partner)
    partner.application.refresh_from_db()
    assert partner.application.status == PartnerApplication.Status.APPROVED
    request = request_account_deletion(user=user, current_session_key=None)
    account_deletion.erase_account(privacy_request_id=request.id, actor=None)
    assert not CaptainVehicle.objects.filter(partner=partner).exists()
    fresh_partner = PartnerProfile.objects.get(pk=partner.pk)
    assert RideSerializer().get_captain(Ride(captain=fresh_partner)) is None


def test_held_requests_cannot_starve_one_that_is_ready(monkeypatch: pytest.MonkeyPatch) -> None:
    held_user = User.objects.create_user(phone_number="+919870000001")
    ready_user = User.objects.create_user(phone_number="+919870000002")
    held = request_account_deletion(user=held_user, current_session_key=None)
    ready = request_account_deletion(user=ready_user, current_session_key=None)
    _make_due(ready)
    # The held one is older, so ordering by date alone would pick it every run.
    PrivacyRequest.objects.filter(id=held.id).update(
        scheduled_for=timezone.now() - timedelta(days=10)
    )
    owed = DeletionHold(kind=account_deletion.HOLD_MONEY_OWED, detail="Still to pay.")
    monkeypatch.setattr(
        account_deletion,
        "deletion_holds",
        lambda user, _scope: [owed] if user.pk == held_user.pk else [],
    )

    assert process_due_account_deletions(limit=1)["held"] == 1
    assert process_due_account_deletions(limit=1)["erased"] == 1

    ready.refresh_from_db()
    assert ready.status == PrivacyRequest.Status.COMPLETED


@pytest.mark.parametrize("how", ["released", "filed"])
def test_a_system_hold_on_an_operator_request_is_still_retried(
    how: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    operator = User.objects.create_user(phone_number="+919811112222")
    user = User.objects.create_user(phone_number=CANONICAL)
    privacy_request = request_account_deletion(
        user=user,
        current_session_key=None,
        actor=operator if how == "filed" else None,
        reason="Called support." if how == "filed" else "",
    )
    if how == "released":
        hold_deletion(privacy_request_id=privacy_request.id, actor=operator, reason="Dispute")
        release_deletion(privacy_request_id=privacy_request.id, actor=operator)
    _make_due(privacy_request)
    owed = DeletionHold(kind=account_deletion.HOLD_WALLET_BALANCE, detail="Money in wallet.")
    monkeypatch.setattr(account_deletion, "deletion_holds", lambda _user, _scope: [owed])
    assert process_due_account_deletions()["held"] == 1
    privacy_request.refresh_from_db()
    assert privacy_request.handled_by is None

    monkeypatch.setattr(account_deletion, "deletion_holds", lambda _user, _scope: [])
    assert process_due_account_deletions()["erased"] == 1


@pytest.mark.parametrize("decision", ["held", "cancelled"])
def test_the_sweep_never_overrides_an_operator_decision(decision: str) -> None:
    operator = User.objects.create_user(phone_number="+919811112222")
    user = User.objects.create_user(phone_number=CANONICAL)
    privacy_request = request_account_deletion(user=user, current_session_key=None)
    if decision == "held":
        hold_deletion(privacy_request_id=privacy_request.id, actor=operator, reason="Police")
    else:
        account_deletion.cancel_deletion(
            privacy_request_id=privacy_request.id, actor=operator, reason="Asked to stay"
        )
    privacy_request.refresh_from_db()
    before = (privacy_request.status, privacy_request.notes, privacy_request.handled_by)

    # What the sweep does when it had picked the request up just before the operator acted.
    account_deletion._record_system_hold(
        privacy_request.id,
        [DeletionHold(kind=account_deletion.HOLD_MONEY_OWED, detail="Still to pay.")],
    )

    privacy_request.refresh_from_db()
    assert (privacy_request.status, privacy_request.notes, privacy_request.handled_by) == before

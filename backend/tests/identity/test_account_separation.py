"""One phone number, two accounts: deleting one never touches the other."""

from datetime import timedelta
from decimal import Decimal
from http import HTTPStatus

import pytest
from django.apps import apps
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import InMemoryStorage
from django.utils import timezone
from rest_framework.test import APIClient

from apps.identity.account_archive import CUSTOMER_OWNED
from apps.identity.account_deletion import (
    HOLD_ACCOUNT_UNSPECIFIED,
    AccountDeletionRefusedError,
    deletion_holds,
    process_due_account_deletions,
    request_account_deletion,
)
from apps.identity.account_status import account_is_closing
from apps.identity.accounts import existing_accounts
from apps.identity.models import (
    AccountScope,
    CustomerProfile,
    PrivacyRequest,
    Role,
    User,
    UserRole,
    UserSession,
)
from apps.listings.models import JobSeekerProfile, ListingResumeUpload
from apps.locations.models import Address
from apps.partners.models import PartnerApplication, PartnerProfile
from apps.rides.models import Ride, RideState
from tests.listings.test_a10_flow import a10_variant, poster  # noqa: F401 — fixtures
from tests.listings.test_resume_private_link import _published
from tests.rides.ride_world import make_area, quote_for

pytestmark = pytest.mark.django_db

PHONE = "9876543210"
CANONICAL = "+919876543210"
SESSION_URL = "/api/v1/auth/session/"
REQUESTS_URL = "/api/v1/auth/privacy/requests/"
BOTH = ["customer", "partner"]


class _FakeStorage:
    def delete_object(self, *, object_key: str) -> None:
        pass


@pytest.fixture(autouse=True)
def isolated_services(monkeypatch: pytest.MonkeyPatch) -> None:
    cache.clear()
    monkeypatch.setattr("apps.rides.location.forget", lambda _partner_id: None)
    monkeypatch.setattr("apps.partners.storage.get_document_storage", _FakeStorage)


def _other(app: str) -> str:
    return "partner" if app == "customer" else "customer"


def _sign_in(app: str | None, phone: str = PHONE) -> APIClient:
    cache.clear()
    client = APIClient()
    if app:
        client.credentials(HTTP_X_VSOLVE_APP=app)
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


def _signed_in(client: APIClient) -> bool:
    response = client.get(SESSION_URL)
    return response.status_code == HTTPStatus.OK and response.json()["user"] is not None


def _address(user: User) -> Address:
    return Address.objects.create(
        customer=user,
        label="Home",
        line1="Flat 402, Lake View Apartments",
        city="Hyderabad",
        state="Telangana",
        postal_code="500034",
        latitude=Decimal("17.412345"),
        longitude=Decimal("78.443210"),
        confirmed_at=timezone.now(),
        is_default=True,
    )


def _make_partner(user: User, status: str = PartnerApplication.Status.APPROVED) -> PartnerProfile:
    partner = PartnerProfile.objects.create(user=user, display_name="Ravi Electricals")
    PartnerApplication.objects.create(partner=partner, status=status)
    role, _ = Role.objects.get_or_create(code="partner", defaults={"name": "Partner"})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return partner


def _both_accounts() -> tuple[User, PartnerProfile, Address, dict[str, APIClient]]:
    customer_client = _sign_in("customer")
    user = User.objects.get(phone_number=CANONICAL)
    User.objects.filter(pk=user.pk).update(full_name="Ravi Kumar")
    address = _address(user)
    partner = _make_partner(user)
    partner_client = _sign_in("partner")
    return user, partner, address, {"customer": customer_client, "partner": partner_client}


def _file(client: APIClient) -> PrivacyRequest:
    response = client.post(REQUESTS_URL, {"kind": "ERASURE"}, format="json")
    assert response.status_code == HTTPStatus.CREATED, response.json()
    return PrivacyRequest.objects.get(id=response.json()["id"])


def _erase(privacy_request: PrivacyRequest) -> None:
    PrivacyRequest.objects.filter(id=privacy_request.id).update(
        scheduled_for=timezone.now() - timedelta(minutes=1)
    )
    assert process_due_account_deletions() == {"erased": 1, "held": 0, "failed": 0}


def test_partner_app_sign_in_creates_no_customer_account() -> None:
    client = _sign_in("partner")

    user = User.objects.get(phone_number=CANONICAL)
    assert not CustomerProfile.objects.filter(user=user).exists()
    assert existing_accounts(user) == set()
    assert _signed_in(client)


@pytest.mark.parametrize("app", BOTH)
def test_a_request_closes_only_that_account(app: str) -> None:
    user, _partner, _address_row, clients = _both_accounts()
    other_device = _sign_in(app)

    privacy_request = _file(clients[app])

    assert privacy_request.scope == app.upper()
    assert not _signed_in(other_device)
    assert _signed_in(clients[_other(app)])
    # Only a Partner deletion takes the person off the supply side.
    assert account_is_closing(user.id) is (app == "partner")


def test_deleting_the_customer_account_leaves_the_partner_account_whole() -> None:
    user, partner, address, clients = _both_accounts()

    _erase(_file(clients["customer"]))

    user.refresh_from_db()
    assert (user.phone_number, user.full_name, user.is_active) == (CANONICAL, "Ravi Kumar", True)
    partner.refresh_from_db()
    assert (partner.user_id, partner.display_name) == (user.id, "Ravi Electricals")
    assert partner.application.status == PartnerApplication.Status.APPROVED
    address.refresh_from_db()
    assert address.customer_id != user.id
    assert address.line1 == ""
    assert existing_accounts(user) == {AccountScope.PARTNER}
    assert _signed_in(clients["partner"])
    assert not _signed_in(clients["customer"])


def test_deleting_the_partner_account_leaves_the_customer_account_whole() -> None:
    user, partner, address, clients = _both_accounts()

    _erase(_file(clients["partner"]))

    user.refresh_from_db()
    assert (user.phone_number, user.full_name, user.is_active) == (CANONICAL, "Ravi Kumar", True)
    address.refresh_from_db()
    assert (address.customer_id, address.line1) == (user.id, "Flat 402, Lake View Apartments")
    partner.refresh_from_db()
    assert partner.user_id != user.id
    assert partner.application.status == PartnerApplication.Status.OFFBOARDED
    assert existing_accounts(user) == {AccountScope.CUSTOMER}
    assert not UserRole.objects.filter(
        user=user, role__code="partner", revoked_at__isnull=True
    ).exists()
    assert _signed_in(clients["customer"])
    assert not _signed_in(clients["partner"])


@pytest.mark.parametrize("app", BOTH)
def test_only_signing_in_to_the_same_app_cancels(app: str) -> None:
    _user, _partner, _address_row, clients = _both_accounts()
    privacy_request = _file(clients[app])

    _sign_in(_other(app))
    privacy_request.refresh_from_db()
    assert privacy_request.status == PrivacyRequest.Status.RECEIVED

    _sign_in(app)
    privacy_request.refresh_from_db()
    assert privacy_request.status == PrivacyRequest.Status.CANCELLED


@pytest.mark.parametrize("app", BOTH)
def test_each_app_lists_only_its_own_deletion(app: str) -> None:
    _user, _partner, _address_row, clients = _both_accounts()
    privacy_request = _file(clients[app])

    mine = clients[app].get(REQUESTS_URL).json()
    theirs = clients[_other(app)].get(REQUESTS_URL).json()

    assert [row["id"] for row in mine] == [str(privacy_request.id)]
    assert theirs == []


@pytest.mark.parametrize("first", BOTH)
def test_deleting_the_second_account_erases_the_login(first: str) -> None:
    user, _partner, _address_row, clients = _both_accounts()
    _erase(_file(clients[first]))

    _erase(_file(clients[_other(first)]))

    user.refresh_from_db()
    assert user.phone_number.startswith("erased-")
    assert user.full_name == ""
    assert user.is_active is False


def test_both_pending_at_once_erases_the_login_with_the_last_one() -> None:
    user, _partner, _address_row, clients = _both_accounts()
    customer_request = _file(clients["customer"])
    partner_request = _file(clients["partner"])

    _erase(customer_request)
    user.refresh_from_db()
    assert user.is_active is True

    _erase(partner_request)
    user.refresh_from_db()
    assert user.is_active is False


def test_a_browser_session_shared_by_both_websites_survives_for_the_other() -> None:
    user, _partner, _address_row, _clients = _both_accounts()
    browser = _sign_in("customer")
    browser.credentials(HTTP_X_VSOLVE_APP="partner")
    assert _signed_in(browser)

    _file(browser)
    assert browser.post("/api/v1/auth/logout/").status_code == HTTPStatus.NO_CONTENT

    assert not _signed_in(browser)
    browser.credentials(HTTP_X_VSOLVE_APP="customer")
    assert _signed_in(browser)
    assert UserSession.objects.filter(
        user=user, uses_customer=True, revoked_at__isnull=True
    ).exists()


def test_signing_up_again_gives_an_empty_customer_account() -> None:
    user, _partner, _address_row, clients = _both_accounts()
    _erase(_file(clients["customer"]))

    again = _sign_in("customer")

    assert _signed_in(again)
    assert User.objects.get(phone_number=CANONICAL).id == user.id
    assert not Address.objects.filter(customer=user).exists()
    assert existing_accounts(user) == {AccountScope.CUSTOMER, AccountScope.PARTNER}


def test_a_partner_who_deleted_can_apply_again() -> None:
    user, partner, _address_row, clients = _both_accounts()
    _erase(_file(clients["partner"]))

    again = _sign_in("partner")
    response = again.get("/api/v1/partner/application/")

    assert response.status_code == HTTPStatus.OK, response.json()
    fresh = PartnerProfile.objects.get(user=user)
    assert fresh.id != partner.id
    assert fresh.application.status == PartnerApplication.Status.DRAFT


def test_a_suspended_partner_cannot_return_by_deleting_the_account() -> None:
    user, partner, _address_row, clients = _both_accounts()
    PartnerApplication.objects.filter(partner=partner).update(
        status=PartnerApplication.Status.SUSPENDED
    )
    _erase(_file(clients["partner"]))

    again = _sign_in("partner")
    response = again.get("/api/v1/partner/application/")

    assert response.status_code == HTTPStatus.FORBIDDEN, response.json()
    assert not PartnerProfile.objects.filter(user=user).exists()


def test_an_old_app_with_two_accounts_must_say_which() -> None:
    user, _partner, _address_row, _clients = _both_accounts()
    old_build = _sign_in(None)

    response = old_build.post(REQUESTS_URL, {"kind": "ERASURE"}, format="json")

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "account_scope_required"
    assert not PrivacyRequest.objects.filter(user=user, kind="ERASURE").exists()


def test_an_old_app_with_one_account_deletes_that_one() -> None:
    client = _sign_in(None)

    assert _file(client).scope == AccountScope.CUSTOMER


def test_deleting_an_account_the_person_does_not_have_is_refused() -> None:
    client = _sign_in("customer")

    response = client.post(REQUESTS_URL, {"kind": "ERASURE", "scope": "PARTNER"}, format="json")

    assert response.status_code == HTTPStatus.CONFLICT
    assert response.json()["error"]["code"] == "account_not_found"


def test_an_old_request_that_names_no_account_is_held_for_operations() -> None:
    user, partner, _address_row, _clients = _both_accounts()
    PrivacyRequest.objects.create(
        user=user,
        kind=PrivacyRequest.Kind.ERASURE,
        scheduled_for=timezone.now() - timedelta(minutes=1),
    )

    assert [hold.kind for hold in deletion_holds(user)] == [HOLD_ACCOUNT_UNSPECIFIED]
    assert process_due_account_deletions() == {"erased": 0, "held": 1, "failed": 0}
    partner.refresh_from_db()
    assert partner.display_name == "Ravi Electricals"


def test_an_open_ride_as_a_customer_blocks_only_the_customer_account() -> None:
    user, _partner, _address_row, _clients = _both_accounts()
    driver = User.objects.create_user(phone_number="+919822222222")
    captain = PartnerProfile.objects.create(user=driver, display_name="Captain")
    area = make_area()
    quote = quote_for(user, area)
    Ride.objects.create(
        rider=user,
        captain=captain,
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

    with pytest.raises(AccountDeletionRefusedError):
        request_account_deletion(user=user, current_session_key=None, scope="CUSTOMER")
    request_account_deletion(user=user, current_session_key=None, scope="PARTNER")


def test_every_customer_owned_column_moves_with_the_customer_account() -> None:
    """A new `customer`, `rider` or `applicant` column must be added to `CUSTOMER_OWNED`."""

    declared = set(CUSTOMER_OWNED)
    missing = [
        (model._meta.label, field.name)
        for model in apps.get_models()
        for field in model._meta.fields
        if field.name in {"customer", "rider", "applicant"}
        and field.related_model is User
        and (model._meta.label, field.name) not in declared
    ]

    assert missing == []


@pytest.mark.parametrize("opened_in", ["customer app", "before it was recorded"])
def test_an_unused_customer_profile_survives_deleting_the_partner_account(opened_in: str) -> None:
    client = _sign_in("partner")
    user = User.objects.get(phone_number=CANONICAL)
    CustomerProfile.objects.create(
        user=user, opened_at=timezone.now() if opened_in == "customer app" else None
    )
    _make_partner(user)

    _erase(_file(client))

    user.refresh_from_db()
    assert (user.phone_number, user.is_active) == (CANONICAL, True)
    assert existing_accounts(user) == {AccountScope.CUSTOMER}


@pytest.mark.parametrize("keeps_partner", [True, False])
def test_deleting_the_customer_account_erases_the_job_profile_and_resumes(
    keeps_partner: bool,
    monkeypatch: pytest.MonkeyPatch,
    poster,  # noqa: F811
    a10_variant,  # noqa: F811
) -> None:
    storage = InMemoryStorage()
    for model, name in ((JobSeekerProfile, "resume_file"), (ListingResumeUpload, "stored_file")):
        monkeypatch.setattr(model._meta.get_field(name), "storage", storage)
    client = _sign_in("customer")
    user = User.objects.get(phone_number=CANONICAL)
    if keeps_partner:
        _make_partner(user)
    profile = JobSeekerProfile.objects.create(
        user=user,
        full_name="Ravi Kumar",
        resume_file=ContentFile(b"%PDF profile", name="profile.pdf"),
    )
    upload = ListingResumeUpload.objects.create(
        listing=_published(poster, a10_variant),
        applicant=user,
        original_name="cv.pdf",
        content_type="application/pdf",
        size_bytes=11,
        stored_file=ContentFile(b"%PDF resume", name="cv.pdf"),
    )
    files = [profile.resume_file.name, upload.stored_file.name]
    assert all(storage.exists(name) for name in files)

    _erase(_file(client))

    assert not JobSeekerProfile.objects.filter(id=profile.id).exists()
    assert not ListingResumeUpload.objects.filter(id=upload.id).exists()
    assert not any(storage.exists(name) for name in files)


def test_deleting_the_partner_account_keeps_the_job_profile() -> None:
    user, _partner, _address_row, clients = _both_accounts()
    JobSeekerProfile.objects.create(user=user, full_name="Ravi Kumar")

    _erase(_file(clients["partner"]))

    assert JobSeekerProfile.objects.filter(user=user).exists()

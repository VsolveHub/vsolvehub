"""Erasure removes the personal details written onto records that are kept."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.cache import cache
from django.utils import timezone

from apps.assistant.models import AssistantMessage, AssistantSession
from apps.identity.account_deletion import process_due_account_deletions, request_account_deletion
from apps.identity.models import PrivacyRequest, User
from apps.listings.models import Application, ApplicationAttachment
from apps.partners.models import PartnerApplication, PartnerProfile
from apps.rides.models import ParcelDetails, Ride, RideState, RideTrackPoint
from tests.listings.test_a10_flow import a10_variant, poster  # noqa: F401 — fixtures
from tests.listings.test_resume_private_link import _published
from tests.rides.ride_world import make_area, quote_for

pytestmark = pytest.mark.django_db

PHONE = "+919876543210"


class _FakeStorage:
    def delete_object(self, *, object_key: str) -> None:
        pass


@pytest.fixture(autouse=True)
def isolated_services(monkeypatch: pytest.MonkeyPatch) -> None:
    cache.clear()
    monkeypatch.setattr("apps.rides.location.forget", lambda _partner_id: None)
    monkeypatch.setattr("apps.partners.storage.get_document_storage", _FakeStorage)


def _erase(user: User, scope: str) -> None:
    privacy_request = request_account_deletion(user=user, current_session_key=None, scope=scope)
    PrivacyRequest.objects.filter(id=privacy_request.id).update(
        scheduled_for=timezone.now() - timedelta(minutes=1)
    )
    assert process_due_account_deletions() == {"erased": 1, "held": 0, "failed": 0}


def _finished_parcel(rider: User) -> Ride:
    quote = quote_for(rider, make_area())
    ride = Ride.objects.create(
        rider=rider,
        quote=quote,
        service_area=quote.service_area,
        vehicle_type="BIKE",
        state=RideState.CANCELLED,
        cancelled_at=timezone.now(),
        cancelled_by="RIDER",
        cancel_reason="changed_plans",
        pickup_latitude=Decimal("17.440123"),
        pickup_longitude=Decimal("78.348987"),
        pickup_label="Flat 402, Lake View Apartments",
        drop_latitude=Decimal("17.450999"),
        drop_longitude=Decimal("78.380456"),
        drop_label="12 Main Road",
        fare_paise=quote.fare_paise,
    )
    ParcelDetails.objects.create(
        ride=ride,
        mode=ParcelDetails.Mode.SEND,
        payer=ParcelDetails.Payer.SENDER,
        pin_required=False,
        pickup_name="Ravi Kumar",
        pickup_phone="9876543210",
        pickup_building="Lake View",
        pickup_unit="402",
        pickup_meet_at=ParcelDetails.MeetAt.DOOR,
        pickup_instructions="Ring twice",
        drop_name="Sita",
        drop_phone="9812300000",
        drop_meet_at=ParcelDetails.MeetAt.CURB,
    )
    RideTrackPoint.objects.create(
        ride=ride,
        latitude=Decimal("17.445000"),
        longitude=Decimal("78.360000"),
        accuracy_m=10,
        captured_at=timezone.now(),
    )
    return ride


@pytest.mark.parametrize("keeps_partner", [True, False])
def test_rides_and_parcels_keep_the_record_without_names_or_addresses(
    keeps_partner: bool,
) -> None:
    user = User.objects.create_user(phone_number=PHONE, full_name="Ravi Kumar")
    if keeps_partner:
        partner = PartnerProfile.objects.create(user=user, display_name="Ravi Electricals")
        PartnerApplication.objects.create(
            partner=partner, status=PartnerApplication.Status.APPROVED
        )
    ride = _finished_parcel(user)

    _erase(user, "CUSTOMER")

    ride.refresh_from_db()
    assert (ride.pickup_label, ride.drop_label) == ("Deleted", "Deleted")
    assert (ride.pickup_latitude, ride.pickup_longitude) == (Decimal("17.44"), Decimal("78.34"))
    assert (ride.drop_latitude, ride.drop_longitude) == (Decimal("17.45"), Decimal("78.38"))
    assert ride.fare_paise > 0
    ride.quote.refresh_from_db()
    assert ride.quote.pickup_label == "Deleted"
    assert ride.quote.route_polyline == ""
    parcel = ParcelDetails.objects.get(ride=ride)
    assert (parcel.pickup_name, parcel.pickup_phone) == ("Deleted", "0000000000")
    assert (parcel.drop_name, parcel.drop_phone) == ("Deleted", "0000000000")
    assert (parcel.pickup_building, parcel.pickup_unit, parcel.pickup_instructions) == ("", "", "")
    assert not RideTrackPoint.objects.filter(ride=ride).exists()


def test_job_applications_show_the_employer_nothing_personal(
    poster,  # noqa: F811
    a10_variant,  # noqa: F811
) -> None:
    user = User.objects.create_user(phone_number=PHONE, full_name="Ravi Kumar")
    application = Application.objects.create(
        listing=_published(poster, a10_variant),
        applicant=user,
        applicant_snapshot={"name": "Ravi Kumar", "phone": PHONE, "email": "ravi@example.com"},
        cover_note="I live in Banjara Hills.",
        resume_url="https://files.example/ravi.pdf",
    )
    ApplicationAttachment.objects.create(
        application=application,
        file_url="https://files.example/ravi-id.pdf",
        file_name="ravi-id.pdf",
    )

    _erase(user, "CUSTOMER")

    application.refresh_from_db()
    assert application.applicant_snapshot == {"name": "Deleted user"}
    assert (application.cover_note, application.resume_url) == ("", "")
    assert not ApplicationAttachment.objects.filter(application=application).exists()


def test_assistant_chat_text_is_deleted() -> None:
    user = User.objects.create_user(phone_number=PHONE)
    session = AssistantSession.objects.create(
        token_hash="a" * 64, customer=user, state={"address": "Flat 402"}
    )
    AssistantMessage.objects.create(
        session=session,
        sequence=1,
        role=AssistantMessage.Role.USER,
        text="Send someone to Flat 402. I am Ravi.",
    )

    _erase(user, "CUSTOMER")

    assert not AssistantMessage.objects.filter(session=session).exists()
    session.refresh_from_db()
    assert session.state == {}


def test_deleting_the_partner_account_leaves_the_customer_records_alone() -> None:
    user = User.objects.create_user(phone_number=PHONE, full_name="Ravi Kumar")
    partner = PartnerProfile.objects.create(user=user, display_name="Ravi Electricals")
    PartnerApplication.objects.create(partner=partner, status=PartnerApplication.Status.APPROVED)
    ride = _finished_parcel(user)

    _erase(user, "PARTNER")

    ride.refresh_from_db()
    assert ride.pickup_label == "Flat 402, Lake View Apartments"
    assert ParcelDetails.objects.get(ride=ride).pickup_name == "Ravi Kumar"
    assert RideTrackPoint.objects.filter(ride=ride).exists()

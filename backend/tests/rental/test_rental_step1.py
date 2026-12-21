"""Unit and integration tests for Step 1 of M3 Rentals:
- RENTAL_OWNER onboarding track and A7 capability grant
- Auto-publish asset (photo check, immediate APPROVED status)
- Asset update (PATCH endpoint and service)
- Pause and resume asset
- Delete asset (archive/RETIRED)
- Media deletion
- 10MB photo size validation
- Customer contact exposure on partner booking serializer
"""

from datetime import time, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.catalog.models import (
    A7VariantConfiguration,
    Category,
    Service,
    ServiceVariant,
    Subcategory,
)
from apps.identity.models import Role, UserRole
from apps.partners.capabilities.eligibility import is_approved_rental_owner, workspace_grants
from apps.partners.models import (
    PartnerApplication,
    PartnerCapability,
    PartnerConsent,
    PartnerConsentDocument,
    PartnerProfile,
)
from apps.partners.selectors import required_partner_consent_documents
from apps.partners.services.base import _base_application_is_complete
from apps.rental.models import RentalAsset, RentalPlatformFeeVersion
from apps.rental.pickup_hours import DayHours, save_pickup_hours
from apps.rental.serializers import PartnerRentalBookingSerializer, RentalBookingSerializer
from apps.rental.services import (
    RentalStateError,
    auto_publish_asset,
    create_booking,
    current_platform_fee_percent,
    delete_asset,
    initiate_rental_booking_payment,
    pause_asset,
    public_assets,
    remove_media,
    resume_asset,
    store_rental_photo,
    update_asset,
)
from tests.helpers import force_role_client

User = get_user_model()

#: A complete Self Pickup address. Publishing needs address line, city and pincode.
PICKUP = {
    "pickup_address_line": "12 Residency Road",
    "pickup_area": "Koramangala",
    "pickup_city": "Bangalore",
    "pickup_pincode": "560034",
}


@pytest.fixture
def rental_world(db):  # noqa: ARG001
    category = Category.objects.create(slug="step1-test", name="Step 1 Test")
    sub = Subcategory.objects.create(category=category, slug="lighting", name="Lighting")
    service = Service.objects.create(
        subcategory=sub, slug="strobe", name="Strobe", status=Service.Status.ACTIVE
    )
    variant = ServiceVariant.objects.create(
        service=service,
        code="strobe-rental",
        name="Strobe rental",
        pricing_strategy=ServiceVariant.PricingStrategy.FIXED,
        booking_archetype=ServiceVariant.BookingArchetype.A7_RENTAL,
        required_skill_code="rental",
        tax_category_code="rental",
    )
    A7VariantConfiguration.objects.create(
        variant=variant,
        version=1,
        status=A7VariantConfiguration.Status.ACTIVE,
        default_deposit_paise=50000,
        min_rental_days=1,
    )
    owner = User.objects.create(
        phone_number="+919800000001",
        full_name="Rental Host",
    )
    partner = PartnerProfile.objects.create(
        user=owner,
        display_name="Rental Studio",
        default_location_text="Indiranagar, Bangalore",
    )
    PartnerApplication.objects.create(
        partner=partner,
        track=PartnerApplication.Track.RENTAL_OWNER,
        status=PartnerApplication.Status.APPROVED,
    )
    PartnerCapability.objects.create(
        partner=partner,
        variant=variant,
        archetype=ServiceVariant.BookingArchetype.A7_RENTAL,
        status=PartnerCapability.Status.APPROVED,
    )
    customer = User.objects.create(
        phone_number="+919800000002",
        full_name="Alice Customer",
    )
    return {
        "variant": variant,
        "partner": partner,
        "owner": owner,
        "customer": customer,
    }


@pytest.fixture(autouse=True)
def _owner_has_pickup_hours(request):
    """Publishing also needs the owner's pickup hours. Set them for every test using a world."""
    if "rental_world" not in request.fixturenames:
        return
    world = request.getfixturevalue("rental_world")
    save_pickup_hours(
        partner=world["partner"],
        days=[DayHours(weekday=d, opens_at=time(9), closes_at=time(21)) for d in range(7)],
    )


@pytest.mark.django_db
def test_rental_owner_track_onboarding_and_grants(rental_world):
    partner = rental_world["partner"]
    app = partner.application
    assert app.track == PartnerApplication.Track.RENTAL_OWNER
    assert is_approved_rental_owner(partner) is True

    # Simplified completeness check — name and agreements are enough, no trades/areas.
    # Without the agreements accepted the application is not complete.
    assert _base_application_is_complete(app) is False
    if not required_partner_consent_documents().exists():
        PartnerConsentDocument.objects.create(
            purpose="partner_terms",
            title="Partner terms",
            document_version="2026-07",
            document_url="https://legal.vsolvehub.test/partner-terms/2026-07",
        )
    for document in required_partner_consent_documents():
        PartnerConsent.objects.create(
            partner=partner,
            document=document,
            purpose=document.purpose,
            document_version=document.document_version,
        )
    assert _base_application_is_complete(app) is True

    # Workspace grants auto-include A7_RENTAL for approved rental owners
    grants = workspace_grants(partner)
    keys = [g["workspace_key"] for g in grants]
    assert ServiceVariant.BookingArchetype.A7_RENTAL in keys


@pytest.mark.django_db
def test_auto_publish_asset_success(rental_world):
    partner = rental_world["partner"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="Profoto B10X",
        daily_rate_paise=150000,
        deposit_paise=500000,
        location_text="Koramangala, Bangalore",
        image_urls=["https://storage.vsolve.in/test-image.jpg"],
    )

    assert asset.moderation_status == RentalAsset.ModerationStatus.APPROVED
    assert asset.current_status == RentalAsset.Status.ACTIVE
    assert asset.public_state == "PUBLISHED"
    assert asset.media.count() == 1


@pytest.mark.django_db
def test_auto_publish_asset_requires_photo(rental_world):
    partner = rental_world["partner"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="Profoto B10X No Photo",
        daily_rate_paise=150000,
        location_text="Koramangala",
        image_urls=[],
        media=[],
    )

    # No photo: the ad is saved but not published, and says why, so the owner can fix it.
    assert asset.moderation_status != RentalAsset.ModerationStatus.APPROVED
    assert "At least one photo is required" in asset.moderation_reason
    assert public_assets().filter(id=asset.id).exists() is False


@pytest.mark.django_db
def test_update_asset_service(rental_world):
    partner = rental_world["partner"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="Original Title",
        daily_rate_paise=100000,
        image_urls=["https://storage.vsolve.in/img1.jpg"],
    )

    updated = update_asset(
        asset=asset,
        partner=partner,
        title="Updated Title",
        daily_rate_paise=120000,
        description="Brand new strobe",
    )
    assert updated.title == "Updated Title"
    assert updated.daily_rate_paise == 120000
    assert updated.description == "Brand new strobe"


@pytest.mark.django_db
def test_pause_and_resume_asset(rental_world):
    partner = rental_world["partner"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="Pausable Item",
        daily_rate_paise=100000,
        image_urls=["https://storage.vsolve.in/img1.jpg"],
    )
    assert asset.public_state == "PUBLISHED"
    assert public_assets().filter(id=asset.id).exists() is True

    # Pause
    paused = pause_asset(asset=asset, partner=partner)
    assert paused.moderation_status == RentalAsset.ModerationStatus.PAUSED
    assert paused.public_state == "PAUSED"
    # Paused item is hidden from public browse
    assert public_assets().filter(id=asset.id).exists() is False

    # Resume
    resumed = resume_asset(asset=paused, partner=partner)
    assert resumed.moderation_status == RentalAsset.ModerationStatus.APPROVED
    assert resumed.public_state == "PUBLISHED"
    assert public_assets().filter(id=asset.id).exists() is True


@pytest.mark.django_db
def test_delete_asset_archives_item(rental_world):
    partner = rental_world["partner"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="Deletable Item",
        daily_rate_paise=100000,
        image_urls=["https://storage.vsolve.in/img1.jpg"],
    )

    deleted = delete_asset(asset=asset, partner=partner)
    assert deleted.current_status == RentalAsset.Status.RETIRED
    assert deleted.public_state == "RETIRED"
    assert public_assets().filter(id=asset.id).exists() is False


@pytest.mark.django_db
def test_remove_media(rental_world):
    partner = rental_world["partner"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="Multi Photo Item",
        daily_rate_paise=100000,
        image_urls=[
            "https://storage.vsolve.in/img1.jpg",
            "https://storage.vsolve.in/img2.jpg",
        ],
    )
    assert asset.media.count() == 2
    media_item = asset.media.first()

    remove_media(asset=asset, partner=partner, media_id=media_item.id)
    assert asset.media.count() == 1


@pytest.mark.django_db
def test_store_rental_photo_size_limit(rental_world):
    oversized_file = SimpleUploadedFile(
        "huge.jpg", b"\xff\xd8\xff" + b"x" * (11 * 1024 * 1024), content_type="image/jpeg"
    )
    with pytest.raises(RentalStateError, match="10 MB"):
        store_rental_photo(partner=rental_world["partner"], upload=oversized_file)


@pytest.mark.django_db
def test_partner_booking_serializer_customer_contact(rental_world):
    partner = rental_world["partner"]
    owner = rental_world["owner"]
    customer = rental_world["customer"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="Booking Test Item",
        daily_rate_paise=50000,
        image_urls=["https://storage.vsolve.in/img1.jpg"],
    )

    today = pytest.importorskip("django.utils.timezone").localdate()
    booking = create_booking(
        customer=customer,
        asset_id=asset.id,
        start_date=today + timedelta(days=1),
        end_date=today + timedelta(days=2),
        quantity=1,
    )

    # When owner requests the booking, customer name and phone are returned
    rf = pytest.importorskip("rest_framework.test").APIRequestFactory()
    owner_request = rf.get("/")
    owner_request.user = owner
    owner_serializer = PartnerRentalBookingSerializer(booking, context={"request": owner_request})
    data = owner_serializer.data
    assert data["customer_name"] == customer.full_name
    assert data["customer_phone"] == customer.phone_number

    # When customer requests the booking, contact info is not exposed on customer serializer
    customer_request = rf.get("/")
    customer_request.user = customer
    cust_serializer = RentalBookingSerializer(booking, context={"request": customer_request})
    assert "customer_phone" not in cust_serializer.data


@pytest.mark.django_db
def test_partner_asset_api_actions(rental_world):
    partner = rental_world["partner"]
    owner = rental_world["owner"]
    variant = rental_world["variant"]

    asset = auto_publish_asset(
        **PICKUP,
        partner=partner,
        variant_id=variant.id,
        title="API Action Item",
        daily_rate_paise=100000,
        image_urls=["https://storage.vsolve.in/img1.jpg"],
    )

    role, _ = Role.objects.get_or_create(code="partner", defaults={"name": "Partner"})
    UserRole.objects.get_or_create(user=owner, role=role, revoked_at=None)
    client = force_role_client(user=owner, role_code="partner")

    # Pause via API
    resp = client.post(f"/api/v1/partner/rentals/assets/{asset.id}/pause")
    assert resp.status_code == status.HTTP_200_OK
    assert resp.data["moderation_status"] == "PAUSED"

    # Resume via API
    resp = client.post(f"/api/v1/partner/rentals/assets/{asset.id}/resume")
    assert resp.status_code == status.HTTP_200_OK
    assert resp.data["moderation_status"] == "APPROVED"

    # Patch via API
    resp = client.patch(
        f"/api/v1/partner/rentals/assets/{asset.id}",
        {"title": "API Renamed Item", "daily_rate_paise": 140000},
        format="json",
    )
    assert resp.status_code == status.HTTP_200_OK
    assert resp.data["title"] == "API Renamed Item"
    assert resp.data["daily_rate_paise"] == 140000

    # Delete via API
    resp = client.delete(f"/api/v1/partner/rentals/assets/{asset.id}")
    assert resp.status_code == status.HTTP_200_OK
    assert resp.data["public_state"] == "RETIRED"


def _fee_asset(rental_world):
    return auto_publish_asset(
        **PICKUP,
        partner=rental_world["partner"],
        variant_id=rental_world["variant"].id,
        title="Fee Drill",
        daily_rate_paise=100_000,
        deposit_paise=50_000,
        image_urls=["https://storage.vsolve.in/fee.jpg"],
    )


def _book_two_days(rental_world, asset):
    start = timezone.localdate() + timedelta(days=4)
    return create_booking(
        customer=rental_world["customer"],
        asset_id=asset.id,
        start_date=start,
        end_date=start + timedelta(days=2),
    )


def _fee_in_force(percent: int, version: int = 1) -> RentalPlatformFeeVersion:
    """A fee version that took effect a moment ago."""
    return RentalPlatformFeeVersion.objects.create(
        version=version,
        percent=percent,
        effective_from=timezone.now() - timedelta(minutes=10 - version),
        approval_reference=f"TEST-{version}",
    )


@pytest.mark.django_db
def test_platform_fee_is_added_on_top_of_the_rental_and_not_the_deposit(rental_world):
    _fee_in_force(10)
    booking = _book_two_days(rental_world, _fee_asset(rental_world))
    rental_fee = 100_000 * 2
    deposit = 50_000
    assert booking.price_paise == rental_fee
    assert booking.platform_fee_percent == 10
    assert booking.platform_fee_paise == 20_000
    attempt = booking.deposit.payment_attempt
    assert attempt is not None
    assert attempt.amount_paise == rental_fee + 20_000 + deposit


@pytest.mark.django_db
def test_missing_platform_fee_leaves_the_charge_unchanged(rental_world):
    booking = _book_two_days(rental_world, _fee_asset(rental_world))
    assert booking.platform_fee_percent == 0
    assert booking.platform_fee_paise == 0
    attempt = booking.deposit.payment_attempt
    assert attempt is not None
    assert attempt.amount_paise == booking.price_paise + booking.deposit.amount_paise


@pytest.mark.django_db
def test_changing_the_platform_fee_does_not_rewrite_an_existing_booking(rental_world):
    _fee_in_force(10)
    booking = _book_two_days(rental_world, _fee_asset(rental_world))
    _fee_in_force(25, version=2)
    booking.refresh_from_db()
    assert booking.platform_fee_percent == 10
    assert booking.platform_fee_paise == 20_000
    attempt = initiate_rental_booking_payment(booking=booking)
    assert attempt.amount_paise == booking.price_paise + booking.platform_fee_paise + 50_000


@pytest.mark.django_db
def test_operations_versions_the_platform_fee_with_an_approval_reference():
    """The fee was one overwritten number: no history, no approval, no way to schedule it."""
    role, _created = Role.objects.get_or_create(
        code="operations",
        defaults={"name": "Operations", "is_system": True},
    )
    ops = User.objects.create(phone_number="+919800000099", full_name="Ops Fee")
    UserRole.objects.create(user=ops, role=role)
    client = force_role_client(user=ops, role_code="operations")
    url = "/api/v1/ops/rentals/platform-fee"

    public = APIClient().get("/api/v1/rentals/platform-fee")
    assert public.status_code == status.HTTP_200_OK
    assert public.json()["percent"] == 0

    saved = client.post(url, {"percent": 10, "approval_reference": "FIN-14"}, format="json")
    assert saved.status_code == status.HTTP_201_CREATED
    body = saved.json()
    assert body["percent"] == 10
    assert body["current"]["version"] == 1
    assert body["current"]["approval_reference"] == "FIN-14"
    assert body["current"]["created_by_name"] == "Ops Fee"

    later = timezone.now() + timedelta(days=7)
    scheduled = client.post(
        url,
        {"percent": 12, "approval_reference": "FIN-15", "effective_from": later.isoformat()},
        format="json",
    ).json()
    # Scheduled, not in force: customers are still charged 10% until it starts.
    assert scheduled["percent"] == 10
    assert [v["percent"] for v in scheduled["upcoming"]] == [12]
    assert APIClient().get("/api/v1/rentals/platform-fee").json()["percent"] == 10

    for refused in (
        {"percent": 101, "approval_reference": "FIN-16"},
        {"percent": 11, "approval_reference": "  "},
        {"percent": 11, "approval_reference": "FIN-16"},  # not after the scheduled version
        {
            "percent": 11,
            "approval_reference": "FIN-16",
            "effective_from": (timezone.now() - timedelta(days=1)).isoformat(),
        },
    ):
        assert client.post(url, refused, format="json").status_code == status.HTTP_400_BAD_REQUEST
    assert RentalPlatformFeeVersion.objects.count() == 2


@pytest.mark.django_db
def test_a_scheduled_fee_can_be_withdrawn_but_one_in_force_cannot():
    role, _created = Role.objects.get_or_create(
        code="operations",
        defaults={"name": "Operations", "is_system": True},
    )
    ops = User.objects.create(phone_number="+919800000098", full_name="Ops Fee")
    UserRole.objects.create(user=ops, role=role)
    client = force_role_client(user=ops, role_code="operations")
    in_force = _fee_in_force(10)
    upcoming = RentalPlatformFeeVersion.objects.create(
        version=2,
        percent=12,
        effective_from=timezone.now() + timedelta(days=7),
        approval_reference="FIN-15",
    )

    refused = client.delete(f"/api/v1/ops/rentals/platform-fee/{in_force.id}")
    withdrawn = client.delete(f"/api/v1/ops/rentals/platform-fee/{upcoming.id}")

    assert refused.status_code == status.HTTP_400_BAD_REQUEST
    assert withdrawn.status_code == status.HTTP_200_OK
    assert withdrawn.json()["upcoming"] == []
    assert list(RentalPlatformFeeVersion.objects.values_list("version", flat=True)) == [1]


@pytest.mark.django_db
def test_the_fee_in_force_is_the_latest_version_that_has_started():
    _fee_in_force(10)
    RentalPlatformFeeVersion.objects.create(
        version=2,
        percent=12,
        effective_from=timezone.now() + timedelta(days=7),
        approval_reference="FIN-15",
    )

    assert current_platform_fee_percent() == 10
    assert current_platform_fee_percent(at=timezone.now() + timedelta(days=8)) == 12


@pytest.mark.django_db
def test_rental_search_needs_every_word_in_any_order_and_ignores_a_trailing_stop(rental_world):
    asset = auto_publish_asset(
        **PICKUP,
        partner=rental_world["partner"],
        variant_id=rental_world["variant"].id,
        title="Royal Enfield Bike",
        daily_rate_paise=100000,
        image_urls=["https://storage.vsolve.in/img1.jpg"],
    )
    RentalAsset.objects.filter(pk=asset.pk).update(location_text="Hanamkonda, Warangal")

    for query in ("Hanamkonda bike.", "bike in Hanamkonda", "Bike Hanamkonda", "bikes hanamkonda!"):
        assert public_assets(query=query).filter(id=asset.id).exists(), query

    assert not public_assets(query="bike in Hyderabad").filter(id=asset.id).exists()
    assert not public_assets(query="Hanamkonda helicopter").filter(id=asset.id).exists()
    # The owner's name is still one of the fields searched.
    assert public_assets(query="Rental Studio bike").filter(id=asset.id).exists()

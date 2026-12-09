"""Going online needs no area choice: the server records the session in the Partner's own area.

Offers reach a Partner from every area they hold, so the partner apps no longer show an area
picker. Older builds still send `service_area_id`, and pre-selected the first area on the whole
platform; that must not stop a Partner going online in their own area.
"""

import uuid
from decimal import Decimal
from http import HTTPStatus
from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from apps.identity.models import Role, User, UserRole
from apps.locations.models import ServiceArea
from apps.partners import services
from apps.partners.exceptions import PartnerEligibilityError
from apps.partners.models import (
    PartnerApplication,
    PartnerLocation,
    PartnerOnlineSession,
    PartnerProfile,
    PartnerServiceArea,
)
from apps.partners.serializers import PartnerProfileSerializer

pytestmark = pytest.mark.django_db

ONLINE_URL = "/api/v1/partner/presence/online/"
ELIGIBILITY = "apps.partners.services.presence._assert_operational_eligibility"


def _area(name: str, *, is_active: bool = True) -> ServiceArea:
    return ServiceArea.objects.create(
        slug=f"area-{uuid.uuid4().hex[:8]}",
        name=name,
        timezone="Asia/Kolkata",
        is_active=is_active,
    )


@pytest.fixture
def partner_user() -> User:
    user = User.objects.create_user(phone_number="+919876500042", full_name="Area Partner")
    role, _ = Role.objects.get_or_create(code="partner")
    UserRole.objects.create(user=user, role=role)
    return user


@pytest.fixture
def partner(partner_user: User) -> PartnerProfile:
    profile = PartnerProfile.objects.create(user=partner_user, display_name="Area Partner")
    PartnerApplication.objects.create(partner=profile, status=PartnerApplication.Status.APPROVED)
    return profile


def _hold(partner: PartnerProfile, area: ServiceArea, *, is_active: bool = True) -> None:
    PartnerServiceArea.objects.create(partner=partner, service_area=area, is_active=is_active)


def _go_online(user: User, service_area_id: uuid.UUID | None = None) -> PartnerOnlineSession:
    return services.go_online(
        user=user,
        service_area_id=service_area_id,
        latitude=Decimal("17.440000"),
        longitude=Decimal("78.380000"),
        accuracy_m=20,
        consent_version="v1",
    )


@patch(ELIGIBILITY)
def test_go_online_without_an_area_uses_the_partners_own_area(
    _eligibility: object, partner_user: User, partner: PartnerProfile
) -> None:
    kukatpally = _area("Hyderabad 500072 - Kukatpally")
    _hold(partner, kukatpally)

    session = _go_online(partner_user)

    assert session.service_area_id == kukatpally.id
    assert PartnerLocation.objects.get(partner=partner).service_area_id == kukatpally.id


@patch(ELIGIBILITY)
def test_an_area_the_partner_does_not_hold_is_replaced_not_refused(
    _eligibility: object, partner_user: User, partner: PartnerProfile
) -> None:
    """The bug: old builds sent the first area on the platform, which was not the Partner's."""

    someone_elses = _area("Chhindwara 480107 - Umaranala")
    own = _area("Hyderabad 500016 - Ameerpet")
    _hold(partner, own)

    session = _go_online(partner_user, someone_elses.id)

    assert session.service_area_id == own.id


@patch(ELIGIBILITY)
def test_one_of_the_partners_own_areas_is_kept_when_sent(
    _eligibility: object, partner_user: User, partner: PartnerProfile
) -> None:
    first = _area("Hyderabad 500013 - Amberpet")
    second = _area("Hyderabad 500034 - Banjara Hills")
    _hold(partner, first)
    _hold(partner, second)

    assert _go_online(partner_user, second.id).service_area_id == second.id
    assert _go_online(partner_user).service_area_id == first.id


@patch(ELIGIBILITY)
def test_a_partner_with_no_working_area_is_told_so(
    _eligibility: object, partner_user: User, partner: PartnerProfile
) -> None:
    _hold(partner, _area("Hyderabad 500038 - SR Nagar"), is_active=False)
    _hold(partner, _area("Hyderabad 500045 - Yousufguda", is_active=False))

    with pytest.raises(PartnerEligibilityError, match="working area"):
        _go_online(partner_user)


@patch(ELIGIBILITY)
def test_the_online_endpoint_accepts_a_request_without_an_area(
    _eligibility: object, partner_user: User, partner: PartnerProfile
) -> None:
    own = _area("Hyderabad 500032 - Gachibowli")
    _hold(partner, own)
    client = APIClient()
    client.force_authenticate(user=partner_user)

    response = client.post(
        ONLINE_URL,
        {
            "latitude": "17.440000",
            "longitude": "78.380000",
            "accuracy_m": 20,
            "consent_version": "v1",
        },
        format="json",
    )

    assert response.status_code == HTTPStatus.CREATED
    assert response.json()["service_area_id"] == str(own.id)


@pytest.mark.usefixtures("partner")
@patch(ELIGIBILITY)
def test_the_online_endpoint_refuses_a_partner_with_no_working_area(
    _eligibility: object, partner_user: User
) -> None:
    client = APIClient()
    client.force_authenticate(user=partner_user)

    response = client.post(
        ONLINE_URL,
        {
            "service_area_id": None,
            "latitude": "17.440000",
            "longitude": "78.380000",
            "accuracy_m": 20,
            "consent_version": "v1",
        },
        format="json",
    )

    assert response.status_code == HTTPStatus.FORBIDDEN
    assert response.json()["error"]["code"] == "partner_not_operationally_eligible"


def test_profile_working_areas_leave_out_switched_off_areas(partner: PartnerProfile) -> None:
    """The "Working in" line beside Go online lists exactly the areas going online counts."""

    _hold(partner, _area("Hyderabad 500072 - Kukatpally"))
    _hold(partner, _area("Hyderabad 500033 - Jubilee Hills", is_active=False))
    _hold(partner, _area("Hyderabad 500034 - Banjara Hills"), is_active=False)

    data = PartnerProfileSerializer(partner).data

    assert data["service_areas"] == ["Hyderabad 500072 - Kukatpally"]

from collections.abc import Iterator
from datetime import datetime, time, timedelta
from decimal import Decimal
from http import HTTPStatus
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.cache import cache
from django.utils import timezone

from apps.carts.availability import load_snapshot
from apps.locations.geocoding import GeocodingError
from apps.locations.models import (
    Address,
    PostalCode,
    ServiceArea,
    ServiceAreaPostalCode,
    ServiceAreaService,
)
from apps.partners.coverage import (
    _UNPLACED,
    _key,
    locate_postal_codes,
    nearby_areas,
    serves_area,
)
from apps.partners.dispatch import distance_to, in_range
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerAvailabilityRule,
    PartnerLocation,
    PartnerProfile,
    PartnerServiceArea,
)
from apps.partners.services.application import _set_radius_areas
from tests.helpers import force_role_client, grant_scheduled_consent
from tests.partners.conftest import PartnerSetup, application_payload

pytestmark = pytest.mark.django_db
PREVIEW = "/api/v1/partner/coverage-preview/"
DRAFT = "/api/v1/partner/application/"
BASE = {
    "base_latitude": "17.400000",
    "base_longitude": "78.300000",
    "base_postal_code": "500032",
    "travel_radius_km": 5,
}


@pytest.fixture(autouse=True)
def _fresh_pin_cache() -> Iterator[None]:
    """PIN points live in the shared test cache; no test may see another's lookups."""
    cache.clear()
    yield
    cache.clear()


def _link(area: ServiceArea, code: str) -> None:
    pin = PostalCode.objects.create(code=code, city="Hyderabad", state="Telangana")
    ServiceAreaPostalCode.objects.create(service_area=area, postal_code=pin)


def _register(setup: PartnerSetup) -> PartnerProfile:
    _link(setup.service_area, "500032")
    payload = application_payload(setup)
    del payload["service_area_ids"]
    with patch("apps.partners.coverage.reverse_geocode") as reverse:
        reverse.return_value.country_code = "IN"
        reverse.return_value.postal_code = "500032"
        response = setup.client.patch(DRAFT, {**payload, "work_base": BASE}, format="json")
    assert response.status_code == HTTPStatus.CREATED
    assert response.json()["base_postal_code"] == "500032"
    assert response.json()["service_area_ids"] == [str(setup.service_area.id)]
    return PartnerProfile.objects.get(user=setup.user)


def test_preview_changes_with_distance_and_rejects_a_false_pin(partner_setup: PartnerSetup) -> None:
    _link(partner_setup.service_area, "500032")
    neighbour = ServiceArea.objects.create(slug="east", name="East")
    _link(neighbour, "500033")
    cache.set(_key("500033"), (17.47, 78.3))
    with patch("apps.partners.coverage.reverse_geocode") as reverse:
        reverse.return_value.country_code = "IN"
        reverse.return_value.postal_code = "500032"
        small = partner_setup.client.post(PREVIEW, BASE, format="json")
        assert small.json() == {"areas": ["West Hyderabad"], "pending": False}
        large = {**BASE, "travel_radius_km": 10}
        assert partner_setup.client.post(PREVIEW, large, format="json").json()["areas"] == [
            "West Hyderabad",
            "East",
        ]
        neighbour.is_accepting_partners = False
        neighbour.save()
        assert partner_setup.client.post(PREVIEW, large, format="json").json() == small.json()
        reverse.return_value.postal_code = "500099"
        bad = partner_setup.client.post(PREVIEW, BASE, format="json")
        assert bad.status_code == HTTPStatus.BAD_REQUEST
    cache.delete(_key("500033"))
    assert not PartnerProfile.objects.filter(user=partner_setup.user).exists()


def test_new_area_uses_address_and_shared_calendar_until_ops_disables_it(
    partner_setup: PartnerSetup,
) -> None:
    partner = _register(partner_setup)
    PartnerApplication.objects.filter(partner=partner).update(
        status=PartnerApplication.Status.APPROVED
    )
    area = ServiceArea.objects.create(slug="east", name="East")
    _link(area, "500033")
    ServiceAreaService.objects.create(service_area=area, variant=partner_setup.variant)
    start = datetime(2027, 1, 3, 10, tzinfo=ZoneInfo(area.timezone))
    PartnerAvailabilityRule.objects.create(
        partner=partner,
        service_area=partner_setup.service_area,
        weekday=start.weekday(),
        starts_at=time(9),
        ends_at=time(18),
    )
    grant_scheduled_consent(partner)

    def capacity(lat: str) -> int:
        snapshot = load_snapshot(
            variant_ids=[partner_setup.variant.id],
            area=area,
            horizon_start=start,
            horizon_end=start + timedelta(hours=1),
            destination=Address(latitude=Decimal(lat), longitude=Decimal("78.300000")),
        )
        return snapshot.capacity(starts_at=start, duration_minutes=30)

    assert capacity("17.404") == 1
    assert capacity("17.500") == 0
    leave = PartnerAvailabilityException.objects.create(
        partner=partner,
        service_area=partner_setup.service_area,
        date=start.date(),
        is_available=False,
    )
    assert capacity("17.404") == 0
    leave.delete()
    PartnerServiceArea.objects.create(partner=partner, service_area=area, is_active=False)
    assert capacity("17.404") == 0


def test_instant_uses_the_fresh_position_even_when_the_base_is_far(
    partner_setup: PartnerSetup,
) -> None:
    partner = _register(partner_setup)
    PartnerLocation.objects.create(
        partner=partner,
        service_area=partner_setup.service_area,
        latitude=Decimal("17.502"),
        longitude=Decimal("78.300"),
        accuracy_m=20,
        captured_at=timezone.now(),
        consent_version="1",
    )
    destination = (Decimal("17.500"), Decimal("78.300"))
    assert not in_range(partner, distance_to(partner, destination))
    assert in_range(partner, distance_to(partner, destination, instant=True), instant=True)


def test_move_carries_the_calendar_once_and_preserves_disabled_areas(
    partner_setup: PartnerSetup,
) -> None:
    partner = _register(partner_setup)
    new = ServiceArea.objects.create(slug="east", name="East")
    PartnerAvailabilityRule.objects.create(
        partner=partner,
        service_area=partner_setup.service_area,
        weekday=6,
        starts_at=time(9),
        ends_at=time(18),
    )
    PartnerAvailabilityException.objects.create(
        partner=partner,
        service_area=partner_setup.service_area,
        date=timezone.localdate(),
        is_available=False,
    )
    _set_radius_areas(partner, [new])
    _set_radius_areas(partner, [new])
    assert (
        partner.availability_rules.filter(service_area=new, weekday=6, is_active=True).count() == 1
    )
    assert partner.availability_exceptions.filter(service_area=new, is_available=False).count() == 1
    assert serves_area(partner, partner_setup.service_area)
    PartnerServiceArea.objects.create(
        partner=partner, service_area=partner_setup.service_area, is_active=False
    )
    assert not serves_area(partner, partner_setup.service_area)


def test_legacy_area_selection_does_not_expand_without_consent(partner_setup: PartnerSetup) -> None:
    partner_setup.client.patch(DRAFT, application_payload(partner_setup), format="json")
    partner = PartnerProfile.objects.get(user=partner_setup.user)
    area = ServiceArea.objects.create(slug="east", name="East")
    assert not serves_area(partner, area)


def test_a_pin_the_geocoder_cannot_place_is_left_out_without_an_incomplete_preview(
    partner_setup: PartnerSetup,
) -> None:
    _link(partner_setup.service_area, "500032")
    far = ServiceArea.objects.create(slug="far", name="Far")
    _link(far, "500099")

    cache.set(_key("500099"), _UNPLACED, timeout=60)
    assert nearby_areas(BASE, partner=None) == ([partner_setup.service_area], False)

    # A failed lookup is different: it may be retried, so the preview says it is partial.
    cache.set(_key("500099"), False, timeout=60)
    assert nearby_areas(BASE, partner=None) == ([partner_setup.service_area], True)


def test_lookups_cache_no_match_as_unplaced_and_a_failure_briefly(
    partner_setup: PartnerSetup,
) -> None:
    del partner_setup
    pin = PostalCode.objects.create(code="500098", city="Hyderabad", state="Telangana")

    with patch("apps.partners.coverage.search_places", return_value=[]):
        locate_postal_codes([pin.code])
    assert cache.get(_key(pin.code)) == _UNPLACED

    cache.delete(_key(pin.code))
    with patch("apps.partners.coverage.search_places", side_effect=GeocodingError("down")):
        locate_postal_codes([pin.code])
    assert cache.get(_key(pin.code)) is False


def test_an_incomplete_preview_may_add_areas_but_never_removes_a_saved_one(
    partner_setup: PartnerSetup,
) -> None:
    partner = _register(partner_setup)
    kept = ServiceArea.objects.create(slug="kept", name="Kept")
    PartnerServiceArea.objects.create(partner=partner, service_area=kept)

    _set_radius_areas(partner, [partner_setup.service_area], retire=False)
    assert PartnerServiceArea.objects.filter(
        partner=partner, service_area=kept, is_active=True
    ).exists()

    _set_radius_areas(partner, [partner_setup.service_area])
    assert not PartnerServiceArea.objects.filter(partner=partner, service_area=kept).exists()


def test_moving_the_base_while_a_lookup_fails_keeps_saved_areas(
    partner_setup: PartnerSetup,
) -> None:
    partner = _register(partner_setup)
    PartnerApplication.objects.filter(partner=partner).update(
        status=PartnerApplication.Status.APPROVED
    )
    kept = ServiceArea.objects.create(slug="kept", name="Kept")
    _link(kept, "500050")
    PartnerServiceArea.objects.create(partner=partner, service_area=kept)
    cache.set(_key("500050"), False, timeout=60)

    with patch("apps.partners.coverage.reverse_geocode") as reverse:
        reverse.return_value.country_code = "IN"
        reverse.return_value.postal_code = "500032"
        response = force_role_client(user=partner_setup.user, role_code="partner").patch(
            "/api/v1/partner/me/", {"work_base": {**BASE, "travel_radius_km": 10}}, format="json"
        )

    assert response.status_code == HTTPStatus.OK
    assert response.json()["travel_radius_km"] == 10
    assert PartnerServiceArea.objects.filter(
        partner=partner, service_area=kept, is_active=True
    ).exists()

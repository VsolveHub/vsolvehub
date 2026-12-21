"""A Partner adds a PIN code themselves (contract 1.162.0, `services.area_pins`).

Open areas are added at once with the hours the Partner already keeps; anything else is saved to
the request queue Operations already work, or answered with what stands in the way. Answers that
save nothing are asked again with `move_base` or `weekly_hours`.
"""

from collections.abc import Iterator
from datetime import time
from decimal import Decimal
from http import HTTPStatus
from types import SimpleNamespace
from typing import Any
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.locations.geocoding import GeocodingError
from apps.locations.models import PostalCode, ServiceArea, ServiceAreaPostalCode, ServiceAreaService
from apps.partners.coverage import _key
from apps.partners.models import (
    PartnerApplication,
    PartnerAreaRequest,
    PartnerAvailabilityRule,
    PartnerProfile,
    PartnerServiceArea,
)
from apps.partners.serializers import PartnerApplicationSerializer
from tests.helpers import force_role_client
from tests.partners.conftest import PartnerSetup, application_payload

pytestmark = pytest.mark.django_db
PINS = "/api/v1/partner/area-pins/"
DRAFT = "/api/v1/partner/application/"
HOME = (17.4, 78.3)
NEAR = (17.42, 78.3)  # about 2 km from home
FAR = (17.6, 78.3)  # about 22 km from home
NOTIFY = "apps.partners.services.operations_areas._notify_application_event"


class FakeMap:
    """Search and reverse lookups over a few known PIN points, like the real geocoder."""

    def __init__(self) -> None:
        self.points: dict[str, tuple[float, float]] = {"500032": HOME}
        self.down = False

    def search_places(self, *, query: str) -> list[SimpleNamespace]:
        if self.down:
            raise GeocodingError("map down")
        pin = query[:6]
        point = self.points.get(pin)
        if point is None:
            return []
        return [
            SimpleNamespace(
                label=f"Somewhere, Hyderabad {pin}", latitude=point[0], longitude=point[1]
            )
        ]

    def reverse_geocode(self, *, latitude: Decimal, longitude: Decimal) -> SimpleNamespace:
        if self.down:
            raise GeocodingError("map down")
        for pin, (lat, lon) in self.points.items():
            if abs(float(latitude) - lat) < 0.01 and abs(float(longitude) - lon) < 0.01:
                return SimpleNamespace(country_code="IN", postal_code=pin)
        return SimpleNamespace(country_code="IN", postal_code="")


@pytest.fixture
def fake_map() -> Iterator[FakeMap]:
    cache.clear()
    found = FakeMap()
    with (
        patch("apps.partners.services.area_pins.search_places", found.search_places),
        patch("apps.partners.services.area_pins.reverse_geocode", found.reverse_geocode),
        patch("apps.partners.coverage.search_places", found.search_places),
        patch("apps.partners.coverage.reverse_geocode", found.reverse_geocode),
    ):
        yield found
    cache.clear()


def _area(
    setup: PartnerSetup,
    fake_map: FakeMap,
    *,
    name: str,
    pin: str,
    point: tuple[float, float],
    offers_work: bool = True,
    accepting: bool = True,
) -> ServiceArea:
    area = ServiceArea.objects.create(
        slug=name.lower().replace(" ", "-"), name=name, is_accepting_partners=accepting
    )
    code = PostalCode.objects.create(code=pin, city="Hyderabad", state="Telangana")
    ServiceAreaPostalCode.objects.create(service_area=area, postal_code=code)
    if offers_work:
        ServiceAreaService.objects.create(service_area=area, variant=setup.variant)
    fake_map.points[pin] = point
    cache.set(_key(pin), point)
    return area


def _approved(setup: PartnerSetup, fake_map: FakeMap, *, hours: bool = True) -> PartnerProfile:
    """Registered from 500032 with a 5 km distance, approved, Mon-Sat 9 to 6 in their one area."""
    home = PostalCode.objects.create(code="500032", city="Hyderabad", state="Telangana")
    ServiceAreaPostalCode.objects.create(service_area=setup.service_area, postal_code=home)
    cache.set(_key("500032"), HOME)
    payload = application_payload(setup)
    del payload["service_area_ids"]
    base = {
        "base_latitude": "17.400000",
        "base_longitude": "78.300000",
        "base_postal_code": "500032",
        "travel_radius_km": 5,
    }
    assert fake_map.points["500032"] == HOME
    response = setup.client.patch(DRAFT, {**payload, "work_base": base}, format="json")
    assert response.status_code == HTTPStatus.CREATED
    partner = PartnerProfile.objects.get(user=setup.user)
    PartnerApplication.objects.filter(partner=partner).update(
        status=PartnerApplication.Status.APPROVED
    )
    if hours:
        PartnerAvailabilityRule.objects.bulk_create(
            PartnerAvailabilityRule(
                partner=partner,
                service_area=setup.service_area,
                weekday=day,
                starts_at=time(9),
                ends_at=time(18),
            )
            for day in range(6)
        )
    return partner


def _client(setup: PartnerSetup) -> APIClient:
    return force_role_client(user=setup.user, role_code="partner")


def _add(client: APIClient, pin: str, **extra: Any) -> Any:
    response = client.post(PINS, {"postal_code": pin, **extra}, format="json")
    assert response.status_code == HTTPStatus.OK, response.content
    return response.json()


def _week(partner: PartnerProfile, area: ServiceArea) -> list[tuple[int, time, time]]:
    return sorted(
        PartnerAvailabilityRule.objects.filter(
            partner=partner, service_area=area, is_active=True
        ).values_list("weekday", "starts_at", "ends_at")
    )


def test_an_open_area_is_added_at_once_with_the_usual_hours(
    partner_setup: PartnerSetup, fake_map: FakeMap
) -> None:
    partner = _approved(partner_setup, fake_map)
    east = _area(partner_setup, fake_map, name="East", pin="500033", point=NEAR)
    client = _client(partner_setup)

    with patch(NOTIFY) as notify:
        result = _add(client, "500033")

    assert result["outcome"] == "ADDED"
    assert result["area_name"] == "East"
    assert result["place"] == "Hyderabad"
    notify.assert_not_called()
    link = PartnerServiceArea.objects.get(partner=partner, service_area=east)
    assert link.is_active
    assert link.added_by_partner_at is not None
    assert _week(partner, east) == _week(partner, partner_setup.service_area)

    listed = client.get(PINS).json()
    assert [row["name"] for row in listed["areas"]] == ["East", "West Hyderabad"]
    assert listed["requests"] == []
    assert listed["max_requests"] == 5

    details = {
        row["name"]: row["added_by_partner_at"]
        for row in PartnerApplicationSerializer.get_area_details(partner.application)
    }
    assert details["East"] is not None
    assert details["West Hyderabad"] is None

    again = _add(client, "500033")
    assert again["outcome"] == "ALREADY_YOURS"
    assert _add(client, "500032")["area_name"] == "West Hyderabad"


def test_a_pin_no_open_area_covers_waits_for_operations_once(
    partner_setup: PartnerSetup, fake_map: FakeMap
) -> None:
    _approved(partner_setup, fake_map)
    _area(partner_setup, fake_map, name="Full", pin="500044", point=NEAR, accepting=False)
    client = _client(partner_setup)

    assert _add(client, "500099")["outcome"] == "REQUESTED"
    assert _add(client, "500099")["outcome"] == "REQUESTED"
    assert _add(client, "500044")["outcome"] == "AREA_FULL"
    assert PartnerAreaRequest.objects.filter(postal_code="500099").count() == 1

    waiting = {row["postal_code"]: row["status"] for row in client.get(PINS).json()["requests"]}
    assert waiting == {"500099": "WAITING", "500044": "AREA_FULL"}

    assert client.delete(f"{PINS}requests/500099/").status_code == HTTPStatus.NO_CONTENT
    gone = client.delete(f"{PINS}requests/500099/")
    assert gone.status_code == HTTPStatus.NOT_FOUND
    assert gone.json()["error"]["code"] == "area_request_not_found"


def test_at_most_five_pins_wait(partner_setup: PartnerSetup, fake_map: FakeMap) -> None:
    _approved(partner_setup, fake_map)
    client = _client(partner_setup)
    for pin in ("500101", "500102", "500103", "500104", "500105"):
        assert _add(client, pin)["outcome"] == "REQUESTED"

    sixth = client.post(PINS, {"postal_code": "500106"}, format="json")

    assert sixth.status_code == HTTPStatus.CONFLICT
    assert sixth.json()["error"]["code"] == "partner_area_requests_limit"
    assert _add(client, "500101")["outcome"] == "REQUESTED"


def test_what_operations_decided_is_never_undone_from_the_app(
    partner_setup: PartnerSetup, fake_map: FakeMap
) -> None:
    partner = _approved(partner_setup, fake_map)
    excluded = _area(partner_setup, fake_map, name="Excluded", pin="500033", point=NEAR)
    PartnerServiceArea.objects.create(partner=partner, service_area=excluded, is_active=False)
    other_work = _area(
        partner_setup, fake_map, name="Other work", pin="500034", point=NEAR, offers_work=False
    )
    PartnerAreaRequest.objects.create(
        application=partner.application, postal_code="500077", dismissed_at=timezone.now()
    )
    client = _client(partner_setup)

    assert _add(client, "500033")["outcome"] == "NOT_ALLOWED"
    assert _add(client, "500034")["outcome"] == "NOT_ALLOWED"
    assert _add(client, "500077")["outcome"] == "NOT_ALLOWED"

    assert not PartnerServiceArea.objects.get(partner=partner, service_area=excluded).is_active
    assert not PartnerServiceArea.objects.filter(partner=partner, service_area=other_work).exists()
    assert client.delete(f"{PINS}requests/500077/").status_code == HTTPStatus.NOT_FOUND


def test_a_partner_with_no_hours_confirms_a_week_first(
    partner_setup: PartnerSetup, fake_map: FakeMap
) -> None:
    partner = _approved(partner_setup, fake_map, hours=False)
    east = _area(partner_setup, fake_map, name="East", pin="500033", point=NEAR)
    client = _client(partner_setup)

    assert _add(client, "500033")["outcome"] == "HOURS_NEEDED"
    assert not PartnerServiceArea.objects.filter(partner=partner, service_area=east).exists()

    week = [{"weekday": day, "starts_at": "09:00", "ends_at": "18:00"} for day in range(6)]
    assert _add(client, "500033", weekly_hours=week)["outcome"] == "ADDED"

    assert _week(partner, east) == [(day, time(9), time(18)) for day in range(6)]
    twice = client.post(
        PINS, {"postal_code": "500033", "weekly_hours": [week[0], week[0]]}, format="json"
    )
    assert twice.status_code == HTTPStatus.BAD_REQUEST


def test_a_far_pin_moves_the_starting_point_only_when_the_partner_says_so(
    partner_setup: PartnerSetup, fake_map: FakeMap
) -> None:
    partner = _approved(partner_setup, fake_map)
    north = _area(partner_setup, fake_map, name="North", pin="500090", point=FAR)
    client = _client(partner_setup)

    asked = _add(client, "500090")

    assert asked["outcome"] == "MOVE_NEEDED"
    assert asked["distance_km"] == 22
    assert asked["base_postal_code"] == "500032"
    assert asked["leaving_area_names"] == ["West Hyderabad"]
    assert not PartnerServiceArea.objects.filter(partner=partner, service_area=north).exists()

    here = {"latitude": "17.601000", "longitude": "78.301000"}
    assert _add(client, "500090", move_base=True, **here)["outcome"] == "ADDED"

    partner.refresh_from_db()
    assert partner.base_postal_code == "500090"
    assert partner.base_latitude == Decimal("17.601000")
    link = PartnerServiceArea.objects.get(partner=partner, service_area=north, is_active=True)
    assert link.added_by_partner_at is not None
    assert not PartnerServiceArea.objects.filter(
        partner=partner, service_area=partner_setup.service_area, is_active=True
    ).exists()
    assert _week(partner, north) == [(day, time(9), time(18)) for day in range(6)]


def test_a_pin_the_map_cannot_check_is_a_retryable_error(
    partner_setup: PartnerSetup, fake_map: FakeMap
) -> None:
    _approved(partner_setup, fake_map)
    _area(partner_setup, fake_map, name="North", pin="500090", point=FAR)
    client = _client(partner_setup)
    fake_map.down = True

    response = client.post(PINS, {"postal_code": "500090"}, format="json")

    assert response.status_code == HTTPStatus.SERVICE_UNAVAILABLE
    assert response.json()["error"]["code"] == "postal_code_not_located"


def test_only_an_approved_service_partner_adds_pins(
    partner_setup: PartnerSetup, fake_map: FakeMap
) -> None:
    partner = _approved(partner_setup, fake_map)
    PartnerApplication.objects.filter(partner=partner).update(
        status=PartnerApplication.Status.SUBMITTED
    )
    client = _client(partner_setup)

    for response in (client.get(PINS), client.post(PINS, {"postal_code": "500033"}, format="json")):
        assert response.status_code == HTTPStatus.CONFLICT
        assert response.json()["error"]["code"] == "partner_not_approved"
    bad = client.post(PINS, {"postal_code": "05003"}, format="json")
    assert bad.status_code == HTTPStatus.BAD_REQUEST

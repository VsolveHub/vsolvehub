"""`set_partner_work_base`: the launch-day command for the partner who joined before distances.

Preview by default, the same domain rules as the app, days off kept, reservations untouched, and
never the partner's agreement to scheduled auto-assignment, which only the partner can give.
"""

from collections.abc import Iterator
from datetime import timedelta
from io import StringIO
from itertools import chain, repeat
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from apps.partners.dispatch import SCHEDULED_CONSENT_PURPOSE
from apps.partners.management.commands.set_partner_work_base import Command
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerConsent,
    PartnerProfile,
)
from tests.partners.conftest import PartnerSetup
from tests.partners.test_radius_coverage import _register

pytestmark = pytest.mark.django_db

PHONE = "+919876543210"  # `partner_setup`'s partner
MOVE = ("--latitude", "17.401000", "--longitude", "78.301000", "--pin", "500032")
WEEK = ("--days", "0,1,2,3,4,5", "--starts", "09:00", "--ends", "18:00")


@pytest.fixture(autouse=True)
def _fresh_pin_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


def _approved(setup: PartnerSetup) -> PartnerProfile:
    partner = _register(setup)
    PartnerApplication.objects.filter(partner=partner).update(
        status=PartnerApplication.Status.APPROVED
    )
    return partner


def _run(*args: str) -> str:
    out = StringIO()
    with (
        patch("apps.partners.coverage.reverse_geocode") as reverse,
        patch("apps.partners.coverage.search_places", return_value=[]),
    ):
        reverse.return_value.country_code = "IN"
        reverse.return_value.postal_code = "500032"
        call_command("set_partner_work_base", "--partner-phone", PHONE, *args, stdout=out)
    return out.getvalue()


def test_preview_saves_nothing(partner_setup: PartnerSetup) -> None:
    partner = _approved(partner_setup)

    output = _run(*MOVE, "--radius-km", "10", *WEEK)

    assert "Preview only" in output
    assert "NO (partner must agree in the app)" in output
    partner.refresh_from_db()
    assert partner.travel_radius_km == 5
    assert not partner.availability_rules.exists()


def test_apply_sets_base_distance_and_hours_and_keeps_days_off(partner_setup: PartnerSetup) -> None:
    partner = _approved(partner_setup)
    day_off = timezone.localdate() + timedelta(days=3)
    PartnerAvailabilityException.objects.create(
        partner=partner, service_area=partner_setup.service_area, date=day_off, is_available=False
    )

    output = _run(*MOVE, "--radius-km", "10", *WEEK, "--apply")

    assert "Saved." in output
    partner.refresh_from_db()
    assert partner.travel_radius_km == 10
    assert str(partner.base_latitude) == "17.401000"
    assert partner.base_postal_code == "500032"
    weekdays = partner.availability_rules.filter(
        service_area=partner_setup.service_area, is_active=True
    ).values_list("weekday", flat=True)
    assert sorted(weekdays) == [0, 1, 2, 3, 4, 5]
    assert partner.availability_exceptions.filter(date=day_off, is_available=False).exists()
    # The command never agrees on the partner's behalf.
    assert not PartnerConsent.objects.filter(
        partner=partner, purpose=SCHEDULED_CONSENT_PURPOSE
    ).exists()


def test_instant_only_needs_no_hours(partner_setup: PartnerSetup) -> None:
    partner = _approved(partner_setup)

    _run(*MOVE, "--radius-km", "5", "--instant-only", "--apply")

    partner.refresh_from_db()
    assert partner.instant_only
    assert not partner.availability_rules.exists()


def test_a_reservation_change_during_the_run_aborts_and_saves_nothing(
    partner_setup: PartnerSetup,
) -> None:
    partner = _approved(partner_setup)
    # Before (described and held), then a different set once the change has run.
    readings = chain([set(), set()], repeat({("changed",)}))

    with (
        patch.object(Command, "_live_reservations", side_effect=readings),
        pytest.raises(CommandError, match="Live reservations changed"),
    ):
        _run(*MOVE, "--radius-km", "10", *WEEK, "--apply")

    partner.refresh_from_db()
    assert partner.travel_radius_km == 5
    assert not partner.availability_rules.exists()


def test_only_an_approved_service_partner_is_changed(partner_setup: PartnerSetup) -> None:
    _register(partner_setup)

    with pytest.raises(CommandError, match="approved service partner"):
        _run(*MOVE, "--radius-km", "10", "--apply")


def test_hours_need_days_and_both_times(partner_setup: PartnerSetup) -> None:
    _approved(partner_setup)

    with pytest.raises(CommandError, match="--starts and --ends"):
        _run(*MOVE, "--radius-km", "10", "--days", "0,1")
    with pytest.raises(CommandError, match="0 \\(Monday\\) to 6"):
        _run(*MOVE, "--radius-km", "10", "--days", "0,7", "--starts", "09:00", "--ends", "18:00")

"""Who self-drive is open to (`SELF_DRIVE_ACCESS`), and vehicles staying out of tool rentals."""

from typing import Any

import pytest
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.catalog.models import A7VariantConfiguration
from apps.catalog.selectors import public_categories
from apps.rental.services import RentalStateError, create_asset, get_rental_taxonomy
from apps.rental.vehicles.access import (
    require_self_drive_open,
    self_drive_access_settings,
    self_drive_open_to,
)
from apps.rental.vehicles.exceptions import SelfDriveNotOpenError
from apps.rental.vehicles.kinds import CATEGORY_SLUG, VehicleKind, variant_for
from tests.rental.conftest import role_client

pytestmark = pytest.mark.django_db

ACCESS = "/api/v1/rentals/vehicles/access"


def only_testers(settings: SettingsWrapper, *phones: str) -> None:
    settings.SELF_DRIVE_ACCESS = "testers"
    settings.SELF_DRIVE_TESTER_PHONES = list(phones)


def test_off_is_closed_to_everyone(settings: SettingsWrapper, rental_world: Any) -> None:
    settings.SELF_DRIVE_ACCESS = "off"
    settings.SELF_DRIVE_TESTER_PHONES = [rental_world["customer"].phone_number]

    assert APIClient().get(ACCESS).json() == {"open": False}
    assert role_client(rental_world["customer"], "customer").get(ACCESS).json() == {"open": False}
    with pytest.raises(SelfDriveNotOpenError):
        require_self_drive_open(rental_world["customer"])


def test_testers_opens_it_to_the_listed_numbers_only(
    settings: SettingsWrapper, rental_world: Any
) -> None:
    national = rental_world["customer"].phone_number.removeprefix("+91")
    only_testers(settings, f"{national[:5]} {national[5:]}")

    assert self_drive_open_to(rental_world["customer"]) is True
    assert self_drive_open_to(rental_world["owner"]) is False
    assert APIClient().get(ACCESS).json() == {"open": False}


def test_everyone_opens_it_to_signed_out_visitors_too(settings: SettingsWrapper) -> None:
    settings.SELF_DRIVE_ACCESS = "everyone"

    assert APIClient().get(ACCESS).json() == {"open": True}


def test_a_misspelt_mode_or_number_stops_the_deploy_check(settings: SettingsWrapper) -> None:
    settings.SELF_DRIVE_ACCESS = "tester"
    settings.SELF_DRIVE_TESTER_PHONES = ["12"]

    assert [error.id for error in self_drive_access_settings()] == ["rental.E001", "rental.E002"]

    only_testers(settings, "+91 98765 43210")
    assert self_drive_access_settings() == []


def test_vehicle_kinds_are_invisible_to_the_catalogue_and_the_tools_form(rental_world: Any) -> None:
    assert rental_world
    variants = [variant_for(kind) for kind in VehicleKind.values]

    assert CATEGORY_SLUG not in {category.slug for category in public_categories()}
    taxonomy_ids = {
        variant["id"]
        for sub in get_rental_taxonomy()
        for service in sub["services"]
        for variant in service["variants"]
    }
    assert taxonomy_ids.isdisjoint({variant.id for variant in variants})
    assert not any(variant.is_active for variant in variants)
    assert not A7VariantConfiguration.objects.filter(variant__in=variants).exists()


def test_a_vehicle_cannot_be_listed_through_the_tools_form(rental_world: Any) -> None:
    with pytest.raises(RentalStateError, match="not open yet"):
        create_asset(
            partner=rental_world["partner"],
            variant_id=variant_for(VehicleKind.CAR).id,
            title="Hyundai Creta",
            daily_rate_paise=250_000,
        )

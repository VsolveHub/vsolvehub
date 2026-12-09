"""Who Rides is open to (`RIDES_ACCESS`, contract 1.135.0): off, testers, everyone.

Rides ships in `main` before its launch. Until then only listed testers may see it, book, apply
as a captain, buy a pass or go on duty; everyone else sees exactly what they saw before Rides.
"""

import uuid
from typing import Any

import pytest
from pytest_django.fixtures import SettingsWrapper
from rest_framework.test import APIClient

from apps.partners.exceptions import RidesTrackNotOpenError
from apps.partners.models import PartnerApplication, PartnerProfile
from apps.partners.services import submit_partner_application
from apps.rides import services
from apps.rides.access import rides_access_settings, rides_open_to
from tests.rides.helpers import (
    _consents,
    customer_client,
    make_user,
    ready_captain,
    start_application,
)
from tests.rides.parcel_world import AVAILABILITY, QUOTES, RIDES, make_card, pickup_in, served_area

pytestmark = pytest.mark.django_db

ACCESS = "/api/v1/rides/access/"
CAPTAIN = "/api/v1/partner/rides"
APPLICATION = "/api/v1/partner/application/"


@pytest.fixture(autouse=True)
def _fake_routing(settings: SettingsWrapper) -> None:
    settings.RIDES_ROUTING_PROVIDER = "fake"


def only_testers(settings: SettingsWrapper, *phones: str) -> None:
    settings.RIDES_ACCESS = "testers"
    settings.RIDES_TESTER_PHONES = list(phones)


def error_code(response: Any) -> tuple[int, str]:
    return response.status_code, str(response.json()["error"]["code"])


class TestTheAnswer:
    def test_off_is_closed_to_everyone(self, settings: SettingsWrapper) -> None:
        settings.RIDES_ACCESS = "off"

        assert customer_client(make_user()).get(ACCESS).json() == {"open": False}
        assert APIClient().get(ACCESS).json() == {"open": False}

    def test_testers_opens_it_to_the_listed_numbers_only(self, settings: SettingsWrapper) -> None:
        tester, other = make_user("Tester"), make_user("Other")
        only_testers(settings, tester.phone_number)

        assert customer_client(tester).get(ACCESS).json() == {"open": True}
        assert customer_client(other).get(ACCESS).json() == {"open": False}
        assert APIClient().get(ACCESS).json() == {"open": False}

    def test_everyone_opens_it_to_signed_out_visitors_too(self, settings: SettingsWrapper) -> None:
        settings.RIDES_ACCESS = "everyone"

        assert APIClient().get(ACCESS).json() == {"open": True}

    def test_a_tester_number_matches_however_it_is_written(self, settings: SettingsWrapper) -> None:
        user = make_user()
        national = user.phone_number.removeprefix("+91")
        only_testers(settings, f"{national[:5]} {national[5:]}")

        assert rides_open_to(user) is True


class TestAvailability:
    def test_empty_for_anyone_rides_is_not_open_to(
        self, settings: SettingsWrapper, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        area = served_area()
        make_card(area, "BIKE")
        pickup_in(monkeypatch)
        tester, other = make_user("Tester"), make_user("Other")
        only_testers(settings, tester.phone_number)

        closed = customer_client(other).get(AVAILABILITY).json()
        signed_out = APIClient().get(AVAILABILITY).json()
        opened = customer_client(tester).get(AVAILABILITY).json()

        for body in (closed, signed_out):
            assert (body["vehicle_types"], body["parcel"], body["rental"], body["outstation"]) == (
                [],
                [],
                [],
                [],
            )
        assert opened["vehicle_types"] == ["BIKE"]

    def test_a_closed_answer_spends_no_geocoding_call(
        self, settings: SettingsWrapper, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        settings.RIDES_ACCESS = "off"

        def geocoded(**_kwargs: Any) -> None:
            raise AssertionError("a closed availability must not geocode")

        monkeypatch.setattr(services, "reverse_geocode", geocoded)

        assert APIClient().get(AVAILABILITY).status_code == 200


class TestCommandsAreRefused:
    @pytest.mark.parametrize("path", [QUOTES, RIDES])
    def test_a_customer_cannot_ask_for_fares_or_book(
        self, settings: SettingsWrapper, path: str
    ) -> None:
        only_testers(settings)

        response = customer_client(make_user()).post(
            path, {}, format="json", HTTP_IDEMPOTENCY_KEY="k-1"
        )

        assert error_code(response) == (403, "rides_not_open")

    @pytest.mark.parametrize("path", ["/passes/", "/duty/start/"])
    def test_a_captain_cannot_buy_a_pass_or_go_on_duty(
        self, settings: SettingsWrapper, path: str
    ) -> None:
        _, client = ready_captain()
        settings.RIDES_ACCESS = "off"

        response = client.post(
            f"{CAPTAIN}{path}",
            {"plan_id": str(uuid.uuid4())},
            format="json",
            HTTP_IDEMPOTENCY_KEY="k-1",
        )

        assert error_code(response) == (403, "rides_not_open")

    def test_a_listed_tester_is_not_refused(self, settings: SettingsWrapper) -> None:
        tester = make_user("Tester")
        only_testers(settings, tester.phone_number)

        response = customer_client(tester).post(QUOTES, {}, format="json")

        assert response.status_code == 400  # past the switch, stopped by the empty body


class TestCaptainApplications:
    def test_only_a_tester_can_choose_the_captain_track(self, settings: SettingsWrapper) -> None:
        tester, other = make_user("Tester"), make_user("Other")
        only_testers(settings, tester.phone_number)

        with pytest.raises(RidesTrackNotOpenError):
            start_application(other)

        assert start_application(tester).track == PartnerApplication.Track.RIDE_CAPTAIN

    def test_refused_through_the_api_with_nothing_left_behind(
        self, settings: SettingsWrapper
    ) -> None:
        user = make_user()
        settings.RIDES_ACCESS = "off"
        applicant = APIClient()  # signed in, not a partner yet
        applicant.force_authenticate(user=user)

        response = applicant.patch(
            APPLICATION,
            {
                "display_name": "Ravi",
                "consents": _consents(),
                "track": PartnerApplication.Track.RIDE_CAPTAIN,
            },
            format="json",
        )

        assert error_code(response) == (403, "rides_not_open")
        assert not PartnerProfile.objects.filter(user=user).exists()

    def test_a_captain_draft_cannot_be_sent_once_rides_is_closed_to_them(
        self, settings: SettingsWrapper
    ) -> None:
        user = make_user()
        application = start_application(user)
        settings.RIDES_ACCESS = "off"

        with pytest.raises(RidesTrackNotOpenError):
            submit_partner_application(user=user, expected_version=application.version)

    def test_other_tracks_do_not_depend_on_rides(self, settings: SettingsWrapper) -> None:
        settings.RIDES_ACCESS = "off"

        application = start_application(make_user(), track=PartnerApplication.Track.STAY_HOST)

        assert application.track == PartnerApplication.Track.STAY_HOST


class TestTheDeployCheck:
    def test_stops_on_a_misspelt_mode_and_a_number_that_is_not_one(
        self, settings: SettingsWrapper
    ) -> None:
        settings.RIDES_ACCESS = "tester"
        settings.RIDES_TESTER_PHONES = ["12"]

        assert [message.id for message in rides_access_settings()] == ["rides.E001", "rides.E002"]

    def test_quiet_when_the_settings_are_right(self, settings: SettingsWrapper) -> None:
        settings.RIDES_ACCESS = "testers"
        settings.RIDES_TESTER_PHONES = ["+91 98765 43210"]

        assert rides_access_settings() == []

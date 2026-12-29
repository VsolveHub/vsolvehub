"""Job alerts: set up once with a real test alert, then judged by the rings the phone reports.

The owner's decision (2 December 2026): ask during registration, not on every go-online. The
server's half is here: the test alert goes out exactly like a job offer, "I heard it" confirms the
setup, and only a phone that reports rings is ever judged on missing them.
"""

from collections.abc import Iterator
from datetime import timedelta
from http import HTTPStatus
from typing import Any
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from freezegun import freeze_time
from rest_framework.test import APIClient

from apps.assignments.models import PartnerOffer
from apps.identity.models import Role, User, UserRole
from apps.mobile.job_alerts import (
    JOB_ALERT_TEST_PURPOSE,
    MISSED_RINGS_BEFORE_RECHECK,
    job_alert_health,
    missed_in_a_row,
)
from apps.mobile.models import PartnerJobAlertSetup
from apps.partners.models import PartnerProfile
from tests.assignments.same_day_offers import FROZEN_NOW, online_partner, same_day_offer
from tests.fulfilment.conftest import create_booked_group
from tests.helpers import force_role_client

pytestmark = pytest.mark.django_db(transaction=True)

SEND = "apps.notifications.onesignal.send_push_to_external_ids"
BASE = "/api/v1/mobile/partner/job-alerts/"


@pytest.fixture(autouse=True)
def onesignal_partner_app() -> Iterator[None]:
    cache.clear()
    with override_settings(
        ONESIGNAL_PARTNER_APP_ID="partner-app",
        ONESIGNAL_PARTNER_REST_API_KEY="partner-key",
        ONESIGNAL_PARTNER_OFFER_CHANNEL_ID="offers-channel",
    ):
        yield


def _client_for(user: User) -> APIClient:
    role, _created = Role.objects.get_or_create(code="partner", defaults={"name": "Partner"})
    UserRole.objects.get_or_create(user=user, role=role, revoked_at=None)
    return force_role_client(user=user, role_code="partner")


def _partner(phone: str = "+919800001001") -> tuple[PartnerProfile, APIClient]:
    user = User.objects.create_user(phone_number=phone)
    profile = PartnerProfile.objects.create(user=user, display_name="Ravi")
    return profile, _client_for(user)


def _sent(**_kwargs: Any) -> dict[str, Any]:
    return {
        "success": True,
        "notification_id": "os-test-1",
        "errors": [],
        "raw_response": {},
        "http_status": 200,
    }


def test_a_partner_who_never_set_up_alerts_is_asked_to() -> None:
    _profile, client = _partner()

    response = client.get(BASE)

    assert response.status_code == HTTPStatus.OK
    assert response.json() == {
        "confirmed_at": None,
        "native_alerts": False,
        "missed_in_a_row": 0,
        "needs_setup": True,
    }


def test_the_test_alert_rings_like_a_job_offer() -> None:
    profile, client = _partner()

    with patch(SEND, side_effect=_sent) as send:
        response = client.post(f"{BASE}test/")

    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"sent": True, "failure_code": None}
    kwargs = send.call_args.kwargs
    assert kwargs["external_ids"] == [str(profile.user_id)]
    assert kwargs["app_id"] == "partner-app"
    # The same loud channel and priority as a real offer, or the test proves nothing.
    assert kwargs["android_channel_id"] == "offers-channel"
    assert kwargs["ios_sound"] == "booking_alert.wav"
    assert kwargs["priority"] == 10
    assert kwargs["data"]["purpose"] == JOB_ALERT_TEST_PURPOSE


def test_a_second_test_alert_inside_the_cooldown_is_throttled() -> None:
    _profile, client = _partner()

    with patch(SEND, side_effect=_sent) as send:
        first = client.post(f"{BASE}test/")
        second = client.post(f"{BASE}test/")

    assert first.status_code == HTTPStatus.OK
    assert second.status_code == HTTPStatus.TOO_MANY_REQUESTS
    assert send.call_count == 1


def test_a_phone_with_no_push_subscription_is_told_so() -> None:
    _profile, client = _partner()

    def no_device(**_kwargs: Any) -> dict[str, Any]:
        return {
            "success": False,
            "notification_id": "",
            "errors": ["All included players are not subscribed"],
            "raw_response": {},
            "http_status": 200,
        }

    with patch(SEND, side_effect=no_device):
        response = client.post(f"{BASE}test/")

    assert response.json() == {"sent": False, "failure_code": "no_subscribed_device"}


def test_hearing_the_test_alert_confirms_the_setup_and_a_no_does_not() -> None:
    profile, client = _partner()

    no = client.post(
        f"{BASE}setup/", {"heard": False, "checks": {"notifications": True}}, format="json"
    )
    assert no.status_code == HTTPStatus.OK
    assert no.json()["needs_setup"] is True

    yes = client.post(
        f"{BASE}setup/",
        {
            "heard": True,
            "app_version": "1.3.0",
            "checks": {
                "notifications": True,
                "ring_on_silent": True,
                "battery_unrestricted": False,
            },
        },
        format="json",
    )

    assert yes.status_code == HTTPStatus.OK
    assert yes.json()["needs_setup"] is False
    setup = PartnerJobAlertSetup.objects.get(user=profile.user)
    assert setup.confirmed_at is not None
    assert setup.app_version == "1.3.0"
    assert setup.checks["battery_unrestricted"] is False


@freeze_time(FROZEN_NOW)
def test_receipts_stamp_only_this_partners_offers_once() -> None:
    # Only a same-day job is offered (a scheduled one is assigned with no offer), and each
    # Partner does a different trade so each offer can only go to one of them.
    call_command("seed_technician_catalog")
    me = online_partner(suffix="81", variant_slugs=("switch-socket-repair",))
    someone_else = online_partner(suffix="82", variant_slugs=("tap-repair",))
    my_offer = same_day_offer(phone="+919876543281", key="alert-receipt-mine")
    their_offer = same_day_offer(
        phone="+919876543282", key="alert-receipt-theirs", slug="tap-repair"
    )
    assert my_offer.partner_id == me.id
    assert their_offer.partner_id == someone_else.id
    client = _client_for(me.user)
    rang = timezone.now() - timedelta(seconds=30)

    response = client.post(
        f"{BASE}receipts/",
        {
            "receipts": [
                {"offer_id": str(my_offer.id), "alerted_at": rang.isoformat()},
                {"offer_id": str(their_offer.id), "alerted_at": rang.isoformat()},
            ]
        },
        format="json",
    )
    replay = client.post(
        f"{BASE}receipts/",
        {"receipts": [{"offer_id": str(my_offer.id), "alerted_at": timezone.now().isoformat()}]},
        format="json",
    )

    assert response.status_code == HTTPStatus.OK
    assert response.json() == {"recorded": 1}
    assert replay.json() == {"recorded": 0}
    my_offer.refresh_from_db()
    their_offer.refresh_from_db()
    assert my_offer.alerted_at == rang
    assert their_offer.alerted_at is None
    assert PartnerJobAlertSetup.objects.get(user=me.user).native_alerts is True


def test_the_run_of_missed_rings_counts_from_the_newest_and_one_ring_ends_it() -> None:
    now = timezone.now()

    assert missed_in_a_row([]) == 0
    assert missed_in_a_row([None, None]) == MISSED_RINGS_BEFORE_RECHECK
    assert missed_in_a_row([now, None, None]) == 0
    assert missed_in_a_row([None, now, None]) == 1


def test_a_phone_that_stopped_ringing_is_asked_to_set_up_again() -> None:
    booked = create_booked_group(key_prefix="alert-stopped-ringing")
    PartnerJobAlertSetup.objects.create(
        user=booked.partner.user,
        confirmed_at=timezone.now() - timedelta(days=1),
        native_alerts=True,
    )

    with patch("apps.mobile.job_alerts.missed_in_a_row", return_value=MISSED_RINGS_BEFORE_RECHECK):
        health = job_alert_health(user=booked.partner.user, partner=booked.partner)

    assert health.missed_in_a_row == MISSED_RINGS_BEFORE_RECHECK
    assert health.needs_setup is True


def test_offers_from_before_the_phone_could_report_rings_are_not_missed_rings() -> None:
    """Updating to the build that reports rings must not read every earlier offer as a miss."""

    booked = create_booked_group(key_prefix="alert-before-native")
    PartnerJobAlertSetup.objects.create(
        user=booked.partner.user,
        confirmed_at=timezone.now() - timedelta(days=2),
    )
    PartnerOffer.objects.filter(fulfilment_unit=booked.unit).update(
        created_at=timezone.now() - timedelta(days=1), alerted_at=None
    )

    _client_for(booked.partner.user).post(f"{BASE}receipts/", {"receipts": []}, format="json")
    health = job_alert_health(user=booked.partner.user, partner=booked.partner)

    setup = PartnerJobAlertSetup.objects.get(user=booked.partner.user)
    assert setup.native_alerts is True
    assert setup.native_alerts_since is not None
    assert health.missed_in_a_row == 0
    assert health.needs_setup is False


def test_a_phone_that_cannot_report_rings_is_never_judged_on_them() -> None:
    booked = create_booked_group(key_prefix="alert-cannot-report")
    PartnerJobAlertSetup.objects.create(
        user=booked.partner.user,
        confirmed_at=timezone.now() - timedelta(days=1),
        native_alerts=False,
    )
    # The booked group's own offer never rang as far as the server knows.
    PartnerOffer.objects.filter(fulfilment_unit=booked.unit).update(
        created_at=timezone.now(), alerted_at=None
    )

    health = job_alert_health(user=booked.partner.user, partner=booked.partner)

    assert health.missed_in_a_row == 0
    assert health.needs_setup is False


def test_an_applicant_can_set_up_alerts_during_registration() -> None:
    """The setup is part of registration, where the session has no partner role yet."""

    user = User.objects.create_user(phone_number="+919800001004")
    PartnerProfile.objects.create(user=user, display_name="New applicant")
    client = APIClient()
    client.force_authenticate(user)

    with patch(SEND, side_effect=_sent):
        sent = client.post(f"{BASE}test/")
    heard = client.post(f"{BASE}setup/", {"heard": True}, format="json")

    assert sent.status_code == HTTPStatus.OK
    assert heard.status_code == HTTPStatus.OK
    assert heard.json()["needs_setup"] is False


def test_a_customer_cannot_use_the_partner_job_alerts() -> None:
    user = User.objects.create_user(phone_number="+919800001003")
    client = APIClient()
    client.force_authenticate(user)

    assert client.get(BASE).status_code == HTTPStatus.FORBIDDEN
    assert client.post(f"{BASE}test/").status_code == HTTPStatus.FORBIDDEN

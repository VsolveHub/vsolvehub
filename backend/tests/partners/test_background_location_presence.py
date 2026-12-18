"""Background location for online service Partners (API 1.144.0).

An online home-service Partner's Android phone keeps reporting from the app's shared location
service while the screen is off. These tests hold the server's side of that:

- a phone that keeps reporting stays online past the two-hour inactivity limit; a phone that went
  quiet is ended by it, and nothing brings that session back;
- a reading counts from when it was taken: delayed, repeated, out-of-order, stale and future-dated
  readings never move a Partner's live position back in time or make an old one look fresh, and
  live freshness stays 30 minutes whatever the inactivity limit;
- Go Offline wins over a report already on its way, and every ended session says why;
- a Partner whose updates stopped is reminded once per incident, never while updates arrive.
"""

import logging
import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from http import HTTPStatus
from typing import Any
from unittest.mock import patch

import pytest

# Imported before any test here freezes the clock, as tests/rides/conftest.py does: DRF's
# throttle keeps `time.time` as a class attribute, and if it were first imported under freezegun
# it would keep the fake clock for the rest of the run (later throttled requests then fail).
import rest_framework.throttling  # noqa: F401
from django.conf import settings
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from freezegun import freeze_time
from freezegun.api import FrozenDateTimeFactory

from apps.identity.models import User
from apps.notifications.models import NotificationIntent
from apps.notifications.templates_registry import render_notification
from apps.partners.dispatch import distance_to, instant_status
from apps.partners.models import (
    PartnerApplication,
    PartnerAvailabilityException,
    PartnerLocation,
    PartnerOnlineSession,
    PartnerProfile,
    PartnerPushSubscription,
)
from apps.partners.selectors import presence_cache_key
from apps.partners.services import (
    expire_missing_presence_sessions,
    remind_partners_to_refresh_location,
)
from apps.partners.tasks import remind_partners_to_refresh_location_task
from tests.helpers import force_role_client
from tests.partners.conftest import PartnerSetup
from tests.partners.test_operations_and_presence import _approve_application

pytestmark = pytest.mark.django_db

#: A Monday, 10:00 in Hyderabad.
START = datetime(2026, 12, 14, 4, 30, tzinfo=UTC)
CONSENT = "location-v1"
GO_ONLINE_LATITUDE = "17.414053"
STALE = timedelta(seconds=settings.PARTNER_LOCATION_STALE_SECONDS)
REMINDER = timedelta(seconds=settings.PARTNER_LOCATION_REMINDER_SECONDS)
BACKGROUND_TTL = timedelta(seconds=settings.PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS)


@pytest.fixture(autouse=True)
def phone_push_channel() -> Iterator[None]:
    cache.clear()
    with (
        override_settings(MOBILE_PUSH_PROVIDER="onesignal"),
        patch(
            "apps.notifications.onesignal.send_push_to_external_ids",
            side_effect=lambda **_kwargs: {
                "success": True,
                "notification_id": "n",
                "errors": [],
                "http_status": 200,
            },
        ),
    ):
        yield


# Request `clock` before `partner_setup`: the partner, their consents and documents must be
# made inside the frozen time, or the setup would date from after the clock and be refused.
@pytest.fixture
def clock() -> Iterator[FrozenDateTimeFactory]:
    with freeze_time(START) as frozen:
        assert isinstance(frozen, FrozenDateTimeFactory)  # not ticking: time moves only on tick()
        yield frozen


def _phone_partner(setup: PartnerSetup, operations_user: User) -> PartnerProfile:
    """An approved Partner whose Android phone OneSignal can reach (background presence)."""

    partner = _approve_application(setup, operations_user).partner
    PartnerPushSubscription.objects.create(
        partner=partner,
        user=setup.user,
        onesignal_subscription_id=f"sub-{partner.id}",
        onesignal_external_id=str(setup.user.id),
        platform=PartnerPushSubscription.Platform.ANDROID,
        is_active=True,
        opted_in=True,
        permission_state="granted",
    )
    return partner


def _go_online(setup: PartnerSetup, **extra: Any) -> Any:
    return setup.client.post(
        "/api/v1/partner/presence/online/",
        {
            "service_area_id": str(setup.service_area.id),
            "latitude": GO_ONLINE_LATITUDE,
            "longitude": "78.353554",
            "accuracy_m": 25,
            "consent_version": CONSENT,
            **extra,
        },
        format="json",
    )


def _online(setup: PartnerSetup) -> str:
    response = _go_online(setup)
    assert response.status_code == HTTPStatus.CREATED, response.json()
    return str(response.json()["id"])


def _beat(
    setup: PartnerSetup,
    session_id: str,
    *,
    taken: datetime | None = None,
    latitude: str = "17.425000",
    location: bool = True,
) -> Any:
    """One heartbeat as the phone sends it: with its newest reading, or session-only."""

    body: dict[str, Any] = {"session_id": session_id}
    if location:
        body |= {
            "latitude": latitude,
            "longitude": "78.355100",
            "accuracy_m": 30,
            "consent_version": CONSENT,
        }
    if taken is not None:
        body["captured_at"] = taken.isoformat()
    return setup.client.post("/api/v1/partner/presence/heartbeat/", body, format="json")


def _fix(partner: PartnerProfile) -> PartnerLocation:
    return PartnerLocation.objects.get(partner=partner)


def _end_reason(response: Any) -> str | None:
    assert response.status_code == HTTPStatus.CONFLICT, response.json()
    error = response.json()["error"]
    assert error["code"] == "partner_presence_ended"
    reason: str | None = error["details"]["end_reason"]
    return reason


def _fresh(partner: PartnerProfile) -> PartnerProfile:
    """The Partner re-read, so `latest_location` is the stored row and not a cached one."""

    return PartnerProfile.objects.get(id=partner.id)


# ---------------------------------------------------------------------------------------------
# Staying online while reporting; ending when quiet
# ---------------------------------------------------------------------------------------------


def test_a_phone_that_keeps_reporting_stays_online_past_the_inactivity_limit(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)

    for _ in range(18):  # three hours of screen-off reports, one about every ten minutes
        clock.tick(timedelta(minutes=10))
        beat = _beat(partner_setup, session_id, taken=timezone.now() - timedelta(seconds=20))
        assert beat.status_code == HTTPStatus.OK
        assert expire_missing_presence_sessions() == 0

    session = PartnerOnlineSession.objects.get(id=session_id)
    assert session.ended_at is None
    assert instant_status(_fresh(partner)) is None, "A reporting Partner gets instant jobs."

    # The phone goes quiet (killed, switched off): the inactivity limit ends the session.
    clock.tick(BACKGROUND_TTL + timedelta(seconds=1))
    assert expire_missing_presence_sessions() == 1
    session.refresh_from_db()
    assert session.end_reason == PartnerOnlineSession.EndReason.PRESENCE_EXPIRED
    notice = NotificationIntent.objects.get(
        template_code="partner_went_offline", recipient_id=partner.user_id
    )
    assert notice.context == {"reason": "We had not heard from your phone for 2 hours."}


def test_a_report_that_arrives_after_presence_lapsed_does_not_bring_the_partner_back(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    went_online_at = _fix(partner).captured_at
    clock.tick(BACKGROUND_TTL + timedelta(seconds=1))

    # The sweep has not closed the row yet; the late report must not reopen it.
    late = _beat(partner_setup, session_id, taken=timezone.now())

    assert _end_reason(late) == PartnerOnlineSession.EndReason.PRESENCE_EXPIRED
    assert cache.get(presence_cache_key(partner.id)) is None
    assert _fix(partner).captured_at == went_online_at, "The late reading was not recorded."
    assert expire_missing_presence_sessions() == 1
    assert (
        PartnerOnlineSession.objects.get(id=session_id).end_reason
        == PartnerOnlineSession.EndReason.PRESENCE_EXPIRED
    )


def test_a_partner_no_push_can_reach_still_lapses_after_the_short_ttl(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    """Background reporting does not stretch presence for a browser, which cannot be rung."""

    _approve_application(partner_setup, operations_user)
    session_id = _online(partner_setup)
    clock.tick(timedelta(seconds=settings.PARTNER_PRESENCE_TTL_SECONDS + 1))

    late = _beat(partner_setup, session_id, location=False)

    assert _end_reason(late) == PartnerOnlineSession.EndReason.PRESENCE_EXPIRED


# ---------------------------------------------------------------------------------------------
# Ended sessions say why, and stay ended
# ---------------------------------------------------------------------------------------------


def test_going_offline_wins_over_a_report_already_on_its_way(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    went_online_at = _fix(partner).captured_at
    offline = partner_setup.client.post(
        "/api/v1/partner/presence/offline/", {"session_id": session_id}, format="json"
    )
    assert offline.status_code == HTTPStatus.NO_CONTENT
    clock.tick(timedelta(seconds=5))

    in_flight = _beat(partner_setup, session_id, taken=timezone.now() - timedelta(seconds=3))

    assert _end_reason(in_flight) == PartnerOnlineSession.EndReason.PARTNER_OFFLINE
    assert not PartnerOnlineSession.objects.filter(partner=partner, ended_at__isnull=True).exists()
    assert cache.get(presence_cache_key(partner.id)) is None
    assert _fix(partner).captured_at == went_online_at


def test_a_session_replaced_on_another_phone_stops_only_the_old_phone(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    first = _online(partner_setup)
    clock.tick(timedelta(minutes=1))
    second = _online(partner_setup)

    assert _end_reason(_beat(partner_setup, first, taken=timezone.now())) == "REPLACED"
    assert _beat(partner_setup, second, taken=timezone.now()).status_code == HTTPStatus.OK
    held = cache.get(presence_cache_key(partner.id))
    assert isinstance(held, dict)
    assert held["session_id"] == second, "The old phone's report did not take presence back."


@pytest.mark.usefixtures("clock")
def test_a_phone_learns_it_was_taken_offline_after_missed_offers(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    # What `end_presence_after_missed_offers` leaves behind (its own test drives real offers).
    PartnerOnlineSession.objects.filter(id=session_id).update(
        ended_at=timezone.now(), end_reason=PartnerOnlineSession.EndReason.MISSED_OFFERS
    )
    cache.delete(presence_cache_key(partner.id))

    assert _end_reason(_beat(partner_setup, session_id, taken=timezone.now())) == "MISSED_OFFERS"


@pytest.mark.usefixtures("clock")
def test_a_session_this_partner_never_had_is_ended_without_a_reason(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    _phone_partner(partner_setup, operations_user)
    _online(partner_setup)

    assert _end_reason(_beat(partner_setup, str(uuid.uuid4()), location=False)) is None


@pytest.mark.usefixtures("clock")
def test_a_suspended_partner_is_refused_and_stays_offline(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    application = PartnerApplication.objects.get(partner=partner)
    suspended = force_role_client(user=operations_user, role_code="operations").post(
        f"/api/v1/operations/partner-applications/{application.id}/transition/",
        {
            "expected_version": application.version,
            "target_status": "SUSPENDED",
            "reason": "Customer complaints.",
        },
        format="json",
    )
    assert suspended.status_code == HTTPStatus.OK

    report = _beat(partner_setup, session_id, taken=timezone.now())

    assert report.status_code == HTTPStatus.FORBIDDEN
    assert report.json()["error"]["code"] == "partner_not_operationally_eligible"
    session = PartnerOnlineSession.objects.get(id=session_id)
    assert session.end_reason == PartnerOnlineSession.EndReason.SUSPENDED
    assert cache.get(presence_cache_key(partner.id)) is None


# ---------------------------------------------------------------------------------------------
# A reading counts from when it was taken
# ---------------------------------------------------------------------------------------------


def test_a_reading_is_recorded_at_the_time_it_was_taken(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    clock.tick(timedelta(minutes=10))
    taken = timezone.now() - timedelta(minutes=4)

    assert _beat(partner_setup, session_id, taken=taken).status_code == HTTPStatus.OK

    fix = _fix(partner)
    assert fix.captured_at == taken
    assert fix.latitude == Decimal("17.425")


def test_a_delayed_or_repeated_report_never_moves_the_partner_back(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    clock.tick(timedelta(minutes=10))
    newest = timezone.now() - timedelta(minutes=1)
    assert _beat(partner_setup, session_id, taken=newest).status_code == HTTPStatus.OK

    # A reading taken earlier that arrives late (a retry after no signal), then a duplicate.
    delayed = _beat(
        partner_setup, session_id, taken=newest - timedelta(minutes=5), latitude="17.400000"
    )
    repeated = _beat(partner_setup, session_id, taken=newest, latitude="17.400000")

    assert delayed.status_code == HTTPStatus.OK
    assert repeated.status_code == HTTPStatus.OK
    fix = _fix(partner)
    assert fix.captured_at == newest
    assert fix.latitude == Decimal("17.425")
    assert PartnerLocation.objects.filter(partner=partner).count() == 1


def test_an_old_reading_keeps_the_session_but_never_looks_fresh(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    went_online_at = _fix(partner).captured_at
    clock.tick(timedelta(minutes=40))

    old = _beat(partner_setup, session_id, taken=timezone.now() - STALE - timedelta(seconds=1))

    assert old.status_code == HTTPStatus.OK, "The phone is still reachable."
    assert old.json()["instant_block_reason"] == "location_stale"
    assert _fix(partner).captured_at == went_online_at
    assert PartnerOnlineSession.objects.get(id=session_id).ended_at is None


def test_a_reading_from_a_clock_running_ahead_is_not_recorded(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    went_online_at = _fix(partner).captured_at
    clock.tick(timedelta(minutes=10))

    ahead = _beat(partner_setup, session_id, taken=timezone.now() + timedelta(minutes=5))
    assert ahead.status_code == HTTPStatus.OK
    assert _fix(partner).captured_at == went_online_at

    # A few seconds ahead is ordinary clock drift: recorded as now, never in the future.
    drift = _beat(partner_setup, session_id, taken=timezone.now() + timedelta(seconds=30))
    assert drift.status_code == HTTPStatus.OK
    assert _fix(partner).captured_at == timezone.now()
    assert drift.json()["instant_block_reason"] is None


def test_a_client_that_sends_no_capture_time_is_recorded_as_before(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    """The website and older app builds read the location just before sending it."""

    partner = _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    clock.tick(timedelta(minutes=10))

    assert _beat(partner_setup, session_id, latitude="17.420000").status_code == HTTPStatus.OK

    fix = _fix(partner)
    assert fix.captured_at == timezone.now()
    assert fix.latitude == Decimal("17.420")


@pytest.mark.usefixtures("clock")
def test_a_capture_time_without_a_location_is_refused_and_the_session_continues(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)

    refused = _beat(partner_setup, session_id, taken=timezone.now(), location=False)

    assert refused.status_code == HTTPStatus.BAD_REQUEST
    assert _beat(partner_setup, session_id, location=False).status_code == HTTPStatus.OK


@pytest.mark.usefixtures("clock")
def test_going_online_needs_a_live_reading(
    partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _approve_application(partner_setup, operations_user).partner

    for taken in (
        timezone.now() - STALE - timedelta(seconds=1),
        timezone.now() + timedelta(minutes=5),
    ):
        refused = _go_online(partner_setup, captured_at=taken.isoformat())
        assert refused.status_code == HTTPStatus.CONFLICT
        assert refused.json()["error"]["code"] == "partner_location_stale"
    assert not PartnerOnlineSession.objects.filter(partner=partner).exists()
    assert not PartnerLocation.objects.filter(partner=partner).exists()

    taken = timezone.now() - timedelta(seconds=90)
    assert _go_online(partner_setup, captured_at=taken.isoformat()).status_code == (
        HTTPStatus.CREATED
    )
    assert _fix(partner).captured_at == taken


def test_a_session_reporting_without_a_location_stops_getting_instant_jobs_after_30_minutes(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    """Staying online for two hours never stretches live-location freshness past 30 minutes."""

    partner = _phone_partner(partner_setup, operations_user)
    partner.base_latitude = Decimal("17.414")
    partner.base_longitude = Decimal("78.354")
    partner.travel_radius_km = 10  # a saved base is complete only with its distance
    partner.save(update_fields=("base_latitude", "base_longitude", "travel_radius_km"))
    session_id = _online(partner_setup)

    for _ in range(4):  # indoors: the reports keep the session, with no usable reading
        clock.tick(timedelta(minutes=10))
        assert _beat(partner_setup, session_id, location=False).status_code == HTTPStatus.OK

    assert instant_status(_fresh(partner)) == "location_stale"
    # Instant dispatch never falls back to the saved base address for a missing live position.
    assert (
        distance_to(_fresh(partner), (Decimal("17.415"), Decimal("78.355")), instant=True) is None
    )
    assert (
        settings.PARTNER_LOCATION_STALE_SECONDS < settings.PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS
    )


# ---------------------------------------------------------------------------------------------
# "Refresh your location" reminders
# ---------------------------------------------------------------------------------------------


def test_a_partner_whose_updates_stopped_is_reminded_once(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    _online(partner_setup)

    clock.tick(REMINDER - timedelta(minutes=1))
    assert remind_partners_to_refresh_location() == 0
    clock.tick(timedelta(minutes=1))
    assert remind_partners_to_refresh_location() == 1
    clock.tick(timedelta(minutes=2))
    assert remind_partners_to_refresh_location() == 0, "One incident, one reminder."

    notice = NotificationIntent.objects.get(template_code="partner_location_refresh")
    assert notice.recipient_id == partner.user_id
    assert notice.channel == "IN_APP"
    assert notice.audience == "PARTNER"
    assert render_notification(template_code="partner_location_refresh", context={}) == (
        "Refresh your location",
        "Open VSolveHub to continue receiving nearby jobs.",
    )


def test_no_reminder_while_updates_keep_arriving(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)

    for _ in range(9):
        clock.tick(timedelta(minutes=10))
        assert _beat(partner_setup, session_id, taken=timezone.now()).status_code == HTTPStatus.OK
        assert remind_partners_to_refresh_location() == 0
    assert not NotificationIntent.objects.filter(template_code="partner_location_refresh").exists()


def test_a_later_incident_is_reminded_again(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    clock.tick(REMINDER)
    assert remind_partners_to_refresh_location() == 1

    # The Partner opens the app; updates arrive again, then stop again.
    assert _beat(partner_setup, session_id, taken=timezone.now()).status_code == HTTPStatus.OK
    assert remind_partners_to_refresh_location() == 0
    clock.tick(REMINDER)

    assert remind_partners_to_refresh_location() == 1
    assert NotificationIntent.objects.filter(template_code="partner_location_refresh").count() == 2


def _pause_instant_jobs(partner: PartnerProfile, _setup: PartnerSetup) -> None:
    PartnerProfile.objects.filter(id=partner.id).update(
        instant_paused_until=timezone.now() + timedelta(hours=2)
    )


def _take_a_day_off(partner: PartnerProfile, setup: PartnerSetup) -> None:
    PartnerAvailabilityException.objects.create(
        partner=partner,
        service_area=setup.service_area,
        date=timezone.localdate(),
        is_available=False,
    )


@pytest.mark.parametrize("unavailable", [_pause_instant_jobs, _take_a_day_off])
def test_no_reminder_for_a_partner_who_could_not_get_instant_jobs_anyway(
    clock: FrozenDateTimeFactory,
    partner_setup: PartnerSetup,
    operations_user: User,
    unavailable: Callable[[PartnerProfile, PartnerSetup], None],
) -> None:
    partner = _phone_partner(partner_setup, operations_user)
    _online(partner_setup)
    unavailable(partner, partner_setup)
    clock.tick(REMINDER + timedelta(minutes=1))

    assert remind_partners_to_refresh_location() == 0


def test_no_reminder_after_going_offline_or_without_a_phone(
    clock: FrozenDateTimeFactory,
    partner_setup: PartnerSetup,
    another_partner_setup: PartnerSetup,
    operations_user: User,
) -> None:
    _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    partner_setup.client.post(
        "/api/v1/partner/presence/offline/", {"session_id": session_id}, format="json"
    )
    _approve_application(another_partner_setup, operations_user)  # a browser Partner
    _online(another_partner_setup)
    clock.tick(REMINDER + timedelta(minutes=1))

    assert remind_partners_to_refresh_location() == 0


def test_a_reminder_that_fails_is_tried_again_and_never_stops_the_sweep(
    clock: FrozenDateTimeFactory, partner_setup: PartnerSetup, operations_user: User
) -> None:
    _phone_partner(partner_setup, operations_user)
    _online(partner_setup)
    clock.tick(REMINDER)

    with patch(
        "apps.notifications.services.request_notification",
        side_effect=RuntimeError("notifications unavailable"),
    ):
        assert remind_partners_to_refresh_location() == 0
    assert remind_partners_to_refresh_location() == 1


def test_the_reminder_sweep_runs_every_two_minutes() -> None:
    entry = settings.CELERY_BEAT_SCHEDULE["remind-partners-to-refresh-location"]
    assert entry["task"] == "apps.partners.tasks.remind_partners_to_refresh_location"
    assert entry["schedule"] == 120.0
    assert remind_partners_to_refresh_location_task.name == entry["task"]
    assert settings.PARTNER_LOCATION_REMINDER_SECONDS < settings.PARTNER_LOCATION_STALE_SECONDS


def test_reports_never_write_coordinates_to_the_logs(
    clock: FrozenDateTimeFactory,
    partner_setup: PartnerSetup,
    operations_user: User,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    _phone_partner(partner_setup, operations_user)
    session_id = _online(partner_setup)
    clock.tick(timedelta(minutes=10))
    _beat(partner_setup, session_id, taken=timezone.now())
    _beat(partner_setup, session_id, taken=timezone.now() - STALE - timedelta(seconds=1))
    _beat(partner_setup, str(uuid.uuid4()), taken=timezone.now())
    clock.tick(REMINDER)
    with patch(  # the failure path logs too
        "apps.notifications.services.request_notification",
        side_effect=RuntimeError("notifications unavailable"),
    ):
        remind_partners_to_refresh_location()
    remind_partners_to_refresh_location()
    assert "partner_location_reminder_failed" in caplog.text

    for coordinate in ("17.414", "78.353", "17.425", "78.355"):
        assert coordinate not in caplog.text

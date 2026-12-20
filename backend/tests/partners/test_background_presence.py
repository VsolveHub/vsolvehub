"""Staying online with the app closed (owner decision, 5 November 2026).

The defect: heartbeats are only sent while the app is on screen, and presence lapsed 90 seconds
after the last one. Locking the phone, or switching to Google Maps, took a Partner offline without
a word. A Partner whose phone push can reach now stays online until they go offline, miss two
offers in a row, or do not open the app for two hours — and is told when it ends.
"""

from collections.abc import Iterator
from datetime import timedelta
from typing import Any
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from freezegun import freeze_time

from apps.assignments.group_services import accept_unit_offer, reconcile_group_dispatch
from apps.assignments.models import PartnerOffer
from apps.carts.models import BookingGroup
from apps.identity.models import User
from apps.notifications.models import KillSwitch, NotificationIntent
from apps.notifications.services import engage_kill_switch
from apps.partners.models import PartnerOnlineSession, PartnerProfile, PartnerPushSubscription
from apps.partners.services.presence import (
    _presence_ttl_seconds,
    expire_missing_presence_sessions,
    go_offline,
)
from tests.assignments.same_day_offers import FROZEN_NOW, online_partner, same_day_offer

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture(autouse=True)
def onesignal_phone_channel() -> Iterator[None]:
    cache.clear()
    with (
        override_settings(MOBILE_PUSH_PROVIDER="onesignal"),
        patch(
            "apps.notifications.onesignal.send_push_to_external_ids",
            side_effect=lambda **_kwargs: _accepted(),
        ),
    ):
        yield


def _accepted() -> dict[str, Any]:
    return {"success": True, "notification_id": "n", "errors": [], "http_status": 200}


def _phone(partner: PartnerProfile) -> PartnerPushSubscription:
    return PartnerPushSubscription.objects.create(
        partner=partner,
        user=partner.user,
        onesignal_subscription_id=f"sub-{partner.id}",
        onesignal_external_id=str(partner.user_id),
        platform=PartnerPushSubscription.Platform.ANDROID,
        is_active=True,
        opted_in=True,
        permission_state="granted",
    )


@freeze_time(FROZEN_NOW)
def test_a_phone_push_can_reach_keeps_presence_for_the_background_ttl() -> None:
    call_command("seed_technician_catalog")
    partner = online_partner(suffix="301", variant_slugs=("switch-socket-repair",))
    assert _presence_ttl_seconds(partner.id) == 90

    _phone(partner)
    assert _presence_ttl_seconds(partner.id) == 7200

    with override_settings(MOBILE_PUSH_PROVIDER="expo"):
        assert _presence_ttl_seconds(partner.id) == 90, "Expo cannot ring a OneSignal phone."


@freeze_time(FROZEN_NOW)
def test_two_lapsed_offers_in_a_row_take_the_partner_offline_and_say_so() -> None:
    call_command("seed_technician_catalog")
    partner = online_partner(suffix="302", variant_slugs=("switch-socket-repair",))
    lapsed = FROZEN_NOW - timedelta(seconds=1)

    # One offer at a time, as a Partner gets them: the first lapses, then the second.
    first = same_day_offer(phone="+919876500302", key="missed-first")
    assert first.partner_id == partner.id
    PartnerOffer.objects.filter(id=first.id).update(expires_at=lapsed)
    reconcile_group_dispatch(group_id=first.fulfilment_unit.booking_group_id)
    assert PartnerOnlineSession.objects.filter(partner=partner, ended_at__isnull=True).exists()

    second = same_day_offer(phone="+919876500303", key="missed-second")
    assert second.partner_id == partner.id
    PartnerOffer.objects.filter(id=second.id).update(expires_at=lapsed)
    reconcile_group_dispatch(group_id=second.fulfilment_unit.booking_group_id)

    session = PartnerOnlineSession.objects.get(partner=partner)
    assert session.ended_at is not None
    assert session.end_reason == PartnerOnlineSession.EndReason.MISSED_OFFERS
    notice = NotificationIntent.objects.get(template_code="partner_went_offline")
    assert notice.recipient_id == partner.user_id
    assert notice.context == {"reason": "You missed 2 job offers in a row."}


@freeze_time(FROZEN_NOW)
def test_only_a_phone_partner_is_told_their_presence_lapsed() -> None:
    """A browser Partner closed the tab themselves; telling them would be noise."""
    call_command("seed_technician_catalog")
    phone_partner = online_partner(suffix="304", variant_slugs=("switch-socket-repair",))
    browser_partner = online_partner(suffix="305", variant_slugs=("switch-socket-repair",))
    _phone(phone_partner)

    # Neither has a live presence key, so both sessions lapse.
    assert expire_missing_presence_sessions() == 2

    notices = NotificationIntent.objects.filter(template_code="partner_went_offline")
    assert [notice.recipient_id for notice in notices] == [phone_partner.user_id]
    assert not notices.filter(recipient_id=browser_partner.user_id).exists()


@freeze_time(FROZEN_NOW)
def test_an_offer_whose_alert_failed_is_not_counted_as_a_miss() -> None:
    """The platform's delivery failure is not the partner ignoring work (API 1.143.0)."""
    call_command("seed_technician_catalog")
    partner = online_partner(suffix="306", variant_slugs=("switch-socket-repair",))
    lapsed = FROZEN_NOW - timedelta(seconds=1)

    first = same_day_offer(phone="+919876500306", key="undelivered-first")
    assert first.partner_id == partner.id
    NotificationIntent.objects.filter(idempotency_key=f"offer-created:{first.id}").update(
        status=NotificationIntent.Status.FAILED
    )
    PartnerOffer.objects.filter(id=first.id).update(expires_at=lapsed)
    assert first.fulfilment_unit is not None
    reconcile_group_dispatch(group_id=first.fulfilment_unit.booking_group_id)

    second = same_day_offer(phone="+919876500307", key="undelivered-second")
    assert second.partner_id == partner.id
    PartnerOffer.objects.filter(id=second.id).update(expires_at=lapsed)
    assert second.fulfilment_unit is not None
    reconcile_group_dispatch(group_id=second.fulfilment_unit.booking_group_id)

    # Two offers lapsed, but only one reached the phone: still online.
    session = PartnerOnlineSession.objects.get(partner=partner)
    assert session.ended_at is None
    assert not NotificationIntent.objects.filter(template_code="partner_went_offline").exists()


@freeze_time(FROZEN_NOW)
def test_going_offline_hands_a_live_instant_offer_to_the_next_partner_at_once() -> None:
    call_command("seed_technician_catalog")
    first = online_partner(suffix="308", variant_slugs=("switch-socket-repair",))
    second = online_partner(suffix="309", variant_slugs=("switch-socket-repair",))
    offer = same_day_offer(phone="+919876500308", key="offline-release")
    offered = offer.partner
    other = second if offered.id == first.id else first
    session = PartnerOnlineSession.objects.get(partner=offered, ended_at__isnull=True)

    go_offline(user=offered.user, session_id=session.id)

    offer.refresh_from_db()
    assert offer.status == PartnerOffer.Status.EXPIRED
    assert offer.expires_at <= FROZEN_NOW
    following = PartnerOffer.objects.get(
        fulfilment_unit=offer.fulfilment_unit, status=PartnerOffer.Status.OFFERED
    )
    assert following.partner_id == other.id
    # A late tap from another device cannot revive it.
    with pytest.raises(ValueError, match="no longer available"):
        accept_unit_offer(offer_id=offer.id, partner=offered)
    # Going offline yourself is not a missed offer: the next session starts clean.
    session.refresh_from_db()
    assert session.end_reason == PartnerOnlineSession.EndReason.PARTNER_OFFLINE


@freeze_time(FROZEN_NOW)
def test_pausing_an_area_mid_search_stops_the_search_without_counting_a_miss() -> None:
    """Operations pauses an area while a partner holds a live instant offer there."""
    call_command("seed_technician_catalog")
    online_partner(suffix="310", variant_slugs=("switch-socket-repair",))
    online_partner(suffix="311", variant_slugs=("switch-socket-repair",))
    offer = same_day_offer(phone="+919876500310", key="paused-mid-search")
    unit = offer.fulfilment_unit
    assert unit is not None
    engage_kill_switch(
        scope=KillSwitch.Scope.SERVICE_AREA,
        target=unit.service_area.slug,
        reason="Flooding",
        actor=User.objects.create_user(phone_number="+919811100310"),
    )

    # The partner's tap after the pause is refused: nobody new is sent into a paused area.
    with pytest.raises(ValueError, match="no longer available"):
        accept_unit_offer(offer_id=offer.id, partner=offer.partner)

    PartnerOffer.objects.filter(id=offer.id).update(expires_at=FROZEN_NOW - timedelta(seconds=1))
    reconcile_group_dispatch(group_id=unit.booking_group_id)

    offer.refresh_from_db()
    assert offer.status == PartnerOffer.Status.REVOKED
    assert BookingGroup.objects.get(id=unit.booking_group_id).status == (
        BookingGroup.Status.REPLAN_REQUIRED
    )
    assert not PartnerOffer.objects.filter(
        fulfilment_unit=unit, status=PartnerOffer.Status.OFFERED
    ).exists()
    # The platform withdrew the offer, so it is not the partner's miss.
    assert PartnerOnlineSession.objects.filter(
        partner=offer.partner, ended_at__isnull=True
    ).exists()

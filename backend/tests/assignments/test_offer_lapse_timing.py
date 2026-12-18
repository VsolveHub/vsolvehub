"""An instant offer lasts 30 seconds, and the search moves on when it lapses (API 1.143.0).

The ten-second dispatch beat stays the safety net. Without a wake-up of its own, a lapsed offer
waited up to one more sweep before the next partner was asked, so a 30-second offer could last
40. Each offer now schedules one reconcile for just after its own deadline.
"""

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.conf import settings
from django.core.management import call_command
from django.test import override_settings
from freezegun import freeze_time

from tests.assignments.same_day_offers import FROZEN_NOW, online_partner, same_day_offer

pytestmark = pytest.mark.django_db(transaction=True)

SCHEDULE = "apps.assignments.tasks.reconcile_one_booking_group_dispatch.apply_async"


@freeze_time(FROZEN_NOW)
def test_an_instant_offer_lasts_thirty_seconds_and_wakes_the_search_when_it_lapses() -> None:
    call_command("seed_technician_catalog")
    online_partner(suffix="91", variant_slugs=("switch-socket-repair",))

    with patch(SCHEDULE) as scheduled:
        offer = same_day_offer(phone="+919876500091", key="lapse-timing")

    unit = offer.fulfilment_unit
    assert unit is not None
    group = unit.booking_group
    assert group.expires_at == FROZEN_NOW + timedelta(
        seconds=settings.M1_PARTNER_SEARCH_TIMEOUT_SECONDS
    )
    assert offer.expires_at == FROZEN_NOW + timedelta(
        seconds=settings.M1_INSTANT_OFFER_TIMEOUT_SECONDS
    )
    scheduled.assert_any_call(
        args=[str(group.id)], countdown=settings.M1_INSTANT_OFFER_TIMEOUT_SECONDS + 1
    )


@freeze_time(FROZEN_NOW)
def test_an_offer_never_outlives_the_customers_search() -> None:
    call_command("seed_technician_catalog")
    online_partner(suffix="92", variant_slugs=("switch-socket-repair",))

    with patch(SCHEDULE), override_settings(M1_PARTNER_SEARCH_TIMEOUT_SECONDS=20):
        offer = same_day_offer(phone="+919876500092", key="lapse-capped")

    unit = offer.fulfilment_unit
    assert unit is not None
    assert offer.expires_at == unit.booking_group.expires_at
    assert offer.expires_at == FROZEN_NOW + timedelta(seconds=20)


@freeze_time(FROZEN_NOW)
def test_a_failed_enqueue_does_not_fail_the_offer() -> None:
    """The broker being down costs at most one sweep interval, never the booking."""
    call_command("seed_technician_catalog")
    online_partner(suffix="93", variant_slugs=("switch-socket-repair",))

    with patch(SCHEDULE, side_effect=OSError("broker down")):
        offer = same_day_offer(phone="+919876500093", key="lapse-enqueue-failed")

    assert offer.expires_at == FROZEN_NOW + timedelta(
        seconds=settings.M1_INSTANT_OFFER_TIMEOUT_SECONDS
    )

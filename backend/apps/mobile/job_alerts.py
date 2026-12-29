"""Job alerts: a Partner's phone set up once to ring for offers, then watched instead of re-asked.

## The three pieces

1. **Setup, once.** During registration the Partner fixes the phone's settings and asks for a test
   alert (`send_test_alert`). It goes out through the same OneSignal app, channel and priority as a
   real job offer, so hearing it proves the whole path: server, push service, phone, ring with the
   screen locked. "I heard it" is `record_setup(heard=True)`.
2. **A silent check on every go-online.** That happens on the phone, against its own settings, and
   needs nothing from here beyond `job_alert_health`.
3. **Receipts.** The app build with the native job alert records each offer it rang for and reports
   them when it next opens (`record_receipts`). Two offers in a row with no ring, on a phone that
   does report rings, means the phone stopped ringing (a battery saver, an "Autostart" reset, a
   new phone) and `needs_setup` turns true again. A phone that cannot report rings is never
   judged on rings it could not report.
"""

import logging
import uuid
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from apps.assignments.models import PartnerOffer
from apps.identity.models import User
from apps.mobile.models import PartnerJobAlertSetup
from apps.notifications import onesignal
from apps.partners.models import PartnerProfile

__all__ = [
    "JOB_ALERT_TEST_PURPOSE",
    "MISSED_RINGS_BEFORE_RECHECK",
    "JobAlertHealth",
    "JobAlertTestThrottledError",
    "job_alert_health",
    "missed_in_a_row",
    "record_receipts",
    "record_setup",
    "send_test_alert",
]

logger = logging.getLogger(__name__)

#: The `data.purpose` of a test alert, so the app knows it is a test and not a job.
JOB_ALERT_TEST_PURPOSE = "partner.job_alert_test"

#: Offers in a row the phone did not ring for before the app asks for the setup again. Two, not
#: one: a single miss is as often a phone that was switched off as a phone that is broken.
MISSED_RINGS_BEFORE_RECHECK = 2

#: Seconds between test alerts, so a Partner tapping the button repeatedly gets one ring.
TEST_ALERT_COOLDOWN_SECONDS = 20

#: A test alert that has not arrived within this long is no use to anyone standing there waiting.
_TEST_ALERT_TTL_SECONDS = 60

_NO_DEVICE_MARKERS = ("not subscribed", "invalid_aliases", "no subscribers")


class JobAlertTestThrottledError(RuntimeError):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__("A test alert was sent a moment ago.")
        self.retry_after_seconds = retry_after_seconds


@dataclass(frozen=True, slots=True)
class JobAlertHealth:
    confirmed_at: datetime | None
    native_alerts: bool
    missed_in_a_row: int
    needs_setup: bool


def missed_in_a_row(alerted_newest_first: Iterable[datetime | None]) -> int:
    """How many of the newest offers in a row the phone did not ring for. One ring ends the run."""

    missed = 0
    for alerted_at in alerted_newest_first:
        if alerted_at is not None:
            break
        missed += 1
    return missed


def job_alert_health(*, user: User, partner: PartnerProfile) -> JobAlertHealth:
    setup = PartnerJobAlertSetup.objects.filter(user=user).first()
    if setup is None or setup.confirmed_at is None:
        return JobAlertHealth(
            confirmed_at=None,
            native_alerts=bool(setup and setup.native_alerts),
            missed_in_a_row=0,
            needs_setup=True,
        )
    missed = 0
    if setup.native_alerts:
        # Only offers that reached a phone able to report its ring, after the setup it proved.
        since = max(setup.confirmed_at, setup.native_alerts_since or setup.confirmed_at)
        missed = missed_in_a_row(
            PartnerOffer.objects.filter(partner=partner, created_at__gt=since)
            .order_by("-created_at")
            .values_list("alerted_at", flat=True)[:MISSED_RINGS_BEFORE_RECHECK]
        )
    return JobAlertHealth(
        confirmed_at=setup.confirmed_at,
        native_alerts=setup.native_alerts,
        missed_in_a_row=missed,
        needs_setup=missed >= MISSED_RINGS_BEFORE_RECHECK,
    )


def record_setup(
    *,
    user: User,
    heard: bool,
    checks: Mapping[str, Any] | None,
    app_version: str,
) -> PartnerJobAlertSetup:
    """The Partner's answer after a test alert. Only "I heard it" confirms the setup.

    A "No" keeps the row (and the phone's settings, for Operations) without confirming it, so the
    app keeps offering the setup rather than pretending the phone rings.
    """

    setup, _ = PartnerJobAlertSetup.objects.get_or_create(user=user)
    setup.checks = {str(key): value for key, value in (checks or {}).items()}
    if app_version:
        setup.app_version = app_version
    update_fields = ["checks", "app_version", "updated_at"]
    if heard:
        setup.confirmed_at = timezone.now()
        update_fields.append("confirmed_at")
    setup.save(update_fields=update_fields)
    return setup


def send_test_alert(*, user: User) -> tuple[bool, str | None]:
    """Ring this Partner's phone once, exactly as a job offer would. `(sent, failure_code)`.

    Raises `JobAlertTestThrottledError` inside the cooldown. Never logs the Partner's number.
    """

    if not cache.add(f"job-alert-test:{user.id}", "1", timeout=TEST_ALERT_COOLDOWN_SECONDS):
        raise JobAlertTestThrottledError(TEST_ALERT_COOLDOWN_SECONDS)
    app_id, rest_key = onesignal.app_credentials("PARTNER")
    if not app_id or not rest_key:
        return False, "onesignal_not_configured"

    test_id = str(uuid.uuid4())
    result = onesignal.send_push_to_external_ids(
        external_ids=[str(user.id)],
        heading="Test job alert",
        body="This is how a new job rings. Open the app and tap “I heard it”.",
        data={"purpose": JOB_ALERT_TEST_PURPOSE, "test_id": test_id},
        app_id=app_id,
        rest_api_key=rest_key,
        ttl=_TEST_ALERT_TTL_SECONDS,
        priority=10,
        android_channel_id=getattr(settings, "ONESIGNAL_PARTNER_OFFER_CHANNEL_ID", "") or None,
        ios_sound=onesignal.PARTNER_OFFER_IOS_SOUND,
        collapse_id=f"job-alert-test-{user.id}",
        android_visibility=1,
    )
    PartnerJobAlertSetup.objects.update_or_create(
        user=user, defaults={"last_test_sent_at": timezone.now()}
    )
    if result.get("success") and result.get("notification_id"):
        return True, None
    errors = " ".join(str(error) for error in (result.get("errors") or [])).lower()
    if any(marker in errors for marker in _NO_DEVICE_MARKERS):
        return False, "no_subscribed_device"
    logger.warning(
        "job_alert_test_not_sent",
        extra={"user_id": str(user.id), "http_status": result.get("http_status")},
    )
    return False, "provider_error"


@transaction.atomic
def record_receipts(
    *,
    user: User,
    partner: PartnerProfile,
    receipts: Iterable[Mapping[str, Any]],
) -> int:
    """Stamp `alerted_at` on this Partner's own offers the phone rang for. Returns how many.

    Only the first ring counts, so a replayed batch changes nothing. An offer id that is not this
    Partner's is ignored rather than refused: the phone cannot know whose offer it was shown in a
    shared-phone edge case, and a receipt is never worth failing the batch over.
    """

    by_offer: dict[uuid.UUID, datetime] = {}
    now = timezone.now()
    for receipt in receipts:
        offer_id = receipt.get("offer_id")
        alerted_at = receipt.get("alerted_at")
        if not isinstance(offer_id, uuid.UUID) or not isinstance(alerted_at, datetime):
            continue
        # A phone clock ahead of the server's must not record a ring in the future.
        by_offer[offer_id] = min(alerted_at, now)
    recorded = 0
    for offer_id, alerted_at in by_offer.items():
        recorded += PartnerOffer.objects.filter(
            id=offer_id, partner=partner, alerted_at__isnull=True
        ).update(alerted_at=alerted_at)
    # Only a build that rings by itself sends receipts, so the first one is what turns on judging
    # this phone by its rings, from now on: offers before it reached a build that could not say.
    setup, _ = PartnerJobAlertSetup.objects.select_for_update().get_or_create(user=user)
    if not setup.native_alerts:
        setup.native_alerts = True
        setup.native_alerts_since = now
        setup.save(update_fields=("native_alerts", "native_alerts_since", "updated_at"))
    return recorded

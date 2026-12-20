"""Online sessions and Redis-first presence coordination.

Going online, heartbeating, going offline, and the reconciliation sweep that ends sessions whose
Redis key has disappeared. The eligibility gate that only an approved, fully documented Partner may
pass lives here too, as does the coarse location capture that instant matching reads.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import cast

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from apps.assignments.models import DispatchOffer
from apps.identity.account_status import account_is_closing
from apps.identity.models import User
from apps.locations.models import ServiceArea
from apps.partners.dispatch import instant_status, off_today, phone_subscriptions
from apps.partners.exceptions import (
    PartnerEligibilityError,
    PartnerLocationStaleError,
    PartnerPresenceEndedError,
    PartnerPresenceError,
    PartnerPushSubscriptionConflictError,
)
from apps.partners.models import (
    PartnerApplication,
    PartnerLocation,
    PartnerOnlineSession,
    PartnerProfile,
    PartnerPushSubscription,
    PartnerServiceArea,
    PartnerShift,
)
from apps.partners.selectors import partner_profile_for_user, presence_cache_key

from .base import (
    COORDINATE_QUANTUM,
    _application_for_update,
    _base_application_is_complete,
    _latest_required_documents_are_approved,
)

logger = logging.getLogger(__name__)


def _assert_operational_eligibility(application: PartnerApplication) -> None:
    if (
        account_is_closing(application.partner.user_id)
        or application.status != PartnerApplication.Status.APPROVED
    ):
        raise PartnerEligibilityError("Only an approved Partner can go online.")
    if not _base_application_is_complete(application):
        raise PartnerEligibilityError("Your Partner eligibility configuration is incomplete.")
    if not _latest_required_documents_are_approved(application):
        raise PartnerEligibilityError("Your required identity documents are not approved.")


def _presence_payload(session: PartnerOnlineSession) -> dict[str, str]:
    return {
        "session_id": str(session.id),
        "partner_id": str(session.partner_id),
        "service_area_id": str(session.service_area_id),
        "heartbeat_at": timezone.now().isoformat(),
    }


def partner_reachable_on_phone(partner_id: uuid.UUID) -> bool:
    """Whether a push can reach this Partner's phone with the app closed.

    True only when the phone app receives push through OneSignal and the Partner has a live,
    opted-in phone subscription. It is what lets presence outlive the screen: a Partner whose
    phone rings for an offer does not need the app open to be offered one.
    """

    return phone_subscriptions().filter(partner_id=partner_id).exists()


def _presence_ttl_seconds(partner_id: uuid.UUID) -> int:
    """How long presence survives without a heartbeat.

    A browser, or a phone push cannot reach, keeps the short TTL: nothing can tell that
    Partner about an offer once the screen is gone. A phone push can reach stays online in
    the background until the Partner has not opened the app for the background TTL.
    """

    if partner_reachable_on_phone(partner_id):
        return int(settings.PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS)
    return int(settings.PARTNER_PRESENCE_TTL_SECONDS)


def _publish_presence(session: PartnerOnlineSession) -> None:
    try:
        cache.set(
            presence_cache_key(session.partner_id),
            _presence_payload(session),
            timeout=_presence_ttl_seconds(session.partner_id),
        )
    except Exception as exc:
        raise PartnerPresenceError(
            "Instant availability is temporarily unavailable. Try again.",
            retryable=True,
        ) from exc


def _working_area_link(
    *,
    partner_id: uuid.UUID,
    requested_id: uuid.UUID | None,
) -> PartnerServiceArea:
    """The area an online session is recorded in, chosen here rather than by the Partner.

    Offers reach a Partner from every area they hold (`assignments.ranking`), so the session's
    area is a record, not a filter, and the app no longer asks for it. An area an older app build
    sends is kept when it is one of the Partner's own. Anything else is replaced by the Partner's
    first area instead of refused: those builds pre-selected the first area on the whole platform,
    which was not the Partner's, so the refusal stopped Partners going online in their own area.
    """

    links = list(
        PartnerServiceArea.objects.select_related("service_area")
        .filter(partner_id=partner_id, is_active=True, service_area__is_active=True)
        .order_by("enabled_at", "id")
    )
    if not links:
        raise PartnerEligibilityError(
            "You do not have a working area yet. We will add one when your area opens.",
        )
    return next((link for link in links if link.service_area_id == requested_id), links[0])


#: How far ahead of the server a phone's capture time may run. The app converts capture times to
#: server time with the offset it keeps from `server_now`, so more than this is a broken clock.
_CAPTURE_CLOCK_SKEW = timedelta(seconds=60)


@dataclass(frozen=True)
class _LocationFix:
    latitude: Decimal
    longitude: Decimal
    accuracy_m: int
    consent_version: str
    captured_at: datetime
    #: False for a client that sent no capture time (the web, older app builds): its fix was read
    #: just before the request, so it is stamped now and always replaces the stored one, as before.
    reported_capture_time: bool


def _capture_time(captured_at: datetime | None, now: datetime) -> datetime | None:
    """When a fix was taken, or None when it cannot count as the Partner's live position.

    A fix older than `PARTNER_LOCATION_STALE_SECONDS`, or stamped by a clock running ahead, is a
    replayed or cached reading. It is never recorded, so it can never make a Partner look fresh.
    A capture time slightly ahead is clamped to now, which is what dispatch freshness expects.
    """

    if captured_at is None:
        return now
    if captured_at > now + _CAPTURE_CLOCK_SKEW:
        return None
    if now - captured_at > timedelta(seconds=settings.PARTNER_LOCATION_STALE_SECONDS):
        return None
    return min(captured_at, now)


def _record_location(
    *, partner: PartnerProfile, service_area: ServiceArea, fix: _LocationFix
) -> bool:
    """Store a fix unless the one on record was captured later. Returns whether it was stored.

    Callers hold the Partner's application row lock (`_application_for_update`), so two updates
    from one Partner never interleave here. A delayed, repeated or out-of-order update is
    therefore accepted and changes nothing, instead of moving the Partner back in time.
    """

    stored_at = (
        PartnerLocation.objects.filter(partner=partner)
        .values_list("captured_at", flat=True)
        .first()
    )
    if fix.reported_capture_time and stored_at is not None and stored_at >= fix.captured_at:
        return False
    PartnerLocation.objects.update_or_create(
        partner=partner,
        defaults={
            "service_area": service_area,
            "latitude": fix.latitude.quantize(COORDINATE_QUANTUM, rounding=ROUND_HALF_UP),
            "longitude": fix.longitude.quantize(COORDINATE_QUANTUM, rounding=ROUND_HALF_UP),
            "accuracy_m": fix.accuracy_m,
            "purpose": PartnerLocation.Purpose.INSTANT_MATCHING,
            "consent_version": fix.consent_version,
            "captured_at": fix.captured_at,
        },
    )
    return True


def _assert_accurate(accuracy_m: int) -> None:
    if not 0 < accuracy_m <= settings.PARTNER_LOCATION_MAX_ACCURACY_METERS:
        raise PartnerPresenceError("Location accuracy is too low. Move outside and try again.")


def go_online(
    *,
    user: User,
    latitude: Decimal,
    longitude: Decimal,
    accuracy_m: int,
    consent_version: str,
    service_area_id: uuid.UUID | None = None,
    captured_at: datetime | None = None,
) -> PartnerOnlineSession:
    _assert_accurate(accuracy_m)
    now = timezone.now()
    fix_time = _capture_time(captured_at, now)
    if fix_time is None:
        # Going online promises live work nearby, so it needs a live position, never an old one.
        raise PartnerLocationStaleError
    fix = _LocationFix(
        latitude=latitude,
        longitude=longitude,
        accuracy_m=accuracy_m,
        consent_version=consent_version,
        captured_at=fix_time,
        reported_capture_time=captured_at is not None,
    )
    with transaction.atomic():
        application = _application_for_update(user)
        _assert_operational_eligibility(application)
        area_link = _working_area_link(
            partner_id=application.partner_id,
            requested_id=service_area_id,
        )

        current = (
            PartnerOnlineSession.objects.select_for_update()
            .filter(partner=application.partner, ended_at__isnull=True)
            .first()
        )
        if current is not None:
            current.ended_at = now
            current.end_reason = PartnerOnlineSession.EndReason.REPLACED
            current.save(update_fields=("ended_at", "end_reason"))

        _record_location(partner=application.partner, service_area=area_link.service_area, fix=fix)
        session = PartnerOnlineSession.objects.create(
            partner=application.partner,
            service_area=area_link.service_area,
            started_at=now,
            last_persisted_heartbeat_at=now,
        )

    try:
        _publish_presence(session)
    except PartnerPresenceError:
        PartnerOnlineSession.objects.filter(pk=session.pk, ended_at__isnull=True).update(
            ended_at=timezone.now(),
            end_reason=PartnerOnlineSession.EndReason.PRESENCE_EXPIRED,
        )
        raise
    return session


def _presence_is_held(session: PartnerOnlineSession) -> bool:
    """Whether the Redis presence key still belongs to this session."""

    try:
        payload = cache.get(presence_cache_key(session.partner_id))
    except Exception as exc:
        raise PartnerPresenceError(
            "Instant availability is temporarily unavailable. Try again.",
            retryable=True,
        ) from exc
    return isinstance(payload, dict) and str(payload.get("session_id")) == str(session.id)


def _live_session(*, partner_id: uuid.UUID, session_id: uuid.UUID) -> PartnerOnlineSession:
    """The Partner's open session, or `PartnerPresenceEndedError` saying why it is over.

    A session whose presence key has lapsed, or now names another session, is over even if the
    reconciliation sweep has not closed its row yet: a late heartbeat must not bring it back.
    The sweep closes the row within a minute and tells a phone Partner they went offline.
    """

    session = (
        PartnerOnlineSession.objects.filter(id=session_id, partner_id=partner_id)
        .select_related("partner", "service_area")
        .first()
    )
    if session is None:
        raise PartnerPresenceEndedError(end_reason=None)
    if session.ended_at is not None:
        raise PartnerPresenceEndedError(end_reason=session.end_reason)
    if not _presence_is_held(session):
        raise PartnerPresenceEndedError(end_reason=PartnerOnlineSession.EndReason.PRESENCE_EXPIRED)
    return session


def _heartbeat_fix(
    *,
    latitude: Decimal | None,
    longitude: Decimal | None,
    accuracy_m: int | None,
    consent_version: str | None,
    captured_at: datetime | None,
) -> _LocationFix | None:
    """The fix a heartbeat carries, or None when it carries none that can count as live.

    A heartbeat without coordinates only keeps the session alive; it never freshens the
    location. A stale or future-dated fix is treated the same way, so the device is still known
    to be reachable while dispatch keeps seeing the last genuinely fresh position.
    """

    location_values = (latitude, longitude, accuracy_m, consent_version)
    if all(value is None for value in location_values):
        if captured_at is not None:
            raise PartnerPresenceError("A capture time needs a location.")
        return None
    if any(value is None for value in location_values):
        raise PartnerPresenceError("A location refresh is incomplete.")
    _assert_accurate(cast(int, accuracy_m))
    fix_time = _capture_time(captured_at, timezone.now())
    if fix_time is None:
        return None
    return _LocationFix(
        latitude=cast(Decimal, latitude),
        longitude=cast(Decimal, longitude),
        accuracy_m=cast(int, accuracy_m),
        consent_version=cast(str, consent_version),
        captured_at=fix_time,
        reported_capture_time=captured_at is not None,
    )


@transaction.atomic
def heartbeat_presence(
    *,
    user: User,
    session_id: uuid.UUID,
    latitude: Decimal | None = None,
    longitude: Decimal | None = None,
    accuracy_m: int | None = None,
    consent_version: str | None = None,
    captured_at: datetime | None = None,
) -> PartnerOnlineSession:
    """Keep an online session alive, and record the fix it carries when that fix is live.

    Each heartbeat renews presence for the full TTL, so a phone reporting in the background stays
    online for as long as it keeps reporting; the background TTL only ends a session that has
    gone quiet. Location freshness is separate and never stretched: dispatch still needs a fix
    no older than `PARTNER_LOCATION_STALE_SECONDS`.
    """

    # Atomic because `_application_for_update` takes a row lock, and Django
    # refuses `select_for_update` in autocommit. Its absence here made every
    # heartbeat a 500 while `go_online` and `go_offline`, which open one,
    # worked — so presence could be entered and never held.
    application = _application_for_update(user)
    _assert_operational_eligibility(application)
    session = _live_session(partner_id=application.partner_id, session_id=session_id)
    fix = _heartbeat_fix(
        latitude=latitude,
        longitude=longitude,
        accuracy_m=accuracy_m,
        consent_version=consent_version,
        captured_at=captured_at,
    )
    if fix is not None:
        _record_location(partner=application.partner, service_area=session.service_area, fix=fix)
    _publish_presence(session)

    persistence_cutoff = timezone.now() - timedelta(
        seconds=settings.PARTNER_PRESENCE_DB_TOUCH_SECONDS,
    )
    if session.last_persisted_heartbeat_at <= persistence_cutoff:
        now = timezone.now()
        PartnerOnlineSession.objects.filter(
            pk=session.pk,
            ended_at__isnull=True,
            last_persisted_heartbeat_at__lte=persistence_cutoff,
        ).update(last_persisted_heartbeat_at=now)
        session.last_persisted_heartbeat_at = now
    return session


@transaction.atomic
def go_offline(*, user: User, session_id: uuid.UUID) -> None:
    application = _application_for_update(user)
    now = timezone.now()
    session = (
        PartnerOnlineSession.objects.select_for_update()
        .filter(id=session_id, partner=application.partner)
        .first()
    )
    if session is not None and session.ended_at is None:
        session.ended_at = now
        session.end_reason = PartnerOnlineSession.EndReason.PARTNER_OFFLINE
        session.save(update_fields=("ended_at", "end_reason"))
        _release_live_instant_offers(partner_id=application.partner_id, now=now)

    try:
        cache.delete(presence_cache_key(application.partner_id))
    except Exception as exc:
        raise PartnerPresenceError(
            "Offline status is saved, but presence cleanup is still retrying.",
            retryable=True,
        ) from exc


def _release_live_instant_offers(*, partner_id: uuid.UUID, now: datetime) -> None:
    """A partner who goes offline cannot accept, so the customer's search moves on now.

    Their unanswered instant offers are closed at once instead of running out their 30 seconds;
    the dispatch reconcile then expires them and offers the job to the next candidate. Accepting
    is refused for an expired offer, so a late tap from another device cannot revive it. An
    offer for a scheduled job (made by Operations) does not depend on being online and stays.
    """
    from apps.assignments.models import PartnerOffer  # noqa: PLC0415
    from apps.carts.models import BookingGroup  # noqa: PLC0415

    live = PartnerOffer.objects.filter(
        partner_id=partner_id,
        status=PartnerOffer.Status.OFFERED,
        fulfilment_unit__booking_group__booking_mode=BookingGroup.BookingMode.INSTANT,
        expires_at__gt=now,
    )
    group_ids = {
        str(group_id)
        for group_id in live.values_list("fulfilment_unit__booking_group_id", flat=True)
        if group_id is not None
    }
    if not group_ids:
        return
    live.update(expires_at=now)

    def _reconcile() -> None:
        from apps.assignments.tasks import reconcile_one_booking_group_dispatch  # noqa: PLC0415

        for group_id in group_ids:
            try:
                reconcile_one_booking_group_dispatch.delay(group_id)
            except Exception:
                # The ten-second dispatch sweep picks the group up anyway.
                logger.warning("offer_release_enqueue_failed", extra={"group_id": group_id})

    transaction.on_commit(_reconcile)


def _tell_partner_they_are_offline(
    *, partner: PartnerProfile, session_id: uuid.UUID, reason: str
) -> None:
    """In-app notice, copied to the phone, so going offline is never silent."""

    if partner.user_id is None:
        return
    from apps.notifications.services import request_notification  # noqa: PLC0415

    try:
        request_notification(
            recipient_id=partner.user_id,
            purpose="partner.presence_ended",
            channel="IN_APP",
            audience="PARTNER",
            template_code="partner_went_offline",
            context={"reason": reason},
            idempotency_key=f"presence-ended:{session_id}",
        )
    except Exception:
        # Ending the session is the fact that matters; the notice must not undo it.
        logger.exception("partner_offline_notice_failed", extra={"session_id": str(session_id)})


def end_presence_after_missed_offers(*, partner_id: uuid.UUID) -> bool:
    """Take a Partner offline once they let `PARTNER_MAX_CONSECUTIVE_MISSED_OFFERS` offers lapse.

    Staying online in the background is only fair to Customers if a Partner who is not
    answering stops being offered work. Only offers made during the current session count, so
    going online again starts a clean slate. Returns whether a session was ended.
    """

    # Local: `assignments` builds on `partners`, so a module-level import would cycle.
    from apps.assignments.models import PartnerOffer  # noqa: PLC0415
    from apps.notifications.models import NotificationIntent  # noqa: PLC0415

    limit = int(settings.PARTNER_MAX_CONSECUTIVE_MISSED_OFFERS)
    if limit <= 0:
        return False
    session = (
        PartnerOnlineSession.objects.select_for_update()
        .filter(partner_id=partner_id, ended_at__isnull=True)
        .select_related("partner")
        .first()
    )
    if session is None:
        return False
    offers = list(
        PartnerOffer.objects.filter(
            partner_id=partner_id,
            fulfilment_unit__isnull=False,
            created_at__gte=session.started_at,
        )
        .order_by("-created_at", "-id")
        .values_list("id", "status")[: limit * 5]
    )
    # An offer whose alert the platform failed to deliver (provider failure, kill switch) is not
    # the partner's miss: it neither counts towards the limit nor breaks the streak.
    undelivered = set(
        NotificationIntent.objects.filter(
            idempotency_key__in=[f"offer-created:{offer_id}" for offer_id, _ in offers],
            status__in=(NotificationIntent.Status.FAILED, NotificationIntent.Status.SUPPRESSED),
        ).values_list("idempotency_key", flat=True)
    )
    recent = [
        status for offer_id, status in offers if f"offer-created:{offer_id}" not in undelivered
    ][:limit]
    if len(recent) < limit or any(status != PartnerOffer.Status.EXPIRED for status in recent):
        return False
    session.ended_at = timezone.now()
    session.end_reason = PartnerOnlineSession.EndReason.MISSED_OFFERS
    session.save(update_fields=("ended_at", "end_reason"))
    try:
        cache.delete(presence_cache_key(partner_id))
    except Exception:
        logger.warning("presence_cache_delete_failed", extra={"partner_id": str(partner_id)})
    logger.info(
        "partner_presence_ended_missed_offers",
        extra={"partner_id": str(partner_id), "session_id": str(session.id), "missed": limit},
    )
    _tell_partner_they_are_offline(
        partner=session.partner,
        session_id=session.id,
        reason=f"You missed {limit} job offers in a row.",
    )
    return True


def expire_missing_presence_sessions(*, batch_size: int = 500) -> int:
    sessions = list(
        PartnerOnlineSession.objects.filter(ended_at__isnull=True)
        .order_by("started_at")
        .only("id", "partner_id")[:batch_size],
    )
    expired_ids: list[uuid.UUID] = []
    try:
        for session in sessions:
            payload = cache.get(presence_cache_key(session.partner_id))
            if not isinstance(payload, dict) or str(payload.get("session_id")) != str(session.id):
                expired_ids.append(session.id)
    except Exception as exc:
        raise PartnerPresenceError(
            "Presence reconciliation is temporarily unavailable.",
            retryable=True,
        ) from exc
    if not expired_ids:
        return 0
    ended = PartnerOnlineSession.objects.filter(
        id__in=expired_ids,
        ended_at__isnull=True,
    ).update(
        ended_at=timezone.now(),
        end_reason=PartnerOnlineSession.EndReason.PRESENCE_EXPIRED,
    )
    # A phone Partner was online in the background, so they would not notice being dropped.
    # A browser Partner closed the tab; telling them is noise, so they are not told.
    # A phone reporting its location in the background renews presence with every report, so
    # only a phone that stopped reporting (and was not opened) for the whole TTL gets here.
    hours = max(1, int(settings.PARTNER_PRESENCE_BACKGROUND_TTL_SECONDS) // 3600)
    for session in PartnerOnlineSession.objects.filter(
        id__in=expired_ids,
        end_reason=PartnerOnlineSession.EndReason.PRESENCE_EXPIRED,
    ).select_related("partner"):
        if partner_reachable_on_phone(session.partner_id):
            _tell_partner_they_are_offline(
                partner=session.partner,
                session_id=session.id,
                reason=f"We had not heard from your phone for {hours} hours.",
            )
    return ended


def remind_partners_to_refresh_location(*, batch_size: int = 500) -> int:
    """Tell a phone Partner, once, that their location has stopped arriving.

    Online in the background, the app reports a fix every ten minutes or so. When none has
    arrived for `PARTNER_LOCATION_REMINDER_SECONDS` (Android stopped the app, location was
    switched off), instant jobs are about to stop reaching them at
    `PARTNER_LOCATION_STALE_SECONDS`. The idempotency key names the fix that went quiet, so a
    Partner whose updates keep arriving is never reminded, one incident is reminded once, and a
    later incident is reminded again. A Partner who could not get instant jobs anyway (paused
    after missed visits, or on a day off in every area) is not told to refresh. Returns how many
    reminders were newly requested.
    """

    from apps.notifications.models import NotificationIntent  # noqa: PLC0415
    from apps.notifications.services import request_notification  # noqa: PLC0415

    now = timezone.now()
    quiet_since = now - timedelta(seconds=settings.PARTNER_LOCATION_REMINDER_SECONDS)
    sessions = list(
        PartnerOnlineSession.objects.filter(
            ended_at__isnull=True,
            partner__latest_location__captured_at__lte=quiet_since,
            partner_id__in=phone_subscriptions().values("partner_id"),
            partner__user__isnull=False,
        )
        .exclude(partner__instant_paused_until__gt=now)
        .select_related("partner", "partner__latest_location")
        .order_by("started_at")[:batch_size]
    )
    keys = {
        session.id: (
            f"location-refresh:{session.id}:"
            f"{int(session.partner.latest_location.captured_at.timestamp())}"
        )
        for session in sessions
    }
    already = set(
        NotificationIntent.objects.filter(idempotency_key__in=keys.values()).values_list(
            "idempotency_key", flat=True
        )
    )
    sent = 0
    for session in sessions:
        key = keys[session.id]
        if key in already or off_today(session.partner, now):
            continue
        try:
            request_notification(
                recipient_id=session.partner.user_id,
                purpose="partner.location_refresh",
                channel="IN_APP",
                audience="PARTNER",
                template_code="partner_location_refresh",
                idempotency_key=key,
            )
        except Exception:
            # One Partner's failed notice must not stop the others' reminders.
            logger.exception(
                "partner_location_reminder_failed", extra={"session_id": str(session.id)}
            )
            continue
        sent += 1
    return sent


def expire_expired_shifts() -> int:
    """Reconcile partner shifts: expire shifts past scheduled_end_at or idle beyond threshold."""
    now = timezone.now()

    # 1. Scheduled expiry (shift duration finished)
    scheduled_expired = PartnerShift.objects.filter(
        ended_at__isnull=True,
        scheduled_end_at__lte=now,
    ).update(
        ended_at=now,
        end_reason=PartnerShift.EndReason.SHIFT_EXPIRED,
    )

    # 2. Safety idle check: only expire if partner has been inactive beyond threshold
    # and has NO pending dispatch offers
    idle_minutes = getattr(settings, "PARTNER_SHIFT_MAX_IDLE_MINUTES", 30)
    idle_cutoff = now - timedelta(minutes=idle_minutes)

    partners_with_pending_offers = set(
        DispatchOffer.objects.filter(
            status=DispatchOffer.Status.PENDING,
        ).values_list("partner_id", flat=True)
    )

    idle_expired = (
        PartnerShift.objects.filter(
            ended_at__isnull=True,
            last_active_at__lte=idle_cutoff,
        )
        .exclude(partner_id__in=partners_with_pending_offers)
        .update(
            ended_at=now,
            end_reason=PartnerShift.EndReason.IDLE_EXPIRED,
        )
    )

    # 3. Consecutive missed offers check
    max_missed = getattr(settings, "MAX_CONSECUTIVE_MISSED_OFFERS", 3)
    missed_expired = 0
    active_shifts = PartnerShift.objects.filter(ended_at__isnull=True).select_related("partner")
    for shift in active_shifts:
        recent_offers = list(
            DispatchOffer.objects.filter(
                partner=shift.partner,
                offered_at__gte=shift.started_at,
            ).order_by("-offered_at")[:max_missed]
        )
        if len(recent_offers) >= max_missed and all(
            offer.status in (DispatchOffer.Status.EXPIRED, DispatchOffer.Status.DECLINED)
            for offer in recent_offers
        ):
            shift.ended_at = now
            shift.end_reason = PartnerShift.EndReason.MISSED_OFFERS
            shift.save(update_fields=("ended_at", "end_reason"))
            missed_expired += 1
            logger.info(
                "shift_ended_missed_offers",
                extra={
                    "partner_id": str(shift.partner_id),
                    "shift_id": str(shift.id),
                    "missed_count": len(recent_offers),
                },
            )

    return scheduled_expired + idle_expired + missed_expired


def sync_partner_push_subscription(
    *,
    user: User,
    onesignal_subscription_id: str,
    platform: str = PartnerPushSubscription.Platform.WEB,
    user_agent: str = "",
    is_active: bool = True,
    opted_in: bool = True,
    permission_state: str = "",
    action: str = "sync",
) -> tuple[PartnerPushSubscription, bool, bool]:
    """Upsert PartnerPushSubscription and evaluate partner instant eligibility.

    Returns:
        tuple[PartnerPushSubscription, bool, bool]: (subscription, instant_eligible, created)
    """
    clean_sub_id = (onesignal_subscription_id or "").strip()
    if not clean_sub_id:
        raise PartnerPushSubscriptionConflictError("Subscription ID cannot be empty.")

    profile = getattr(user, "partner_profile", None)
    if profile is None:
        profile = partner_profile_for_user(user)
    if profile is None:
        raise PartnerEligibilityError("Partner profile was not found.")

    # A OneSignal subscription belongs to the browser or phone, not to a person: when another
    # Partner signs in on that device, `OneSignal.login` moves it to them, and this row follows.
    # Refusing it left the new account unreachable for the life of the device. Pushes are
    # addressed by user id at OneSignal, so moving this row cannot redirect anyone's messages.
    existing = PartnerPushSubscription.objects.filter(
        onesignal_subscription_id=clean_sub_id,
    ).first()
    if existing and existing.user_id != user.id:
        logger.info(
            "push_subscription_reassigned",
            extra={
                "request_user_id": str(user.id),
                "previous_user_id": str(existing.user_id),
                "subscription_id": clean_sub_id,
            },
        )

    # The browser logs in to OneSignal as the user id and pushes target that alias.
    partner_external_id = str(user.id)
    now = timezone.now()

    # Determine effective active status
    is_deactivate = action == "deactivate"
    effective_opted_in = False if is_deactivate else bool(opted_in)
    effective_is_active = bool(
        not is_deactivate
        and is_active
        and effective_opted_in
        and permission_state.lower() != "denied"
    )

    with transaction.atomic():
        # Replace older active WEB subscriptions for this partner if activating a new one
        if effective_is_active and platform == PartnerPushSubscription.Platform.WEB:
            PartnerPushSubscription.objects.filter(
                partner=profile,
                platform=PartnerPushSubscription.Platform.WEB,
                is_active=True,
            ).exclude(onesignal_subscription_id=clean_sub_id).update(
                is_active=False,
                updated_at=now,
            )

        subscription, created = PartnerPushSubscription.objects.update_or_create(
            onesignal_subscription_id=clean_sub_id,
            defaults={
                "partner": profile,
                "user": user,
                "onesignal_external_id": partner_external_id,
                "platform": platform,
                "user_agent": user_agent,
                "is_active": effective_is_active,
                "opted_in": effective_opted_in,
                "permission_state": permission_state,
                "last_verified_at": now,
                "last_sync_attempt_at": now,
                "last_sync_status": "SUCCESS",
                "last_sync_error": "",
            },
        )

    log_event = (
        "push_subscription_registered" if effective_is_active else "push_subscription_deactivated"
    )
    logger.info(
        log_event,
        extra={
            "partner_id": str(profile.id),
            "subscription_id": clean_sub_id,
            "platform": platform,
            "is_active": effective_is_active,
            "opted_in": effective_opted_in,
            "permission_state": permission_state,
            "is_created": created,
        },
    )

    instant_eligible = instant_status(profile) is None
    return subscription, instant_eligible, created

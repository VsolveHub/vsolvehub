"""Copy a notice onto WhatsApp or SMS: the one place that decides whether a copy goes.

## How a notice reaches a phone

1. Domain code writes a notice exactly as before (`request_notification`, in-app or push).
2. `signals.route_notice_to_message_channels` sees it once it is delivered to the feed (or, for a
   push-only notice, once it is written) and schedules `tasks.send_channel_copy`.
3. That task calls `send_copy` here, which records one copy per channel the notice goes out on
   (`channel_plan.routes_for`: WhatsApp, SMS, or both) as its own `NotificationIntent` and hands
   each to `whatsapp` or `sms`.

Each copy's idempotency key is derived from the source notice's id and its channel, so one notice
can produce at most one WhatsApp and one SMS message however many times the task runs.

## Link values

A customer booking message carries the booking's status link (`channel_plan.STATUS_LINK`), which
ends in `BookingGroup.tracking_code`. No notice writer has to know that: when a route asks for
`tracking_code` and the notice targets a `BOOKING_GROUP`, the copy's context gets it here, so every
booking notice gains the link without its caller changing.

## The gates, in order

1. **The table.** Only template codes in `channel_plan.PLAN` are copied.
2. **The channel is on for this deployment** (`WHATSAPP_ENABLED`, `SMS_NOTIFICATIONS_ENABLED`).
   Off records nothing at all: a deployment that does not send a channel should not fill the
   table with a suppressed row for every notice.
3. **The audience has a phone to reach.** Operations notices stay in the console.
4. **The kill switches and mutes** in `request_notification`, recorded as suppressed.
5. **Opt-in, WhatsApp only.** Recorded as suppressed (`whatsapp_not_opted_in`).
6. **Freshness.** A copy that is sent late is worse than none: "your professional is on the way"
   an hour after they arrived. Past `STALE_AFTER` the copy is recorded as skipped.
"""

import re
from datetime import timedelta
from typing import Final
from uuid import UUID

from django.conf import settings
from django.utils import timezone

from .channel_plan import (
    LINK_VALUES,
    PARTNER_JOB_LINK,
    PARTNER_WORK_LINK,
    STATUS_LINK,
    Route,
    routes_for,
)
from .models import NotificationDelivery, NotificationIntent
from .outcomes import FAILED, RETRY, SENT, SKIPPED
from .services import record_delivery_attempt, request_notification
from .sms import deliver_sms_intent
from .templates_registry import registered_template_codes
from .whatsapp import deliver_whatsapp_intent, has_opted_in

__all__ = [
    "STALE_AFTER",
    "any_channel_enabled",
    "channel_enabled",
    "copy_notice",
    "is_copy_source",
    "send_copy",
]

#: Which outcome a notice's copies add up to: one still worth retrying makes the whole task retry
#: (the copies already sent are not sent again), then any that went, then any refused for good.
_OUTCOME_PRIORITY: Final[tuple[str, ...]] = (RETRY, SENT, FAILED, SKIPPED)

Channel = NotificationIntent.Channel

#: How late a copy may still go. SMS carries the moment-to-moment updates; WhatsApp the records.
STALE_AFTER: Final[dict[str, timedelta]] = {
    Channel.SMS: timedelta(minutes=30),
    Channel.WHATSAPP: timedelta(hours=24),
}

_AUDIENCES_WITH_A_PHONE: Final[frozenset[str]] = frozenset(
    {NotificationIntent.Audience.CUSTOMER, NotificationIntent.Audience.PARTNER}
)


def channel_enabled(channel: str) -> bool:
    if channel == Channel.WHATSAPP:
        return bool(settings.WHATSAPP_ENABLED)
    if channel == Channel.SMS:
        return bool(settings.SMS_NOTIFICATIONS_ENABLED)
    return False


def any_channel_enabled() -> bool:
    return channel_enabled(Channel.WHATSAPP) or channel_enabled(Channel.SMS)


def is_copy_source(intent: NotificationIntent) -> bool:
    """Whether this notice is the one a copy is made from.

    A notice in the in-app registry is copied from its in-app row; a push-only notice (no feed
    copy exists) from its push row. Never both, so a notice written on two channels cannot send
    two WhatsApp messages.
    """

    if not routes_for(intent.template_code):
        return False
    if intent.template_code in registered_template_codes():
        return intent.channel == Channel.IN_APP
    return intent.channel == Channel.PUSH


def _route_values(route: Route) -> set[str]:
    values = set(route.variables)
    if route.button is not None:
        values.add(route.button.value)
    return values


def _copy_context(source: NotificationIntent, route: Route) -> dict[str, object]:
    """The source's values, plus the link values the route asks for (`channel_plan.LINK_VALUES`).

    A route that needs `tracking_code` on a notice that does not target a booking gets nothing
    added: the channel module then records the copy as skipped for a missing value, which is the
    honest outcome, rather than sending a message with a broken link.
    """

    context = dict(source.context or {})
    wanted = _route_values(route) & set(LINK_VALUES)
    if (
        wanted & {"tracking_code", "status_url"}
        and not context.get("tracking_code")
        and context.get("target_kind") == "BOOKING_GROUP"
        and context.get("target_id")
    ):
        # Imported here: `carts` sends notices through this app, so a module-level import would
        # be a cycle. The code is made once per booking and kept on it.
        from apps.carts.tracking import booking_tracking_code  # noqa: PLC0415

        context["tracking_code"] = booking_tracking_code(UUID(str(context["target_id"])))
    context.update(_sms_values(context, wanted))
    return context


#: "9:00 am", as `fulfilment.visit_notices` writes a time.
_CLOCK = re.compile(r"^\s*(\d{1,2}):(\d{2})\s*([ap]m)\s*$", re.IGNORECASE)
#: Said when a notice names nobody: one word, so it fits the `alphanumeric` tag.
_NO_NAME = "Professional"


def _first_name(name: object) -> str:
    """The first word of a name, letters and digits only (DLT `alphanumeric`)."""

    words = str(name or "").split()
    if not words or str(name).lower().startswith("your professional"):
        return _NO_NAME
    return re.sub(r"[^A-Za-z0-9]", "", words[0]) or _NO_NAME


def _sms_values(context: dict[str, object], wanted: set[str]) -> dict[str, str]:
    """The SMS values, each made to fit its DLT tag (`channel_plan.DLT_TAGS`).

    A value that cannot be made — no booking code for a link, no time to split — is left out, and
    the SMS is recorded as skipped for it rather than sent with a hole.
    """

    values: dict[str, str] = {}
    if "status_url" in wanted and context.get("tracking_code"):
        values["status_url"] = f"{STATUS_LINK}{context['tracking_code']}"
    if "job_url" in wanted:
        booking = context.get("target_id") if context.get("target_kind") == "BOOKING" else None
        values["job_url"] = f"{PARTNER_JOB_LINK}{booking}" if booking else PARTNER_WORK_LINK
    if "first_name" in wanted:
        values["first_name"] = _first_name(context.get("partner_name"))
    clock = _CLOCK.match(str(context.get("time") or ""))
    if clock and wanted & {"hour", "minute", "ampm"}:
        values["hour"] = str(int(clock.group(1)))
        values["minute"] = clock.group(2)
        values["ampm"] = clock.group(3).upper()
    return values


def copy_notice(source: NotificationIntent, route: Route) -> NotificationIntent | None:
    """Record the copy of `source` on `route`'s channel, or `None` when no copy is due at all.

    Returns the existing copy if one was recorded already. A copy that may not go comes back
    `SUPPRESSED`, with the reason.
    """

    if not is_copy_source(source) or not channel_enabled(route.channel):
        return None
    if source.audience not in _AUDIENCES_WITH_A_PHONE:
        return None
    copy = request_notification(
        recipient_id=source.recipient_id,
        purpose=source.purpose,
        channel=route.channel,
        audience=source.audience,
        template_code=source.template_code,
        context=_copy_context(source, route),
        idempotency_key=f"{route.channel.lower()}-copy:{source.id}",
    )
    if copy.status != NotificationIntent.Status.PENDING or copy.attempts:
        return copy
    if route.channel == Channel.WHATSAPP and not has_opted_in(copy.recipient):
        copy.status = NotificationIntent.Status.SUPPRESSED
        copy.suppressed_reason = "whatsapp_not_opted_in"
        copy.save(update_fields=("status", "suppressed_reason", "updated_at"))
    return copy


def _send_one(source: NotificationIntent, route: Route) -> str:
    copy = copy_notice(source, route)
    if copy is None or copy.status != NotificationIntent.Status.PENDING:
        return SKIPPED
    if timezone.now() - source.created_at > STALE_AFTER[copy.channel]:
        record_delivery_attempt(
            intent_id=copy.id,
            provider=copy.channel.lower(),
            status=NotificationDelivery.Status.SKIPPED,
            failure_code="stale",
        )
        return SKIPPED
    if copy.channel == Channel.WHATSAPP:
        return deliver_whatsapp_intent(intent_id=copy.id)
    return deliver_sms_intent(intent_id=copy.id)


def send_copy(*, source_intent_id: UUID) -> str:
    """Record and send every copy of one notice. Returns an outcome from `outcomes`.

    One outcome for all of them, by `_OUTCOME_PRIORITY`: the task retries if any copy is worth
    retrying, and a retry sends only the copies still pending.
    """

    source = (
        NotificationIntent.objects.select_related("recipient").filter(id=source_intent_id).first()
    )
    if source is None:
        return SKIPPED
    outcomes = {_send_one(source, route) for route in routes_for(source.template_code)}
    return next((outcome for outcome in _OUTCOME_PRIORITY if outcome in outcomes), SKIPPED)

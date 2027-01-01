"""Copy for push intents the in-app registry does not know about.

These four codes are written with `channel="PUSH"` by assignments and fulfilment. The
in-app feed never renders them, so a missing row here would surface as a blank banner on
the phone. The owner signs this wording off in Phase 15.
"""

from dataclasses import dataclass

from apps.notifications.templates_registry import render_notification_leniently


class UnknownPushTemplateError(RuntimeError):
    """A PUSH `template_code` with no registered copy."""

    def __init__(self, template_code: str) -> None:
        super().__init__(f"No push template registered for {template_code!r}.")
        self.template_code = template_code


@dataclass(frozen=True, slots=True)
class PushCopy:
    title: str
    body: str
    target: dict[str, str] | None


@dataclass(frozen=True, slots=True)
class _Template:
    title: str
    body: str
    target_kind: str | None
    context_id_key: str | None


_TEMPLATES: dict[str, _Template] = {
    "partner_offer_created": _Template(
        title="New job offer",
        body="Open to see the job and accept before it expires.",
        target_kind="PARTNER_OFFERS",
        context_id_key="offer_id",
    ),
    "partner_dispatch_offer": _Template(
        title="New Instant job nearby",
        body="Tap to review and accept this ASAP booking.",
        target_kind="DISPATCH_OFFER",
        context_id_key="offer_id",
    ),
    "partner_job_assigned": _Template(
        title="New job for you",
        body="A customer is booking you for a job. We will confirm it once they pay.",
        target_kind="PARTNER_WORK",
        context_id_key="fulfilment_unit_id",
    ),
    "partner_job_cancelled": _Template(
        title="Job cancelled",
        body="A job you were holding has been cancelled.",
        target_kind="PARTNER_WORK",
        context_id_key="fulfilment_unit_id",
    ),
    "customer_booking_unstaffable": _Template(
        title="We could not find a professional",
        body="Open your booking to see your options.",
        target_kind=None,
        context_id_key=None,
    ),
}


#: Rides and Pick up & Drop (`apps.rides.notify`). Their wording is the one in
#: `notifications.templates_registry`; here is only what a tap opens: (kind, context id key).
_RIDER_RIDE = ("RIDE", "ride_id")
_CAPTAIN_OFFER = ("RIDE_OFFER", "offer_id")
_CAPTAIN_TRIP = ("CAPTAIN_TRIP", "ride_id")
_CAPTAIN_WALLET = ("CAPTAIN_WALLET", "duty_session_id")

_RIDES_TARGETS: dict[str, tuple[str, str]] = {
    "rides_offer_new": _CAPTAIN_OFFER,
    "parcel_offer_new": _CAPTAIN_OFFER,
    "rides_cancelled_captain": _CAPTAIN_TRIP,
    "rides_duty_ended_fee": _CAPTAIN_WALLET,
    "rides_captain_assigned": _RIDER_RIDE,
    "rides_captain_arrived": _RIDER_RIDE,
    "rides_no_captain_found": _RIDER_RIDE,
    "rides_finding_another_captain": _RIDER_RIDE,
    "rides_cancelled_by_operations": _RIDER_RIDE,
    "parcel_captain_assigned": _RIDER_RIDE,
    "parcel_captain_arrived": _RIDER_RIDE,
    "parcel_no_captain_found": _RIDER_RIDE,
    "parcel_picked_up": _RIDER_RIDE,
    "parcel_delivered": _RIDER_RIDE,
    "parcel_returning": _RIDER_RIDE,
    "parcel_returned": _RIDER_RIDE,
    "parcel_item_not_allowed": _RIDER_RIDE,
}


def registered_push_template_codes() -> tuple[str, ...]:
    return (*_TEMPLATES, *_RIDES_TARGETS)


def _target(kind: str, id_key: str, context: dict[str, object]) -> dict[str, str] | None:
    raw_id = context.get(id_key)
    if isinstance(raw_id, str) and raw_id:
        return {"kind": kind, "id": raw_id}
    return None


def render_push_template(*, template_code: str, context: dict[str, object]) -> PushCopy:
    if template_code in _RIDES_TARGETS:
        # Lenient, as the feed is: one stored notice missing a value must not stop the sweep.
        rendered = render_notification_leniently(template_code=template_code, context=context)
        kind, id_key = _RIDES_TARGETS[template_code]
        return PushCopy(rendered.title, rendered.body, _target(kind, id_key, context))
    template = _TEMPLATES.get(template_code)
    if template is None:
        raise UnknownPushTemplateError(template_code)
    target: dict[str, str] | None = None
    if template.target_kind and template.context_id_key:
        target = _target(template.target_kind, template.context_id_key, context)
    title, body = template.title, template.body
    if template_code == "partner_offer_created":
        title, body = _offer_copy(context, fallback=(title, body))
    return PushCopy(title=title, body=body, target=target)


def _rupees(paise: int) -> str:
    whole, rest = divmod(paise, 100)
    return f"₹{whole:,}" if rest == 0 else f"₹{whole:,}.{rest:02d}"


def _offer_copy(context: dict[str, object], *, fallback: tuple[str, str]) -> tuple[str, str]:
    """A job offer read off the lock screen: what, where and what the Partner gets.

    The same three facts the offer card leads with, so a Partner can answer from the alert
    without opening the app. Never the Customer's name or address: the offer has neither.
    An offer created before these keys were published keeps the general wording.
    """

    service = context.get("service_label")
    area = context.get("area")
    net = context.get("net_paise")
    if not isinstance(service, str) or not service:
        return fallback
    title = f"New job · {_rupees(net)} to you" if isinstance(net, int) and net > 0 else "New job"
    body = f"{service} · {area}" if isinstance(area, str) and area else service
    return title, body

"""Copy for push intents the in-app registry does not know about.

These four codes are written with `channel="PUSH"` by assignments and fulfilment. The
in-app feed never renders them, so a missing row here would surface as a blank banner on
the phone. The owner signs this wording off in Phase 15.
"""

from dataclasses import dataclass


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


def registered_push_template_codes() -> tuple[str, ...]:
    return tuple(_TEMPLATES)


def render_push_template(*, template_code: str, context: dict[str, object]) -> PushCopy:
    template = _TEMPLATES.get(template_code)
    if template is None:
        raise UnknownPushTemplateError(template_code)
    target: dict[str, str] | None = None
    if template.target_kind and template.context_id_key:
        raw_id = context.get(template.context_id_key)
        if isinstance(raw_id, str) and raw_id:
            target = {"kind": template.target_kind, "id": raw_id}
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

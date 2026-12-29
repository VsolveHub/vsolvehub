"""Stays monetisation: owner-contact unlocks for customers, listing limits and featured slots
for hosts.

Customers see every property, but not *who* or *exactly where*, until they unlock it. Each
customer has a few free unlocks; after that they buy a contact plan. Hosts list a few
properties free; paid plans raise the limit and some include featured slots; anyone can buy more
slots. Everything is decided here, in paise, on the server.
"""

from __future__ import annotations

import logging
import re
from datetime import timedelta
from typing import Any
from uuid import UUID

from django.contrib.auth import get_user_model
from django.db import models, transaction
from django.db.models.functions import MD5, Cast, Concat
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.commerce.providers import APPLE_PROVIDER_CODES
from apps.commerce.services.payments import initiate_standalone_payment_attempt
from apps.notifications.models import NotificationIntent
from apps.notifications.services import request_notification
from apps.partners.capabilities import has_approved_application
from apps.partners.models import PartnerProfile
from apps.stay.models import (
    Property,
    Room,
    StayContactPass,
    StayContactPlan,
    StayContactUnlock,
    StayFeaturedSlot,
    StayMonetizationSettings,
    StaySubscription,
    public_title,
)

logger = logging.getLogger(__name__)

_LIVE_PAYMENT = (
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.AUTHORIZED,
)
#: A slot may move to another property once in this window.
FEATURED_REASSIGN_COOLDOWN = timedelta(hours=24)


def _state_error(message: str, code: str, details: dict[str, Any] | None = None) -> Exception:
    from apps.stay.services import StayStateError  # noqa: PLC0415

    return StayStateError(message, code=code, details=details)


def get_settings() -> StayMonetizationSettings:
    row, _ = StayMonetizationSettings.objects.get_or_create(id=1)
    return row


# ---------------------------------------------------------------------------------------------
# Contact details typed into public text
# ---------------------------------------------------------------------------------------------

_PHONE = re.compile(r"(?:\+?91[\s-]*)?(?:\d[\s.-]*){10}")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_LINK = re.compile(r"(?:https?://|www\.)\S+|\b(?:wa\.me|t\.me)/\S+", re.IGNORECASE)


#: The audit action every Stays price, limit or tax change writes.
PRICING_CHANGE_ACTION = "stay.pricing.changed"


def _snapshot(instance: models.Model | None, fields: list[str]) -> dict[str, Any]:
    if instance is None:
        return {}
    values: dict[str, Any] = {}
    for name in fields:
        value = getattr(instance, name, None)
        values[name] = str(value.pk) if isinstance(value, models.Model) else value
    return values


def save_with_history(serializer: Any, *, actor: Any, object_type: str) -> Any:
    """Save an Operations edit and record who changed what, from what, to what.

    One audit row per save, listing only the fields whose value changed; nothing is written
    when nothing changed.
    """
    from apps.identity.services import record_access_event  # noqa: PLC0415

    fields = [name for name in serializer.fields if not serializer.fields[name].read_only]
    before = _snapshot(serializer.instance, fields)
    with transaction.atomic():
        instance = serializer.save()
        after = _snapshot(instance, fields)
        changes = {
            name: {"old": _jsonable(before.get(name)), "new": _jsonable(after.get(name))}
            for name in fields
            if before.get(name) != after.get(name)
        }
        if changes:
            record_access_event(
                actor=actor,
                subject_user=None,
                action=PRICING_CHANGE_ACTION,
                object_type=object_type,
                object_id=instance.pk if isinstance(instance.pk, UUID) else None,
                metadata={
                    "name": str(getattr(instance, "name", "") or object_type),
                    "changes": changes,
                },
            )
    return instance


def _jsonable(value: Any) -> Any:
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, (list, dict)):
        return value
    return str(value)


def gst_breakup(base_paise: int) -> dict[str, int]:
    """Price before GST, the GST on it and the total, as the customer sees them before paying.

    GST rounds to the nearest paisa, half up. Off (``gst_enabled`` false) means no GST line.
    """
    row = get_settings()
    rate = int(row.gst_rate_bps) if row.gst_enabled else 0
    gst = (int(base_paise) * rate + 5_000) // 10_000
    return {
        "base_paise": int(base_paise),
        "gst_rate_bps": rate,
        "gst_paise": gst,
        "total_paise": int(base_paise) + gst,
    }


def contains_contact_details(text: str) -> bool:
    """A phone number, email address or link in text every guest can read."""
    if not text:
        return False
    return bool(_PHONE.search(text) or _EMAIL.search(text) or _LINK.search(text))


def assert_no_contact_details(**texts: str) -> None:
    """Refuse public text that would let a guest reach the owner without unlocking."""
    for field, text in texts.items():
        if contains_contact_details(text or ""):
            raise _state_error(
                "Remove phone numbers, email addresses and links. Guests get your contact "
                "details when they unlock your property.",
                "contact_details_not_allowed",
                {"field": field},
            )


# ---------------------------------------------------------------------------------------------
# Customer: unlocking an owner's contact
# ---------------------------------------------------------------------------------------------


def _is_open_for_unlock(prop: Property) -> bool:
    return (
        prop.public_state == "PUBLISHED"
        and prop.contact_consent_at is not None
        and has_approved_application(prop.host)
    )


def _owner_unlock(customer: Any, prop: Property) -> StayContactUnlock | None:
    """One unlock covers the owner: every property of theirs, now and later, shows the contact."""
    return (
        StayContactUnlock.objects.filter(customer=customer, property__host_id=prop.host_id)
        .order_by("created_at")
        .first()
    )


def has_unlocked(customer: Any, prop: Property) -> bool:
    if customer is None or not getattr(customer, "is_authenticated", False):
        return False
    if prop.host.user_id == customer.id:
        return True
    return _owner_unlock(customer, prop) is not None


def names_for_guest(customer: Any, prop: Property) -> dict[str, str]:
    """The property and owner names a notice to this guest may use.

    Both are private until the guest unlocks the owner, the same as on the listing.
    """
    if has_unlocked(customer, prop):
        return {
            "property_title": prop.title,
            "host_name": str(prop.host.display_name or "") or "The owner",
        }
    return {"property_title": public_title(prop), "host_name": "The owner"}


def require_unlocked(customer: Any, prop: Property) -> None:
    """Enquiring, visiting and booking come after the guest unlocks the owner's contact."""
    if not has_unlocked(customer, prop):
        raise _state_error(
            "Unlock the owner's contact to enquire or schedule a visit.", "contact_locked"
        )


def unlocked_property_ids(customer: Any, property_ids: list[UUID]) -> set[UUID]:
    if customer is None or not getattr(customer, "is_authenticated", False) or not property_ids:
        return set()
    owners = StayContactUnlock.objects.filter(customer=customer).values("property__host_id")
    return set(
        Property.objects.filter(id__in=property_ids, host_id__in=owners).values_list(
            "id", flat=True
        )
    )


def _active_passes(customer: Any) -> models.QuerySet[StayContactPass]:
    now = timezone.now()
    passes = StayContactPass.objects.filter(
        customer=customer,
        status=StayContactPass.Status.ACTIVE,
        credits_used__lt=models.F("credits_total"),
    )
    # No end date: bought through Apple. Credits that can run out are spent first.
    return passes.filter(models.Q(ends_at__isnull=True) | models.Q(ends_at__gt=now)).order_by(
        models.F("ends_at").asc(nulls_last=True), "created_at"
    )


def free_contacts_remaining(customer: Any) -> int:
    used = StayContactUnlock.objects.filter(
        customer=customer, source=StayContactUnlock.Source.FREE
    ).count()
    return max(0, int(get_settings().free_contacts) - used)


def contact_balance(customer: Any) -> dict[str, Any]:
    """What a customer can still unlock: free contacts and the credits of live plans."""
    passes = list(_active_passes(customer).select_related("plan"))
    return {
        "free_remaining": free_contacts_remaining(customer),
        "plan_credits_remaining": sum(p.credits_remaining for p in passes),
        # `None` once any of the credits never runs out.
        "plan_ends_at": (
            None
            if any(p.ends_at is None for p in passes)
            else max((p.ends_at for p in passes if p.ends_at), default=None)
        ),
        "plan_name": passes[0].plan.name if passes and passes[0].plan else "",
    }


def unlock_state(customer: Any, prop: Property) -> dict[str, Any]:
    """What the Contact Owner button should do next for this customer and property."""
    signed_in = customer is not None and getattr(customer, "is_authenticated", False)
    balance = (
        contact_balance(customer)
        if signed_in
        else {
            "free_remaining": int(get_settings().free_contacts),
            "plan_credits_remaining": 0,
            "plan_ends_at": None,
            "plan_name": "",
        }
    )
    unlocked = signed_in and has_unlocked(customer, prop)
    if unlocked:
        action = "UNLOCKED"
    elif not _is_open_for_unlock(prop):
        action = "UNAVAILABLE"
    elif not signed_in:
        action = "SIGN_IN"
    elif balance["free_remaining"] > 0:
        action = "USE_FREE"
    elif balance["plan_credits_remaining"] > 0:
        action = "USE_PLAN"
    else:
        action = "BUY_PLAN"
    return {"is_unlocked": unlocked, "next_action": action, **balance}


def contact_details(prop: Property) -> dict[str, Any]:
    """Everything kept back until unlock."""
    phone = str(prop.host.user.phone_number or "")
    return {
        "property_name": prop.title,
        "owner_name": str(prop.host.display_name or ""),
        "phone": phone,
        "whatsapp": phone,
        "address": prop.address or prop.location_text,
        "latitude": prop.latitude,
        "longitude": prop.longitude,
    }


def _lock_customer(customer: Any) -> None:
    """Serialise one customer's unlocks and purchases so a credit is never spent twice."""
    get_user_model().objects.select_for_update().filter(pk=customer.pk).first()


def _unlock_with_balance(customer: Any, prop: Property) -> StayContactUnlock | None:
    """Spend a free contact, else the earliest-ending plan credit. ``None`` when out of both."""
    if free_contacts_remaining(customer) > 0:
        return StayContactUnlock.objects.create(
            customer=customer, property=prop, source=StayContactUnlock.Source.FREE
        )
    contact_pass = _active_passes(customer).select_for_update().first()
    if contact_pass is None:
        return None
    contact_pass.credits_used = models.F("credits_used") + 1
    contact_pass.save(update_fields=("credits_used", "updated_at"))
    return StayContactUnlock.objects.create(
        customer=customer,
        property=prop,
        source=StayContactUnlock.Source.PLAN,
        contact_pass=contact_pass,
    )


@transaction.atomic
def unlock_contact(*, customer: Any, prop: Property) -> StayContactUnlock | None:
    """Unlock a property's owner for a customer. Repeating it costs nothing.

    Returns ``None`` for the property's own host, who always sees their contact.
    """
    if prop.host.user_id == customer.id:
        return None
    _lock_customer(customer)
    existing = _owner_unlock(customer, prop)
    if existing is not None:
        return existing
    if not _is_open_for_unlock(prop):
        raise _state_error("This property is not taking new contacts.", "property_unavailable")
    since = timezone.now() - timedelta(days=1)
    today = StayContactUnlock.objects.filter(customer=customer, created_at__gte=since).count()
    if today >= get_settings().daily_unlock_limit:
        raise _state_error(
            "You have reached today's limit for new contacts. Try again tomorrow.",
            "daily_unlock_limit",
        )
    unlock = _unlock_with_balance(customer, prop)
    if unlock is None:
        raise _state_error("Choose a plan to see this owner's contact.", "contact_plan_required")
    _notify_host_of_unlock(prop)
    return unlock


def _notify_host_of_unlock(prop: Property) -> None:
    """One notice per property per day, so a busy listing is not a stream of pings."""
    day = timezone.localdate().isoformat()
    try:
        request_notification(
            recipient_id=prop.host.user_id,
            purpose="stay.contact.unlocked",
            channel=NotificationIntent.Channel.IN_APP,
            audience=NotificationIntent.Audience.PARTNER,
            template_code="stay_contact_unlocked",
            context={"property_title": prop.title},
            idempotency_key=f"stay.contact.unlocked:{prop.id}:{day}",
        )
    except Exception:
        logger.exception("Failed to queue stay unlock notice")


@transaction.atomic
def start_contact_plan_purchase(
    *,
    customer: Any,
    plan: StayContactPlan,
    prop: Property,
    idempotency_key: str,
    provider: str | None = None,
) -> StayContactPass:
    """Start paying for a plan from a property page. That property unlocks on capture."""
    if not plan.is_active:
        raise _state_error("This plan is no longer available.", "plan_unavailable")
    if not _is_open_for_unlock(prop):
        raise _state_error("This property is not taking new contacts.", "property_unavailable")
    _lock_customer(customer)
    in_flight = (
        StayContactPass.objects.exclude(payment_attempt__provider__in=APPLE_PROVIDER_CODES)
        .filter(
            customer=customer,
            plan=plan,
            unlock_property=prop,
            status=StayContactPass.Status.PENDING,
            payment_attempt__status__in=_LIVE_PAYMENT,
        )
        .first()
    )
    if in_flight is not None and provider is None:
        return in_flight
    price = gst_breakup(plan.price_paise)
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.A9_STAY_CONTACT_PLAN,
        amount_paise=price["total_paise"],
        idempotency_key=f"stay-contact:{customer.pk}:{idempotency_key}",
        provider=provider,
    )
    return StayContactPass.objects.create(
        customer=customer,
        plan=plan,
        payment_attempt=attempt,
        unlock_property=prop,
        credits_total=plan.credits,
        base_paise=price["base_paise"],
        gst_paise=price["gst_paise"],
    )


@transaction.atomic
def complete_contact_plan_payment(*, payment_attempt_id: UUID | str) -> None:
    """Commerce calls this on capture. Running it twice changes nothing."""
    contact_pass = (
        # Lock the pass alone: its plan and property are optional, and Postgres refuses to lock
        # the optional side of a join.
        StayContactPass.objects.select_for_update(of=("self",))
        .select_related("plan", "unlock_property__host")
        .filter(payment_attempt_id=UUID(str(payment_attempt_id)))
        .first()
    )
    if contact_pass is None or contact_pass.status != StayContactPass.Status.PENDING:
        return
    customer = contact_pass.customer
    _lock_customer(customer)
    now = timezone.now()
    days = contact_pass.plan.validity_days if contact_pass.plan else 30
    contact_pass.status = StayContactPass.Status.ACTIVE
    contact_pass.starts_at = now
    # App Review guideline 3.1.1: credits bought with an in-app purchase may not expire.
    bought_from_apple = (
        contact_pass.payment_attempt is not None
        and contact_pass.payment_attempt.provider in APPLE_PROVIDER_CODES
    )
    contact_pass.ends_at = None if bought_from_apple else now + timedelta(days=days)
    contact_pass.save(update_fields=("status", "starts_at", "ends_at", "updated_at"))
    from apps.stay.documents import issue_stay_invoice  # noqa: PLC0415

    issue_stay_invoice(contact_pass)
    prop = contact_pass.unlock_property
    if prop is None or prop.host.user_id == customer.id:
        return
    if _owner_unlock(customer, prop) is not None:
        return
    # Paid for this property: spend this pass's credit on it even if a free contact is left,
    # and even if the listing was paused while the customer paid.
    contact_pass.credits_used = 1
    contact_pass.save(update_fields=("credits_used", "updated_at"))
    StayContactUnlock.objects.create(
        customer=customer,
        property=prop,
        source=StayContactUnlock.Source.PLAN,
        contact_pass=contact_pass,
    )
    _notify_host_of_unlock(prop)


@transaction.atomic
def flag_unlock(*, unlock: StayContactUnlock, customer: Any, reason: str) -> StayContactUnlock:
    """The customer reports a wrong or unreachable number for Operations to check."""
    if unlock.customer_id != customer.id:
        raise PermissionError("Not your contact.")
    if unlock.flagged_at is None:
        unlock.flagged_at = timezone.now()
        unlock.flag_reason = (reason or "").strip()[:240]
        unlock.save(update_fields=("flagged_at", "flag_reason"))
    return unlock


@transaction.atomic
def replace_unlock_credit(*, unlock: StayContactUnlock) -> StayContactPass:
    """Operations confirmed the contact was bad: give the customer one credit for 30 days."""
    unlock = StayContactUnlock.objects.select_for_update().get(pk=unlock.pk)
    if unlock.credit_replaced_at is not None:
        raise _state_error("This credit was already replaced.", "credit_already_replaced")
    now = timezone.now()
    unlock.credit_replaced_at = now
    unlock.save(update_fields=("credit_replaced_at",))
    return StayContactPass.objects.create(
        customer_id=unlock.customer_id,
        plan=None,
        credits_total=1,
        status=StayContactPass.Status.ACTIVE,
        starts_at=now,
        ends_at=now + timedelta(days=30),
    )


# ---------------------------------------------------------------------------------------------
# Host: how many properties may be live
# ---------------------------------------------------------------------------------------------


def active_properties(host: PartnerProfile) -> models.QuerySet[Property]:
    """Submitted or approved, and switched on. Drafts, paused and archived ones are free."""
    return Property.objects.filter(
        host=host,
        moderation_status__in=(
            Property.ModerationStatus.PENDING,
            Property.ModerationStatus.APPROVED,
        ),
        listing_status=Property.ListingStatus.LIVE,
    )


def _plan_limits(host: PartnerProfile) -> tuple[int | None, int | None]:
    """(properties, rooms) the host may have live. ``None`` means no limit."""
    from apps.stay.services import active_stay_subscription  # noqa: PLC0415

    sub = active_stay_subscription(host)
    if sub is not None:
        props, rooms = int(sub.plan.max_properties), int(sub.plan.max_rooms)
        return (props or None, rooms or None)
    row = get_settings()
    return int(row.free_property_limit), int(row.free_room_limit)


def property_limit(host: PartnerProfile) -> int | None:
    """How many active properties the host may have. ``None`` means no limit."""
    return _plan_limits(host)[0]


def room_limit(host: PartnerProfile) -> int | None:
    """How many rooms the host may have across their active properties. ``None``: no limit."""
    return _plan_limits(host)[1]


def active_rooms(host: PartnerProfile) -> models.QuerySet[Room]:
    """Rooms of the host's active properties. A room is never counted as a property."""
    return Room.objects.filter(property__in=active_properties(host))


def _limit_error(message: str, code: str, limit: int) -> Exception:
    from apps.stay.services import StayPlanCapError  # noqa: PLC0415

    error = StayPlanCapError(message, code=code)
    error.api_details = {"limit": limit}
    return error


def assert_property_capacity(prop: Property) -> None:
    """Refuse to put one more property live when it would pass the plan's property or room limit.

    The two limits are counted apart: properties against properties, rooms against rooms.
    """
    props, rooms = _plan_limits(prop.host)
    if props is not None and active_properties(prop.host).exclude(id=prop.id).count() >= props:
        raise _limit_error(
            f"Your plan allows {props} live "
            f"{'property' if props == 1 else 'properties'}. Upgrade your plan to list more, "
            "or pause another property first.",
            "plan_property_limit_reached",
            props,
        )
    if rooms is not None:
        others = active_rooms(prop.host).exclude(property_id=prop.id).count()
        if others + prop.rooms.count() > rooms:
            raise _limit_error(
                f"Your plan allows {rooms} rooms across your live properties. Upgrade your plan "
                "to list more rooms, or pause another property first.",
                "plan_room_limit_reached",
                rooms,
            )


def assert_room_capacity(prop: Property, *, adding: int) -> None:
    """Adding rooms to a live property counts against the plan's room limit at once."""
    if adding <= 0 or not active_properties(prop.host).filter(id=prop.id).exists():
        return
    rooms = room_limit(prop.host)
    if rooms is not None and active_rooms(prop.host).count() + adding > rooms:
        raise _limit_error(
            f"Your plan allows {rooms} rooms across your live properties. Upgrade your plan to "
            "add more rooms.",
            "plan_room_limit_reached",
            rooms,
        )


def plan_usage(host: PartnerProfile) -> dict[str, Any]:
    now = timezone.now()
    slots = StayFeaturedSlot.objects.filter(
        host=host, status=StayFeaturedSlot.Status.ACTIVE, ends_at__gt=now
    )
    return {
        "active_properties": active_properties(host).count(),
        "property_limit": property_limit(host),
        "active_rooms": active_rooms(host).count(),
        "room_limit": room_limit(host),
        "featured_slots": slots.count(),
        "featured_slots_assigned": slots.filter(property__isnull=False).count(),
    }


# ---------------------------------------------------------------------------------------------
# Host: featured slots
# ---------------------------------------------------------------------------------------------


def _eligible_for_featuring(prop: Property) -> bool:
    return prop.public_state == "PUBLISHED" and prop.units.filter(is_active=True).exists()


def featured_property_ids() -> models.QuerySet[StayFeaturedSlot]:
    return StayFeaturedSlot.objects.filter(
        status=StayFeaturedSlot.Status.ACTIVE,
        ends_at__gt=timezone.now(),
        property__isnull=False,
    )


def with_featured(qs: models.QuerySet[Property]) -> models.QuerySet[Property]:
    """Annotate ``is_featured`` and a daily-rotating ``featured_rank`` (null when not featured)."""
    live = featured_property_ids().filter(property=models.OuterRef("pk"))
    day = timezone.localdate().isoformat()
    return qs.annotate(
        is_featured=models.Exists(live),
    ).annotate(
        featured_rank=models.Case(
            models.When(
                is_featured=True,
                then=MD5(Concat(Cast("id", models.CharField()), models.Value(day))),
            ),
            default=None,
            output_field=models.CharField(),
        )
    )


def _issue_included_slots(sub: StaySubscription) -> None:
    """Keep exactly ``included_featured_slots`` live slots on this subscription, ending with it."""
    wanted = int(sub.plan.included_featured_slots)
    ends_at = sub.grace_ends_at or sub.ends_at
    current = list(
        StayFeaturedSlot.objects.select_for_update().filter(
            subscription=sub, status=StayFeaturedSlot.Status.ACTIVE
        )
    )
    # Moving to a plan with fewer slots ends the extra ones, empty slots first.
    current.sort(key=lambda slot: (slot.property_id is None, slot.created_at))
    current, extra = current[:wanted], current[wanted:]
    StayFeaturedSlot.objects.filter(id__in=[s.id for s in extra]).update(
        status=StayFeaturedSlot.Status.EXPIRED, property=None, updated_at=timezone.now()
    )
    StayFeaturedSlot.objects.filter(id__in=[s.id for s in current]).update(
        ends_at=ends_at, updated_at=timezone.now()
    )
    for _ in range(max(0, wanted - len(current))):
        StayFeaturedSlot.objects.create(
            host_id=sub.host_id,
            source=StayFeaturedSlot.Source.INCLUDED,
            subscription=sub,
            status=StayFeaturedSlot.Status.ACTIVE,
            starts_at=sub.starts_at or timezone.now(),
            ends_at=ends_at,
        )


def move_included_slots(*, old: StaySubscription, new: StaySubscription) -> None:
    """A new plan replaced a running one: the host keeps their slot choices."""
    StayFeaturedSlot.objects.filter(subscription=old, status=StayFeaturedSlot.Status.ACTIVE).update(
        subscription=new, updated_at=timezone.now()
    )


def featured_options() -> list[dict[str, int]]:
    """The featured listings a host can buy, shortest first, with GST shown."""
    row = get_settings()
    options = [
        (int(row.featured_short_days), int(row.featured_short_price_paise)),
        (int(row.featured_slot_days), int(row.featured_slot_price_paise)),
    ]
    return [{"days": days, **gst_breakup(price)} for days, price in sorted(set(options))]


@transaction.atomic
def start_featured_slot_purchase(
    *,
    host: PartnerProfile,
    idempotency_key: str,
    days: int | None = None,
    provider: str | None = None,
) -> StayFeaturedSlot:
    """Buy one more featured slot. Never more slots than properties that could use them."""
    from apps.stay.services import _require_stay_capability  # noqa: PLC0415

    _require_stay_capability(host)
    PartnerProfile.objects.select_for_update().filter(pk=host.pk).first()
    options = {option["days"]: option for option in featured_options()}
    chosen = options.get(int(days)) if days is not None else options[max(options)]
    if chosen is None:
        raise _state_error("Choose one of the featured options.", "featured_option_invalid")
    pending = StayFeaturedSlot.objects.filter(host=host, status=StayFeaturedSlot.Status.PENDING)
    # Only the same length at the same price is the same purchase. Someone who left the 30-day
    # payment and picked 7 days must not be handed the 30-day one.
    in_flight = (
        pending.exclude(payment_attempt__provider__in=APPLE_PROVIDER_CODES)
        .filter(
            days=chosen["days"],
            payment_attempt__amount_paise=chosen["total_paise"],
            payment_attempt__status__in=_LIVE_PAYMENT,
        )
        .first()
    )
    if in_flight is not None and provider is None:
        return in_flight
    # An unpaid choice they moved on from does not use up a property; one being paid for does.
    held = (
        StayFeaturedSlot.objects.filter(
            host=host, status=StayFeaturedSlot.Status.ACTIVE, ends_at__gt=timezone.now()
        ).count()
        + pending.filter(payment_attempt__status=PaymentAttempt.Status.AUTHORIZED).count()
    )
    eligible = sum(
        1
        for prop in active_properties(host).prefetch_related("units")
        if _eligible_for_featuring(prop)
    )
    if held >= eligible:
        raise _state_error(
            "You already have a featured slot for every live property.",
            "featured_slot_limit_reached",
        )
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.A9_STAY_FEATURED_SLOT,
        amount_paise=chosen["total_paise"],
        idempotency_key=f"stay-slot:{host.pk}:{idempotency_key}",
        provider=provider,
    )
    return StayFeaturedSlot.objects.create(
        host=host,
        source=StayFeaturedSlot.Source.PAID,
        payment_attempt=attempt,
        days=chosen["days"],
        base_paise=chosen["base_paise"],
        gst_paise=chosen["gst_paise"],
    )


@transaction.atomic
def complete_featured_slot_payment(*, payment_attempt_id: UUID | str) -> None:
    slot = (
        StayFeaturedSlot.objects.select_for_update()
        .filter(payment_attempt_id=UUID(str(payment_attempt_id)))
        .first()
    )
    if slot is None or slot.status != StayFeaturedSlot.Status.PENDING:
        return
    now = timezone.now()
    slot.status = StayFeaturedSlot.Status.ACTIVE
    slot.starts_at = now
    # The length bought, not today's setting: a change to the options never shortens a purchase.
    slot.ends_at = now + timedelta(days=slot.days)
    slot.save(update_fields=("status", "starts_at", "ends_at", "updated_at"))
    from apps.stay.documents import issue_stay_invoice  # noqa: PLC0415

    issue_stay_invoice(slot)


@transaction.atomic
def end_refunded_purchase(*, payment_attempt_id: UUID | str) -> None:
    """The payment was refunded: end the slot, credits or plan it bought.

    Owners a customer already unlocked stay unlocked, since their number has been seen. Running
    it twice changes nothing.
    """
    attempt_id = UUID(str(payment_attempt_id))
    now = timezone.now()
    StayFeaturedSlot.objects.filter(
        payment_attempt_id=attempt_id, status=StayFeaturedSlot.Status.ACTIVE
    ).update(status=StayFeaturedSlot.Status.EXPIRED, property=None, updated_at=now)
    StayContactPass.objects.filter(
        payment_attempt_id=attempt_id, status=StayContactPass.Status.ACTIVE
    ).update(status=StayContactPass.Status.EXPIRED, updated_at=now)
    sub = (
        StaySubscription.objects.select_for_update()
        .select_related("host")
        .filter(payment_attempt_id=attempt_id)
        .first()
    )
    if sub is not None and sub.starts_at is not None:
        _take_back_plan_days(sub)


def _take_back_plan_days(sub: StaySubscription) -> None:
    """Remove a refunded plan's days, keeping days the owner paid for separately.

    Paying early carries the days left onto the new plan, so the refunded days may now sit in a
    later plan, and the refunded plan may be holding days from an earlier one.
    """
    from apps.stay.services import _period_days  # noqa: PLC0415

    now = timezone.now()
    live = (StaySubscription.Status.ACTIVE, StaySubscription.Status.GRACE)
    days = timedelta(days=_period_days(sub))
    target: StaySubscription | None = sub
    if sub.status not in live:
        later = StaySubscription.objects.select_for_update().filter(
            host_id=sub.host_id, starts_at__gt=sub.starts_at
        )
        successor = later.order_by("starts_at").first()
        target = later.filter(status__in=live).first()
        if target is None or successor is None or not sub.ends_at or not successor.starts_at:
            return
        # Only what was still unused when the next plan took over was carried into it.
        days = min(days, max(timedelta(0), sub.ends_at - successor.starts_at))
    if target is None or target.ends_at is None:
        return
    target.ends_at -= days
    if target.ends_at > now:
        target.grace_ends_at = target.ends_at + timedelta(days=get_settings().grace_days)
        target.save(update_fields=("ends_at", "grace_ends_at", "updated_at"))
        return
    target.ends_at = target.grace_ends_at = now
    target.status = StaySubscription.Status.EXPIRED
    target.save(update_fields=("ends_at", "grace_ends_at", "status", "updated_at"))
    target.featured_slots.filter(status=StayFeaturedSlot.Status.ACTIVE).update(
        status=StayFeaturedSlot.Status.EXPIRED, property=None, updated_at=now
    )
    pause_properties_over_limit(target.host)


@transaction.atomic
def assign_featured_slot(
    *, host: PartnerProfile, slot: StayFeaturedSlot, prop: Property | None
) -> StayFeaturedSlot:
    """Put a property in a slot, or empty it with ``prop=None``."""
    slot = StayFeaturedSlot.objects.select_for_update().get(pk=slot.pk)
    now = timezone.now()
    if slot.host_id != host.id:
        raise PermissionError("Not your slot.")
    if slot.status != StayFeaturedSlot.Status.ACTIVE or (slot.ends_at and slot.ends_at <= now):
        raise _state_error("This slot has ended.", "featured_slot_inactive")
    if prop is None:
        slot.property = None
        slot.save(update_fields=("property", "updated_at"))
        return slot
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    if slot.property_id == prop.id:
        return slot
    if slot.assigned_at and now - slot.assigned_at < FEATURED_REASSIGN_COOLDOWN:
        raise _state_error(
            "You can change a featured property once every 24 hours.",
            "featured_slot_cooldown",
            {"available_at": (slot.assigned_at + FEATURED_REASSIGN_COOLDOWN).isoformat()},
        )
    if not _eligible_for_featuring(prop):
        raise _state_error(
            "Only a live property with an available room can be featured.",
            "property_not_featurable",
        )
    if featured_property_ids().filter(property=prop).exclude(id=slot.id).exists():
        raise _state_error("This property is already featured.", "property_already_featured")
    slot.property = prop
    slot.assigned_at = now
    slot.save(update_fields=("property", "assigned_at", "updated_at"))
    return slot


def release_ineligible_slots(*, host_id: UUID | None = None) -> int:
    """Empty slots whose property was paused, removed or filled up, so they can be reused."""
    qs = StayFeaturedSlot.objects.filter(
        status=StayFeaturedSlot.Status.ACTIVE, property__isnull=False
    ).select_related("property")
    if host_id is not None:
        qs = qs.filter(host_id=host_id)
    released = [
        slot.id
        for slot in qs.prefetch_related("property__units")
        if slot.property is not None and not _eligible_for_featuring(slot.property)
    ]
    if released:
        StayFeaturedSlot.objects.filter(id__in=released).update(
            property=None, updated_at=timezone.now()
        )
    return len(released)


# ---------------------------------------------------------------------------------------------
# Daily housekeeping
# ---------------------------------------------------------------------------------------------


def pause_properties_over_limit(host: PartnerProfile) -> int:
    """After a plan ends, keep the oldest properties that fit the limits and pause the rest.

    Both limits apply: a property stays live only while the live properties and their rooms both
    fit. Nothing is deleted; renewing or upgrading lets the host resume the paused ones.
    """
    props, rooms = _plan_limits(host)
    if props is None and rooms is None:
        return 0
    kept = kept_rooms = 0
    extra = []
    ordered = (
        active_properties(host)
        .order_by("created_at", "id")
        .annotate(room_count=models.Count("rooms"))
    )
    for prop in ordered:
        fits_props = props is None or kept < props
        fits_rooms = rooms is None or kept_rooms + prop.room_count <= rooms
        if fits_props and fits_rooms:
            kept += 1
            kept_rooms += prop.room_count
        else:
            extra.append(prop.id)
    if extra:
        Property.objects.filter(id__in=extra).update(
            listing_status=Property.ListingStatus.PAUSED, updated_at=timezone.now()
        )
    return len(extra)


@transaction.atomic
def expire_monetisation() -> int:
    """End passes and slots past their date, and free slots whose property can't use them."""
    now = timezone.now()
    passes = StayContactPass.objects.filter(
        status=StayContactPass.Status.ACTIVE, ends_at__lte=now
    ).update(status=StayContactPass.Status.EXPIRED, updated_at=now)
    slots = StayFeaturedSlot.objects.filter(
        status=StayFeaturedSlot.Status.ACTIVE, ends_at__lte=now
    ).update(status=StayFeaturedSlot.Status.EXPIRED, property=None, updated_at=now)
    return passes + slots + release_ineligible_slots()


def notify_expiring_contact_credits() -> int:
    """Remind customers 7 and 1 days before unused contact credits expire. Once each."""
    sent = 0
    today = timezone.localdate()
    for days in (7, 1):
        passes = _active_passes_ending_on(today + timedelta(days=days))
        for contact_pass in passes:
            try:
                request_notification(
                    recipient_id=contact_pass.customer_id,
                    purpose="stay.contact.credits_expiring",
                    channel=NotificationIntent.Channel.IN_APP,
                    audience=NotificationIntent.Audience.CUSTOMER,
                    template_code="stay_contact_credits_expiring",
                    context={
                        "days": str(days),
                        "credits": str(contact_pass.credits_remaining),
                        "ends_on": timezone.localtime(contact_pass.ends_at).strftime("%d %b"),
                    },
                    idempotency_key=f"stay.contact.credits_expiring:{contact_pass.id}:{days}",
                )
                sent += 1
            except Exception:
                logger.exception("Failed to queue contact credit reminder")
    return sent


def _active_passes_ending_on(day: Any) -> models.QuerySet[StayContactPass]:
    return StayContactPass.objects.filter(
        status=StayContactPass.Status.ACTIVE,
        ends_at__date=day,
        credits_used__lt=models.F("credits_total"),
    )


def notify_expiring_subscriptions() -> int:
    """Remind hosts 7, 3 and 1 days before their plan ends."""
    sent = 0
    today = timezone.localdate()
    for days in (7, 3, 1):
        day = today + timedelta(days=days)
        subs = StaySubscription.objects.select_related("host", "plan").filter(
            status=StaySubscription.Status.ACTIVE, ends_at__date=day
        )
        for sub in subs:
            try:
                request_notification(
                    recipient_id=sub.host.user_id,
                    purpose="stay.subscription.expiring",
                    channel=NotificationIntent.Channel.IN_APP,
                    audience=NotificationIntent.Audience.PARTNER,
                    template_code="stay_subscription_expiring",
                    context={"plan_name": sub.plan.name, "days": str(days)},
                    idempotency_key=f"stay.subscription.expiring:{sub.id}:{days}",
                )
                sent += 1
            except Exception:
                logger.exception("Failed to queue stay plan reminder")
    return sent

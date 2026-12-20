"""Offline stay bookings: one lifecycle for enquiry, visit and manual bookings (proposal 0034).

A booking is its :class:`StayInventoryHold` (room, bed, dates) plus the record it came from (the
enquiry, the visit, or a :class:`StayManualBooking`). The record carries the outcome::

    BOOKED → COMPLETED | CANCELLED (before move-in) | NO_SHOW

Upcoming and ongoing are read from dates. Every move out of BOOKED releases the hold in the same
transaction. The host and Ops take the same actions; an Ops action needs a reason, is written to
the access audit log, and tells the host and the guest.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any
from uuid import UUID

from django.db import models, transaction
from django.utils import timezone

from apps.catalog.models import A9VariantConfiguration
from apps.notifications.models import NotificationIntent
from apps.notifications.services import request_notification
from apps.stay import inventory
from apps.stay.exceptions import StayStateError
from apps.stay.models import (
    Property,
    Room,
    StayEnquiry,
    StayInventoryHold,
    StayManualBooking,
    StayReview,
    StayVisit,
    Unit,
)
from apps.stay.monetisation import names_for_guest

logger = logging.getLogger(__name__)

BOOKED = "BOOKED"
COMPLETED = "COMPLETED"
CANCELLED = "CANCELLED"
NO_SHOW = "NO_SHOW"

_PHONE_DIGITS = 10
#: Days before move-out the host is reminded to extend.
ENDING_REMINDER_DAYS = 3
#: Days after move-in a monthly guest is asked for a review.
MONTHLY_REVIEW_AFTER_DAYS = 7


# --- reading a booking ----------------------------------------------------------------------


def booking_status(hold: StayInventoryHold) -> str:
    """BOOKED, COMPLETED, CANCELLED or NO_SHOW, from the record the booking came from."""
    if hold.source == StayInventoryHold.Source.MANUAL and hold.manual is not None:
        return str(hold.manual.status)
    record = hold.enquiry if hold.source == StayInventoryHold.Source.ENQUIRY else hold.visit
    status = str(getattr(record, "status", ""))
    if status in (COMPLETED, CANCELLED, NO_SHOW):
        return status
    if hold.status == StayInventoryHold.Status.ACTIVE:
        return BOOKED
    # A released hold whose record still reads booked (a room freed by hand): it ended.
    return COMPLETED


def phase(hold: StayInventoryHold, *, today: date | None = None) -> str:
    """UPCOMING, ONGOING or ENDED, from the dates."""
    today = today or timezone.localdate()
    if hold.status != StayInventoryHold.Status.ACTIVE:
        return "ENDED"
    if today < hold.check_in:
        return "UPCOMING"
    if hold.check_out is not None and today >= hold.check_out:
        return "ENDED"
    return "ONGOING"


def guest_of(hold: StayInventoryHold) -> Any:
    """The guest's account, or ``None`` for a manual booking."""
    if hold.source == StayInventoryHold.Source.ENQUIRY and hold.enquiry is not None:
        return hold.enquiry.customer
    if hold.source == StayInventoryHold.Source.VISIT and hold.visit is not None:
        return hold.visit.customer
    return None


def guest_name(hold: StayInventoryHold) -> str:
    if hold.guest_name:
        return str(hold.guest_name)
    if hold.manual is not None:
        return str(hold.manual.guest_name)
    return str(getattr(guest_of(hold), "full_name", "") or "")


def guest_phone(hold: StayInventoryHold) -> str:
    if hold.manual is not None:
        return str(hold.manual.guest_phone or "")
    guest = guest_of(hold)
    return str(getattr(guest, "phone_number", "") or "")


def available_actions(hold: StayInventoryHold, *, today: date | None = None) -> list[str]:
    """What the booking card offers, in order. Empty once the booking has ended."""
    today = today or timezone.localdate()
    if hold.status != StayInventoryHold.Status.ACTIVE or booking_status(hold) != BOOKED:
        return []
    actions = ["set_move_out" if hold.check_out is None else "extend"]
    if today >= hold.check_in:
        actions += ["complete", "no_show"]
    else:
        actions.append("cancel")
    return actions


def is_monthly(prop: Property, *, enquiry: StayEnquiry | None = None) -> bool:
    """Monthly stays (PG, hostel, flat) may be open-ended; nightly ones need a move-out."""
    if enquiry is not None and enquiry.price_period:
        return bool(enquiry.price_period == "MONTH")
    config = (
        A9VariantConfiguration.objects.filter(
            variant_id=prop.variant_id, status=A9VariantConfiguration.Status.ACTIVE
        )
        .order_by("-version")
        .first()
    )
    return bool(config is not None and config.price_period == "MONTH")


def _check_dates(*, prop: Property, check_out: date | None, enquiry: Any = None) -> None:
    if check_out is None and not is_monthly(prop, enquiry=enquiry):
        raise StayStateError("Choose a move-out date.", code="check_out_required")


def _room_for(prop: Property, room_id: UUID | str | None) -> Room:
    if not room_id:
        raise StayStateError("Choose the room the guest is taking.", code="room_required")
    room = Room.objects.select_related("unit").filter(id=room_id, property_id=prop.id).first()
    if room is None:
        raise StayStateError("Choose a room in this property.", code="room_not_found")
    return room


# --- creating a booking ---------------------------------------------------------------------


def hold_for_enquiry(
    *,
    enquiry: StayEnquiry,
    room_id: UUID | str | None,
    bed: int | None,
    check_in: date | None,
    check_out: date | None,
    open_ended: bool = False,
) -> StayInventoryHold | None:
    """The room an enquiry booking takes. ``None`` only where the property has no numbered
    rooms (nothing to hold). With rooms and none named (older apps), the first room of the
    enquiry's room type that is free for the dates is taken; if none is, the host must choose."""
    prop = enquiry.property
    start = check_in or enquiry.check_in
    end = None if open_ended else (check_out or enquiry.check_out)
    if not room_id:
        if not Room.objects.filter(property_id=prop.id).exists():
            return None
        units = (
            [enquiry.unit]
            if enquiry.unit is not None
            else list(Unit.objects.filter(property_id=prop.id))
        )
        free = [
            room
            for unit in (units if start is not None else [])
            for room in inventory.free_rooms(unit, check_in=start, check_out=end)
        ]
        if not free:
            raise StayStateError("Choose the room the guest is taking.", code="room_required")
        room_id = free[0].id
    room = _room_for(prop, room_id)
    _check_dates(prop=prop, check_out=end, enquiry=enquiry)
    hold = inventory.hold_inventory(
        room=room,
        bed=bed,
        check_in=start,
        check_out=end,
        source=StayInventoryHold.Source.ENQUIRY,
        enquiry=enquiry,
        guest_name=str(getattr(enquiry.customer, "full_name", "") or ""),
    )
    enquiry.unit_id = room.unit_id
    return hold


@transaction.atomic
def book_visit(
    *,
    visit: StayVisit,
    host: Any,
    room_id: UUID | str | None,
    bed: int | None,
    check_in: date,
    check_out: date | None,
) -> StayInventoryHold:
    """The guest saw the place and took a room. Only an accepted visit can become a booking."""
    visit = (
        StayVisit.objects.select_for_update()
        .select_related("property", "customer")
        .get(id=visit.id)
    )
    if visit.property.host_id != host.id:
        raise PermissionError("Not your visit.")
    if visit.status != StayVisit.Status.ACCEPTED:
        raise StayStateError("Accept the visit before booking it.", code="visit_not_accepted")
    if active_hold_of(visit=visit) is not None:
        raise StayStateError("This visit is already booked.", code="room_already_booked")
    room = _room_for(visit.property, room_id)
    _check_dates(prop=visit.property, check_out=check_out)
    hold = inventory.hold_inventory(
        room=room,
        bed=bed,
        check_in=check_in,
        check_out=check_out,
        source=StayInventoryHold.Source.VISIT,
        visit=visit,
        guest_name=str(getattr(visit.customer, "full_name", "") or ""),
    )
    if visit.booked_at is None:
        visit.booked_at = timezone.now()
        visit.save(update_fields=("booked_at", "updated_at"))
    return hold


@transaction.atomic
def create_manual_booking(
    *,
    prop: Property,
    host: Any,
    guest_name: str,
    guest_phone: str,
    room_id: UUID | str,
    bed: int | None,
    check_in: date,
    check_out: date | None,
    note: str = "",
) -> StayInventoryHold:
    """A walk-in, phone or other offline guest. No account, no messages, no review, no payment."""
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    name = (guest_name or "").strip()
    phone = "".join(ch for ch in (guest_phone or "") if ch.isdigit() or ch == "+")
    if not name:
        raise StayStateError("Enter the guest's name.", code="guest_name_required")
    if len(phone.lstrip("+")) < _PHONE_DIGITS:
        raise StayStateError("Enter the guest's mobile number.", code="guest_phone_required")
    host_phone = "".join(
        ch for ch in str(getattr(host.user, "phone_number", "") or "") if ch.isdigit()
    )
    digits = "".join(ch for ch in phone if ch.isdigit())
    if host_phone and digits[-10:] == host_phone[-10:]:
        raise StayStateError(
            "This is your own number. Add bookings for your guests.", code="own_property"
        )
    room = _room_for(prop, room_id)
    _check_dates(prop=prop, check_out=check_out)
    manual = StayManualBooking.objects.create(
        property=prop,
        guest_name=name[:120],
        guest_phone=phone[:20],
        note=(note or "").strip()[:480],
        created_by=host.user,
    )
    return inventory.hold_inventory(
        room=room,
        bed=bed,
        check_in=check_in,
        check_out=check_out,
        source=StayInventoryHold.Source.MANUAL,
        manual=manual,
        guest_name=name,
    )


def active_hold_of(*, enquiry: Any = None, visit: Any = None) -> StayInventoryHold | None:
    qs = inventory.active_holds()
    qs = qs.filter(enquiry=enquiry) if enquiry is not None else qs.filter(visit=visit)
    hold: StayInventoryHold | None = qs.first()
    return hold


# --- actions on a booking -------------------------------------------------------------------


def _locked(hold: StayInventoryHold) -> StayInventoryHold:
    inventory.lock_unit(hold.unit_id)
    return (
        StayInventoryHold.objects.select_for_update(of=("self",))
        .select_related(
            "room__unit", "property__host", "enquiry__customer", "visit__customer", "manual"
        )
        .get(id=hold.id)
    )


def _require_action(hold: StayInventoryHold, action: str) -> None:
    allowed = available_actions(hold)
    if action not in allowed:
        messages = {
            "cancel": "A booking can be cancelled only before move-in. Use Complete stay instead.",
            "complete": "A stay can be completed from its move-in day.",
            "no_show": "A guest can be marked as not moved in from the move-in day.",
        }
        raise StayStateError(
            messages.get(action, "This booking has ended."), code="booking_action_not_allowed"
        )


def _set_outcome(hold: StayInventoryHold, outcome: str) -> None:
    if hold.manual is not None:
        hold.manual.status = outcome
        hold.manual.save(update_fields=("status", "updated_at"))
        return
    record: Any = hold.enquiry if hold.enquiry is not None else hold.visit
    if record is None:
        return
    record.status = outcome
    fields = ["status", "updated_at"]
    if isinstance(record, StayVisit) and outcome == CANCELLED:
        record.cancelled_at = timezone.now()
        fields.append("cancelled_at")
    record.save(update_fields=fields)


def _hide_reviews_for(hold: StayInventoryHold, reason: str) -> None:
    """A cancelled or no-show booking was never a stay: its guest's review comes down, unless
    another booking at the same property still makes them eligible."""
    from apps.stay.reviews import can_review  # noqa: PLC0415

    guest = guest_of(hold)
    if guest is None or can_review(customer=guest, prop=hold.property):
        return
    StayReview.objects.filter(
        customer=guest, property=hold.property, status=StayReview.Status.PUBLISHED
    ).update(status=StayReview.Status.HIDDEN, hidden_reason=reason, hidden_at=timezone.now())


@transaction.atomic
def extend(
    *, hold: StayInventoryHold, check_out: date | None, actor: Any = None, reason: str = ""
) -> StayInventoryHold:
    hold = _locked(hold)
    _require_action(hold, "set_move_out" if hold.check_out is None else "extend")
    if check_out is None and not is_monthly(hold.property, enquiry=hold.enquiry):
        raise StayStateError("Choose a move-out date.", code="check_out_required")
    hold = inventory.change_check_out(hold=hold, check_out=check_out)
    _after(hold, action="extend", actor=actor, reason=reason)
    return hold


@transaction.atomic
def complete(*, hold: StayInventoryHold, actor: Any = None, reason: str = "") -> StayInventoryHold:
    """Normal or early checkout: the room is free from today (or from the move-out if it passed)."""
    hold = _locked(hold)
    _require_action(hold, "complete")
    inventory.release(hold, end=timezone.localdate())
    _set_outcome(hold, COMPLETED)
    _after(hold, action="complete", actor=actor, reason=reason)
    return hold


@transaction.atomic
def cancel(*, hold: StayInventoryHold, actor: Any = None, reason: str = "") -> StayInventoryHold:
    hold = _locked(hold)
    _require_action(hold, "cancel")
    inventory.release(hold)
    _set_outcome(hold, CANCELLED)
    _hide_reviews_for(hold, "Booking cancelled")
    _after(hold, action="cancel", actor=actor, reason=reason)
    return hold


@transaction.atomic
def no_show(*, hold: StayInventoryHold, actor: Any = None, reason: str = "") -> StayInventoryHold:
    hold = _locked(hold)
    _require_action(hold, "no_show")
    inventory.release(hold, end=timezone.localdate())
    _set_outcome(hold, NO_SHOW)
    _hide_reviews_for(hold, "Guest did not move in")
    _after(hold, action="no_show", actor=actor, reason=reason)
    return hold


ACTIONS = {
    "extend": extend,
    "set_move_out": extend,
    "complete": complete,
    "cancel": cancel,
    "no_show": no_show,
}


def ops_action(
    *, hold: StayInventoryHold, action: str, actor: Any, reason: str, check_out: date | None = None
) -> StayInventoryHold:
    """Ops resolving a booking. Same rules as the host, plus a required reason."""
    reason = (reason or "").strip()
    if not reason:
        raise StayStateError("Give a reason for this change.", code="reason_required")
    if action not in ACTIONS:
        raise StayStateError("Unknown action.")
    if action in ("extend", "set_move_out"):
        return extend(hold=hold, check_out=check_out, actor=actor, reason=reason)
    if action == "complete":
        return complete(hold=hold, actor=actor, reason=reason)
    if action == "cancel":
        return cancel(hold=hold, actor=actor, reason=reason)
    return no_show(hold=hold, actor=actor, reason=reason)


def end_hold_for_record(*, enquiry: Any = None, visit: Any = None, outcome: str) -> None:
    """The record left BOOKED some other way (the guest cancelled their enquiry): free its room."""
    hold = active_hold_of(enquiry=enquiry, visit=visit)
    if hold is None:
        return
    hold = _locked(hold)
    inventory.release(hold, end=timezone.localdate() if outcome != CANCELLED else None)
    if outcome in (CANCELLED, NO_SHOW):
        _hide_reviews_for(
            hold, "Booking cancelled" if outcome == CANCELLED else "Guest did not move in"
        )


# --- telling people -------------------------------------------------------------------------

_ACTION_WORDS = {
    "extend": "changed the move-out",
    "complete": "completed the stay",
    "cancel": "cancelled the booking",
    "no_show": "marked the guest as not moved in",
}


def _after(hold: StayInventoryHold, *, action: str, actor: Any, reason: str) -> None:
    """Ops actions are audited and announced. The host's own actions need neither."""
    if not reason:
        return
    from apps.identity.services import record_access_event  # noqa: PLC0415

    record_access_event(
        actor=actor,
        subject_user=guest_of(hold),
        action=f"operations.stay_booking_{action}",
        object_type="stay_inventory_hold",
        object_id=hold.id,
        metadata={
            "reason": reason[:240],
            "property_id": str(hold.property_id),
            "check_in": hold.check_in.isoformat(),
            "check_out": hold.check_out.isoformat() if hold.check_out else None,
        },
    )
    context = {
        "property_title": hold.property.title,
        "room": hold.room.number,
        "change": _ACTION_WORDS.get(action, "changed the booking"),
        "reason": reason[:160],
    }
    stamp = int(timezone.now().timestamp())
    notify(
        recipient_id=hold.property.host.user_id,
        partner=True,
        template_code="stay_booking_changed",
        purpose="stay.booking.changed",
        context={**context, "guest_name": hold.guest_name or "your guest"},
        key=f"stay.booking.changed:host:{hold.id}:{action}:{stamp}",
    )
    guest = guest_of(hold)
    if guest is not None:
        notify(
            recipient_id=guest.id,
            partner=False,
            template_code="stay_booking_changed",
            purpose="stay.booking.changed",
            context={**context, "guest_name": str(getattr(guest, "full_name", "") or "you")},
            key=f"stay.booking.changed:guest:{hold.id}:{action}:{stamp}",
        )


def notify(
    *,
    recipient_id: Any,
    partner: bool,
    template_code: str,
    purpose: str,
    context: dict[str, Any],
    key: str,
) -> None:
    """One in-app notice. Never blocks the action it reports on."""
    try:
        request_notification(
            recipient_id=recipient_id,
            purpose=purpose,
            channel=NotificationIntent.Channel.IN_APP,
            audience=(
                NotificationIntent.Audience.PARTNER
                if partner
                else NotificationIntent.Audience.CUSTOMER
            ),
            template_code=template_code,
            context=context,
            idempotency_key=key,
        )
    except Exception:
        logger.exception("Failed to dispatch stay booking notification %s", template_code)


# --- scheduled ------------------------------------------------------------------------------


def complete_past_bookings() -> int:
    """Hourly: bookings whose move-out has come are completed and their rooms released.

    Availability does not wait for this (it reads dates); this only records the outcome."""
    today = timezone.localdate()
    done = 0
    due = inventory.active_holds(check_out__isnull=False, check_out__lte=today)
    for hold_id in list(due.values_list("id", flat=True)):
        with transaction.atomic():
            hold = _locked(StayInventoryHold.objects.get(id=hold_id))
            if hold.status != StayInventoryHold.Status.ACTIVE or booking_status(hold) != BOOKED:
                continue
            inventory.release(hold)
            _set_outcome(hold, COMPLETED)
            done += 1
    # Confirmed enquiries from before dated holds end on their own dates.
    legacy = StayEnquiry.objects.filter(
        status=StayEnquiry.Status.CONFIRMED, check_out__lte=today
    ).exclude(holds__isnull=False)
    done += legacy.update(status=StayEnquiry.Status.COMPLETED, updated_at=timezone.now())
    return done


def remind_ending_bookings() -> int:
    """Three days before move-out, once per booking: "extend or let it end"."""
    today = timezone.localdate()
    due = inventory.active_holds(
        check_out__isnull=False,
        check_out__gt=today,
        check_out__lte=today + timedelta(days=ENDING_REMINDER_DAYS),
        ending_reminder_sent_at__isnull=True,
    ).select_related("property__host", "room", "enquiry", "visit", "manual")
    sent = 0
    for hold in due:
        if booking_status(hold) != BOOKED:
            continue
        notify(
            recipient_id=hold.property.host.user_id,
            partner=True,
            template_code="stay_booking_ending",
            purpose="stay.booking.ending",
            context={
                "guest_name": hold.guest_name or "Your guest",
                "property_title": hold.property.title,
                "room": hold.room.number,
                "check_out": hold.check_out.strftime("%d %b") if hold.check_out else "",
            },
            key=f"stay.booking.ending:{hold.id}:{hold.check_out}",
        )
        StayInventoryHold.objects.filter(id=hold.id).update(ending_reminder_sent_at=timezone.now())
        sent += 1
    return sent


def request_reviews() -> int:
    """Once per stay: a week after move-in for monthly stays, at the end for nightly ones."""
    today = timezone.localdate()
    candidates = (
        StayInventoryHold.objects.filter(review_requested_at__isnull=True)
        .exclude(source=StayInventoryHold.Source.MANUAL)
        .filter(check_in__lte=today)
        .select_related("property", "enquiry__customer", "visit__customer", "manual")
    )
    sent = 0
    for hold in candidates.filter(
        models.Q(status=StayInventoryHold.Status.ACTIVE)
        | models.Q(released_at__gte=timezone.now() - timedelta(days=14))
    ):
        outcome = booking_status(hold)
        monthly = is_monthly(hold.property, enquiry=hold.enquiry)
        due = (
            outcome in (BOOKED, COMPLETED)
            and today >= hold.check_in + timedelta(days=MONTHLY_REVIEW_AFTER_DAYS)
            if monthly
            else outcome == COMPLETED
        )
        guest = guest_of(hold)
        if not due or guest is None:
            continue
        if StayReview.objects.filter(customer=guest, property=hold.property).exists():
            StayInventoryHold.objects.filter(id=hold.id).update(review_requested_at=timezone.now())
            continue
        notify(
            recipient_id=guest.id,
            partner=False,
            template_code="stay_review_request",
            purpose="stay.review.request",
            context={"property_title": names_for_guest(guest, hold.property)["property_title"]},
            key=f"stay.review.request:{hold.id}",
        )
        StayInventoryHold.objects.filter(id=hold.id).update(review_requested_at=timezone.now())
        sent += 1
    return sent

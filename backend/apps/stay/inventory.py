"""Who has which room when: the one place every booking source asks (proposal 0034).

Offline bookings (an enquiry, a visit, a walk-in) hold a room or one bed of a shared room as a
:class:`StayInventoryHold`. Paid online reservations keep their own dated record
(:class:`StayReservation`, by space, and the older room-type :class:`UnitReservation`). This module
reads all three, and every writer takes the room type's row lock first, so no source can take a
room another holds, even when two requests arrive together. The database exclusion constraints on
holds are the backstop.

Dates are half-open: ``check_out`` is the day the guest leaves, free for the next guest. An empty
``check_out`` is an open-ended monthly stay. Availability is read from dates, never from a
scheduled job, so a booking past its move-out frees its room whether or not anything ran.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from django.db import IntegrityError, models, transaction
from django.utils import timezone

from apps.stay.exceptions import StayStateError
from apps.stay.models import (
    Room,
    StayInventoryHold,
    StayReservation,
    StaySpace,
    Unit,
    UnitReservation,
)

#: Paid reservation states that occupy their space.
PAID_ACTIVE = ("AWAITING_APPROVAL", "HELD", "PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN")
#: How far ahead a booking may start.
MAX_LEAD_DAYS = 366
_LETTERS = 26
#: Stands in for "no end" when comparing dates in Python.
OPEN_END = date.max


def bed_label(bed: int | None) -> str:
    """``1`` → "Bed A". Empty for a whole room."""
    if not bed:
        return ""
    return f"Bed {chr(ord('A') + bed - 1)}" if bed <= _LETTERS else f"Bed {bed}"


def overlapping(qs: Any, check_in: date, check_out: date | None) -> Any:
    """Rows of ``qs`` (``check_in``, nullable ``check_out``) sharing a night with the range."""
    qs = qs.filter(models.Q(check_out__isnull=True) | models.Q(check_out__gt=check_in))
    if check_out is not None:
        qs = qs.filter(check_in__lt=check_out)
    return qs


def active_holds(**filters: Any) -> Any:
    return StayInventoryHold.objects.filter(status=StayInventoryHold.Status.ACTIVE, **filters)


def _paid_in_room(room: Room, check_in: date, check_out: date | None) -> Any:
    qs = StayReservation.objects.filter(space__room=room, status__in=PAID_ACTIVE)
    qs = qs.filter(check_out__gt=check_in)
    if check_out is not None:
        qs = qs.filter(check_in__lt=check_out)
    return qs


def _unallocated_paid(
    unit: Unit, check_in: date, check_out: date | None
) -> list[tuple[date, date]]:
    """Older paid reservations held against the room type with no room chosen."""
    qs = UnitReservation.objects.filter(
        unit=unit,
        status__in=(UnitReservation.Status.HELD, UnitReservation.Status.CONFIRMED),
        check_out__gt=check_in,
    ).exclude(stay_reservation__space__isnull=False)
    if check_out is not None:
        qs = qs.filter(check_in__lt=check_out)
    return list(qs.values_list("check_in", "check_out"))


def peak_nightly(
    intervals: list[tuple[date, date | None]], *, check_in: date, check_out: date
) -> int:
    peak = 0
    night = check_in
    while night < check_out:
        peak = max(peak, sum(1 for start, end in intervals if start <= night < (end or OPEN_END)))
        night += timedelta(days=1)
    return peak


def room_conflict(
    room: Room,
    *,
    check_in: date,
    check_out: date | None,
    bed: int | None = None,
    exclude_hold_id: Any = None,
) -> str | None:
    """Why the room (or bed) cannot be taken for these dates, or ``None`` when it can."""
    holds = overlapping(active_holds(room=room), check_in, check_out)
    if exclude_hold_id is not None:
        holds = holds.exclude(id=exclude_hold_id)
    paid = _paid_in_room(room, check_in, check_out)
    if bed is None:
        if holds.exists() or paid.exists():
            return f"{room.number} is already booked for these dates."
        return None
    if holds.filter(models.Q(bed__isnull=True) | models.Q(bed=bed)).exists():
        return f"{bed_label(bed)} in {room.number} is already booked for these dates."
    if paid.exclude(space__kind="BED").exists():
        return f"{room.number} is already booked for these dates."
    sharing = max(int(room.unit.sharing_count or 1), 1)
    if holds.filter(bed__isnull=False).count() + paid.count() >= sharing:
        return f"Every bed in {room.number} is booked for these dates."
    return None


def room_has_space(room: Room, *, check_in: date, check_out: date | None) -> bool:
    """Whether any guest could still be put in this room for the dates (a bed or the room)."""
    if room.status != Room.Status.AVAILABLE:
        return False
    if room_conflict(room, check_in=check_in, check_out=check_out) is None:
        return True
    if int(room.unit.sharing_count or 1) <= 1:
        return False
    return any(
        room_conflict(room, check_in=check_in, check_out=check_out, bed=bed) is None
        for bed in range(1, int(room.unit.sharing_count) + 1)
    )


def free_rooms(
    unit: Unit, *, check_in: date, check_out: date | None, exclude_room_id: Any = None
) -> list[Room]:
    rooms = Room.objects.filter(unit=unit, status=Room.Status.AVAILABLE).select_related("unit")
    if exclude_room_id is not None:
        rooms = rooms.exclude(id=exclude_room_id)
    return [r for r in rooms if room_has_space(r, check_in=check_in, check_out=check_out)]


def free_count(unit: Unit, *, check_in: date, check_out: date | None = None) -> int:
    """Rooms of this type a guest could still get for the dates, after unallocated paid holds."""
    end = check_out or check_in + timedelta(days=1)
    unallocated = peak_nightly(
        list(_unallocated_paid(unit, check_in, check_out)), check_in=check_in, check_out=end
    )
    return max(len(free_rooms(unit, check_in=check_in, check_out=check_out)) - unallocated, 0)


def free_today(unit: Unit) -> int:
    return free_count(unit, check_in=timezone.localdate())


def unit_intervals(
    unit: Unit, *, check_in: date, check_out: date
) -> list[tuple[date, date | None]]:
    """Each room of the type that an offline booking takes on some of the dates, as one interval
    per hold, for the paid room-type check. A bed counts as its whole room (conservative)."""
    holds = overlapping(active_holds(unit=unit), check_in, check_out)
    return list(holds.values_list("check_in", "check_out"))


def _validate(*, room: Room, bed: int | None, check_in: date, check_out: date | None) -> None:
    today = timezone.localdate()
    if check_out is not None and check_out <= check_in:
        raise StayStateError("Move-out must be after move-in.", code="invalid_dates")
    if check_in > today + timedelta(days=MAX_LEAD_DAYS):
        raise StayStateError("Move-in can be at most a year ahead.", code="invalid_dates")
    sharing = max(int(room.unit.sharing_count or 1), 1)
    if bed is not None and (sharing <= 1 or not 1 <= bed <= sharing):
        raise StayStateError("Choose one of this room's beds.", code="bed_required")


def lock_unit(unit_id: Any) -> Unit:
    """Every booking writer takes this lock first: paid reservations already do."""
    return Unit.objects.select_for_update().get(id=unit_id)


@transaction.atomic
def hold_inventory(
    *,
    room: Room,
    check_in: date,
    check_out: date | None,
    source: str,
    bed: int | None = None,
    enquiry: Any = None,
    visit: Any = None,
    manual: Any = None,
    guest_name: str = "",
) -> StayInventoryHold:
    """Take a room (or one bed) for the dates. The only way an offline booking takes a room."""
    lock_unit(room.unit_id)
    room = Room.objects.select_related("unit").get(id=room.id)
    _validate(room=room, bed=bed, check_in=check_in, check_out=check_out)
    if room.status != Room.Status.AVAILABLE:
        raise StayStateError(f"{room.number} is switched off.", code="room_unavailable")
    reason = room_conflict(room, check_in=check_in, check_out=check_out, bed=bed)
    if reason:
        raise StayStateError(reason, code="room_dates_taken")
    end = check_out or check_in + timedelta(days=1)
    unallocated = peak_nightly(
        list(_unallocated_paid(room.unit, check_in, check_out)), check_in=check_in, check_out=end
    )
    if (
        unallocated
        and len(
            free_rooms(room.unit, check_in=check_in, check_out=check_out, exclude_room_id=room.id)
        )
        < unallocated
    ):
        raise StayStateError(
            "Online bookings already have every room of this type for these dates.",
            code="room_dates_taken",
        )
    try:
        with transaction.atomic():
            return StayInventoryHold.objects.create(
                property_id=room.property_id,
                unit_id=room.unit_id,
                room=room,
                bed=bed,
                check_in=check_in,
                check_out=check_out,
                source=source,
                enquiry=enquiry,
                visit=visit,
                manual=manual,
                guest_name=guest_name.strip()[:120],
            )
    except IntegrityError as exc:
        raise StayStateError(
            f"{room.number} is already booked for these dates.", code="room_dates_taken"
        ) from exc


@transaction.atomic
def change_check_out(*, hold: StayInventoryHold, check_out: date | None) -> StayInventoryHold:
    """Extend (or set) the move-out of a live booking, if the room is free for the new dates."""
    lock_unit(hold.unit_id)
    hold = StayInventoryHold.objects.select_related("room__unit").get(id=hold.id)
    if hold.status != StayInventoryHold.Status.ACTIVE:
        raise StayStateError("This booking has ended.", code="booking_closed")
    if check_out is not None and check_out <= max(hold.check_in, timezone.localdate()):
        raise StayStateError("Move-out must be after move-in and today.", code="invalid_dates")
    reason = room_conflict(
        hold.room,
        check_in=hold.check_in,
        check_out=check_out,
        bed=hold.bed,
        exclude_hold_id=hold.id,
    )
    if reason:
        raise StayStateError(reason, code="room_dates_taken")
    hold.check_out = check_out
    hold.needs_dates = False
    hold.ending_reminder_sent_at = None
    try:
        with transaction.atomic():
            hold.save(
                update_fields=("check_out", "needs_dates", "ending_reminder_sent_at", "updated_at")
            )
    except IntegrityError as exc:
        raise StayStateError(reason or "These dates are taken.", code="room_dates_taken") from exc
    return hold


def release(hold: StayInventoryHold, *, end: date | None = None) -> StayInventoryHold:
    """End the hold. ``end`` moves the move-out earlier (early checkout, a no-show) so the
    booking's history shows the nights actually held."""
    if end is not None:
        end = max(end, hold.check_in + timedelta(days=1))
        if hold.check_out is None or end < hold.check_out:
            hold.check_out = end
    hold.status = StayInventoryHold.Status.RELEASED
    hold.released_at = timezone.now()
    hold.save(update_fields=("check_out", "status", "released_at", "updated_at"))
    return hold


def current_hold(room: Room) -> StayInventoryHold | None:
    """The booking a room has today, else its next one. For the host's room list."""
    today = timezone.localdate()
    holds = list(overlapping(active_holds(room=room), today, None).order_by("check_in", "bed"))
    return holds[0] if holds else None


def free_units_filter(check_in: date, check_out: date | None) -> models.Q:
    """A ``Unit`` filter: the type has a room switched on with a free room or bed for the dates.

    For guest search. Paid online reservations have their own search
    (``platform.available_properties``)."""
    holds = active_holds(room=models.OuterRef("pk")).filter(
        models.Q(check_out__isnull=True) | models.Q(check_out__gt=check_in)
    )
    if check_out is not None:
        holds = holds.filter(check_in__lt=check_out)
    whole = holds.filter(bed__isnull=True)
    beds = (
        holds.filter(bed__isnull=False)
        .order_by()
        .values("room")
        .annotate(n=models.Count("id"))
        .values("n")
    )
    free_room = (
        Room.objects.filter(unit=models.OuterRef("pk"), status=Room.Status.AVAILABLE)
        .annotate(beds_taken=models.functions.Coalesce(models.Subquery(beds), 0))
        .filter(~models.Exists(whole), beds_taken__lt=models.F("unit__sharing_count"))
    )
    return models.Q(models.Exists(free_room))


def spaces_free_of_offline(check_start: date, check_end: date) -> models.Q:
    """A ``StaySpace`` filter for paid search: no offline booking takes it for the dates."""
    holds = active_holds(room=models.OuterRef("room")).filter(
        models.Q(check_out__isnull=True) | models.Q(check_out__gt=check_start),
        check_in__lt=check_end,
    )
    return ~models.Exists(holds.filter(bed__isnull=True)) & (
        models.Q(kind="BED") | ~models.Exists(holds)
    )


def space_conflict(space: StaySpace, *, check_in: date, check_out: date) -> str | None:
    """For a paid booking of one space: an offline booking that takes it."""
    holds = overlapping(active_holds(room_id=space.room_id), check_in, check_out)
    if holds.filter(bed__isnull=True).exists() or (space.kind != "BED" and holds.exists()):
        return "This room or bed has already been booked for these dates."
    if space.kind == "BED":
        sharing = max(int(space.room.unit.sharing_count or 1), 1)
        paid_beds = _paid_in_room(space.room, check_in, check_out).count()
        if holds.count() + paid_beds >= sharing:
            return "Every bed in this room is booked for these dates."
    return None

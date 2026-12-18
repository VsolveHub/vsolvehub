"""Who may review a stay, and which reviews guests see (proposal 0034).

A guest may review a property they actually stayed at:

* a monthly stay (PG, hostel, flat) from its move-in day, while booked or after it completed;
* a nightly stay once it is over (completed, or a paid booking checked out);
* never for a cancelled or no-show booking, a contact unlock, an enquiry or a visit alone, or
  their own property. One review per guest per property.

This trusts the host's booking and the move-in date; it does not prove the guest physically
stayed.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from django.db import models
from django.utils import timezone

from apps.stay.models import (
    Property,
    StayEnquiry,
    StayInventoryHold,
    StayReservation,
    StayReview,
)

_ENDED_BADLY = ("CANCELLED", "NO_SHOW")


def published(qs: Any) -> Any:
    return qs.filter(status=StayReview.Status.PUBLISHED)


def display_name(full_name: str) -> str:
    """ "Ravi Kumar" → "Ravi K."; one word stays as it is."""
    parts = (full_name or "").split()
    if not parts:
        return "Guest"
    if len(parts) == 1:
        return parts[0]
    return f"{parts[0]} {parts[-1][0].upper()}."


def _stays(customer: Any, prop: Property) -> list[tuple[date, date | None, str, bool]]:
    """(move-in, move-out, outcome, monthly) for each booking this guest had here."""
    from apps.stay.bookings import booking_status, is_monthly  # noqa: PLC0415

    holds = (
        StayInventoryHold.objects.filter(property=prop)
        .filter(models.Q(enquiry__customer=customer) | models.Q(visit__customer=customer))
        .select_related("enquiry", "visit", "manual")
    )
    rows: list[tuple[date, date | None, str, bool]] = [
        (
            hold.check_in,
            hold.check_out,
            booking_status(hold),
            is_monthly(prop, enquiry=hold.enquiry),
        )
        for hold in holds
    ]
    legacy = StayEnquiry.objects.filter(
        customer=customer,
        property=prop,
        status__in=(StayEnquiry.Status.CONFIRMED, StayEnquiry.Status.COMPLETED),
    ).exclude(holds__isnull=False)
    for enquiry in legacy:
        outcome = "COMPLETED" if enquiry.status == StayEnquiry.Status.COMPLETED else "BOOKED"
        rows.append(
            (enquiry.check_in, enquiry.check_out, outcome, is_monthly(prop, enquiry=enquiry))
        )
    return rows


def _eligible_from(row: tuple[date, date | None, str, bool], today: date) -> date | None:
    """The first day this booking lets the guest review, or ``None`` if it never will."""
    check_in, check_out, outcome, monthly = row
    if outcome in _ENDED_BADLY:
        return None
    if monthly:
        return check_in
    if outcome == "COMPLETED":
        return min(today, check_out or today)
    return check_out


def can_review(*, customer: Any, prop: Property, today: date | None = None) -> bool:
    """Eligible by a stay, ignoring whether they already reviewed."""
    return review_opens_on(customer=customer, prop=prop, today=today) == "now"


def review_opens_on(
    *, customer: Any, prop: Property, today: date | None = None
) -> date | str | None:
    """``"now"``, the date reviews open for this guest, or ``None`` when no stay allows one."""
    if customer is None or not getattr(customer, "is_authenticated", False):
        return None
    if prop.host.user_id == customer.id:
        return None
    today = today or timezone.localdate()
    if StayReservation.objects.filter(
        customer=customer, property=prop, status=StayReservation.Status.CHECKED_OUT
    ).exists():
        return "now"
    soonest: date | None = None
    for row in _stays(customer, prop):
        opens = _eligible_from(row, today)
        if opens is None:
            continue
        if opens <= today:
            return "now"
        soonest = opens if soonest is None else min(soonest, opens)
    return soonest


def review_state(*, customer: Any, prop: Property) -> tuple[bool, date | None]:
    """For the property page: (can write now, the date it opens when not yet)."""
    if customer is None or not getattr(customer, "is_authenticated", False):
        return False, None
    if StayReview.objects.filter(customer=customer, property=prop).exists():
        return False, None
    opens = review_opens_on(customer=customer, prop=prop)
    if opens == "now":
        return True, None
    return False, opens if isinstance(opens, date) else None


def set_hidden(*, review: StayReview, hidden: bool, actor: Any, reason: str) -> StayReview:
    """Ops hides or restores a review. Hidden reviews are not shown or counted."""
    from apps.identity.services import record_access_event  # noqa: PLC0415
    from apps.stay.exceptions import StayStateError  # noqa: PLC0415

    reason = (reason or "").strip()
    if hidden and not reason:
        raise StayStateError("Give a reason for hiding this review.", code="reason_required")
    review.status = StayReview.Status.HIDDEN if hidden else StayReview.Status.PUBLISHED
    review.hidden_reason = reason[:240] if hidden else ""
    review.hidden_at = timezone.now() if hidden else None
    review.save(update_fields=("status", "hidden_reason", "hidden_at"))
    record_access_event(
        actor=actor,
        subject_user=review.customer,
        action="operations.stay_review_hidden" if hidden else "operations.stay_review_restored",
        object_type="stay_review",
        object_id=review.id,
        metadata={"reason": reason[:240], "property_id": str(review.property_id)},
    )
    return review

"""After a vehicle rental: fines and tolls that arrive late, and ratings.

A fine or toll is money the partner asks for once the rental is over. It has to be dated while
the customer had the vehicle and carry a photo of the notice. The deposit has usually gone back
by then, so the customer pays it on its own, or disputes it and Operations decides.

A rental is rated once by each side, and only after it is complete. Operations can hide a review.
"""

from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any, Final
from uuid import UUID

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Avg, Count
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.commerce.services import _request_automatic_refund, initiate_standalone_payment_attempt
from apps.payouts.services import record_adjustment
from apps.rental.models import RentalBooking
from apps.rental.services import (
    RentalStateError,
    _notify_customer,
    _notify_operations,
    _notify_owner,
    _rupees,
)
from apps.rental.vehicles import returns
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.conditions import arrived_photos
from apps.rental.vehicles.models import (
    ConditionPhoto,
    RentalFine,
    RentalReview,
    RentalVehicle,
    VehicleBooking,
)

_By = ConditionPhoto.TakenBy
_Fine = RentalFine.Status
_Reason = returns._Reason

PURPOSE: Final = "rental.booking.after"
#: How long after the return a partner can still add a fine or toll.
FINE_DAYS: Final = 30
FINE_REASONS: Final = (_Reason.TOO_HIGH.value, _Reason.INCORRECT.value)
MAX_FINE_PAISE: Final = returns.MAX_CLAIM_PAISE
#: The key of a fine's payment starts with this, so the capture step can tell it from a balance.
FINE_KEY: Final = "a7-fine"

#: Short words a customer can tick on a rating.
REVIEW_TAGS: Final = ("CLEAN", "EASY_PICKUP", "HELPFUL", "ON_TIME")
MAX_STARS: Final = 5

_OPEN_ATTEMPTS = returns._OPEN_ATTEMPTS


def _locked(booking_id: UUID) -> RentalBooking:
    return vehicle_bookings().select_for_update(of=("self",)).get(pk=booking_id)


def _owned(booking: RentalBooking, partner: Any) -> None:
    if booking.asset.partner_id != partner.pk:
        raise RentalStateError("That booking is not yours.", code="vehicle_not_yours")


def completed(booking: RentalBooking) -> bool:
    """The vehicle is back and its deposit is decided. A cancelled rental never gets here."""
    return booking.vehicle_rental.settled_at is not None


# Fines and tolls --------------------------------------------------------------------------------


def fine_until(rental: VehicleBooking) -> datetime | None:
    """The last moment a partner can add one. None while the vehicle is still out."""
    back = returns.returned_time(rental)
    return back + timedelta(days=FINE_DAYS) if back is not None else None


def can_add_fine(booking: RentalBooking) -> bool:
    until = fine_until(booking.vehicle_rental)
    return (
        booking.status in (RentalBooking.Status.RETURNED, RentalBooking.Status.DISPUTED)
        and booking.vehicle_rental.handed_over_at is not None
        and until is not None
        and timezone.now() <= until
    )


def require_can_add_fine(*, booking: RentalBooking, partner: Any) -> None:
    _owned(booking, partner)
    if not can_add_fine(booking):
        raise RentalStateError(
            f"Fines and tolls can be added for {FINE_DAYS} days after the return.",
            code="fine_closed",
        )


def add_fine(
    *,
    booking: RentalBooking,
    partner: Any,
    kind: str,
    occurred_at: datetime,
    place: str,
    amount_paise: int,
    photo_ids: Sequence[UUID],
) -> None:
    require_can_add_fine(booking=booking, partner=partner)
    place = place.strip()
    rental = booking.vehicle_rental
    back = returns.returned_time(rental)
    if not (rental.handed_over_at and back and rental.handed_over_at <= occurred_at <= back):
        raise RentalStateError(
            "That date is outside this rental. Check the notice.", code="fine_outside_rental"
        )
    if not place:
        raise RentalStateError("Say where it happened.", code="fine_place_required")
    if not 0 < amount_paise <= MAX_FINE_PAISE:
        raise RentalStateError("Check the amount.", code="return_amount_invalid")
    if not photo_ids:
        raise RentalStateError("Add a photo of the notice.", code="fine_proof_required")
    photos = arrived_photos(rental=rental, taken_by=_By.PARTNER, photo_ids=photo_ids)
    with transaction.atomic():
        booking = _locked(booking.pk)
        same = {"kind": kind, "occurred_at": occurred_at, "amount_paise": amount_paise}
        if RentalFine.objects.filter(rental_id=booking.pk, **same).exists():
            return  # A second tap, or a retry after the reply was lost.
        fine = RentalFine.objects.create(rental=booking.vehicle_rental, place=place, **same)
        fine.photos.set(photos)
        _notify_customer(
            booking,
            "rental_vehicle_fine_sent",
            f"rental-fine-sent:{fine.pk}",
            purpose=PURPOSE,
            amount_asked=_rupees(amount_paise),
        )


def _fine(booking: RentalBooking, fine_id: UUID) -> RentalFine:
    fine = RentalFine.objects.filter(pk=fine_id, rental_id=booking.pk).first()
    if fine is None:
        raise RentalStateError("That charge is not on this rental.", code="return_no_charge")
    return fine


def require_can_dispute_fine(*, booking: RentalBooking, fine_id: UUID) -> None:
    if _fine(booking, fine_id).status != _Fine.WAITING:
        raise RentalStateError("You have already answered.", code="return_answered")


def dispute_fine(
    *,
    booking: RentalBooking,
    fine_id: UUID,
    reason: str,
    note: str,
    photo_ids: Sequence[UUID] = (),
) -> None:
    note = note.strip()
    if reason not in FINE_REASONS or not note:
        raise RentalStateError("Say what is wrong with the charge.", code="return_reason_required")
    photos = arrived_photos(
        rental=booking.vehicle_rental, taken_by=_By.CUSTOMER, photo_ids=photo_ids
    )
    with transaction.atomic():
        booking = _locked(booking.pk)
        fine = _fine(booking, fine_id)
        if fine.status == _Fine.DISPUTED:
            return
        if fine.status != _Fine.WAITING:
            raise RentalStateError("You have already answered.", code="return_answered")
        fine.status = _Fine.DISPUTED
        fine.dispute_reason = reason
        fine.dispute_note = note
        fine.answered_at = timezone.now()
        fine.save(update_fields=("status", "dispute_reason", "dispute_note", "answered_at"))
        fine.photos.add(*photos)
        _notify_operations(
            booking,
            "rental_vehicle_fine_disputed",
            f"rental-fine-disputed:{fine.pk}",
            purpose=PURPOSE,
            amount_asked=_rupees(fine.amount_paise),
        )


@transaction.atomic
def decide_fine(*, fine_id: UUID, approved_paise: int, note: str, actor: Any) -> None:
    """Operations settles a disputed fine: anything from nothing up to what was asked."""
    found = RentalFine.objects.get(pk=fine_id)
    booking = _locked(found.rental_id)
    fine = RentalFine.objects.get(pk=fine_id)
    decided = (_Fine.APPROVED, _Fine.DISMISSED, _Fine.PAID)
    if fine.status in decided and fine.approved_paise == approved_paise:
        return
    if fine.status != _Fine.DISPUTED:
        raise RentalStateError(
            "This charge is not waiting for a decision.", code="return_no_charge"
        )
    if not 0 <= approved_paise <= fine.amount_paise:
        raise RentalStateError(
            "Approve no more than was asked.", code="return_approved_above_claim"
        )
    fine.status = _Fine.APPROVED if approved_paise else _Fine.DISMISSED
    fine.approved_paise = approved_paise
    fine.decision_note = note.strip()
    fine.decided_by = actor
    fine.decided_at = timezone.now()
    fine.save(
        update_fields=("status", "approved_paise", "decision_note", "decided_by", "decided_at")
    )
    key = f"rental-fine-decided:{fine.pk}"
    _notify_customer(
        booking,
        "rental_vehicle_fine_decided",
        f"{key}:customer",
        purpose=PURPOSE,
        approved_amount=_rupees(approved_paise),
    )
    _notify_owner(
        booking,
        "rental_vehicle_fine_decided_owner",
        f"{key}:owner",
        purpose=PURPOSE,
        approved_amount=_rupees(approved_paise),
    )


def fine_due_paise(fine: RentalFine) -> int:
    """What the customer can pay now."""
    if fine.status == _Fine.WAITING:
        return fine.amount_paise
    if fine.status == _Fine.APPROVED:
        return fine.approved_paise or 0
    return 0


@transaction.atomic
def pay_fine(*, booking_id: UUID, fine_id: UUID) -> PaymentAttempt:
    """The payment for one fine: the one already open, or a new one."""
    booking = _locked(booking_id)
    fine = _fine(booking, fine_id)
    due = fine_due_paise(fine)
    if not due:
        raise RentalStateError("There is nothing to pay.", code="return_no_balance")
    if fine.payment_attempt_id is not None:
        current = PaymentAttempt.objects.get(pk=fine.payment_attempt_id)
        # Operations may have changed the amount since this payment was opened.
        if current.status in _OPEN_ATTEMPTS and current.amount_paise == due:
            return current
    fine.tries += 1
    fine.payment_attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.A7_RENTAL_CHARGE,
        amount_paise=due,
        idempotency_key=f"{FINE_KEY}:{fine.pk}:{fine.tries}",
        expires_at=timezone.now() + timedelta(seconds=settings.M1_PAYMENT_WINDOW_SECONDS),
        customer=booking.customer,
    )
    fine.save(update_fields=("tries", "payment_attempt"))
    return fine.payment_attempt


@transaction.atomic
def complete_fine_payment(*, payment_attempt_id: UUID) -> bool:
    """Money for a fine arrived. The partner is credited now, and not before.

    Always True: money it cannot use is sent back here, with its own reason.
    """
    attempt = PaymentAttempt.objects.get(pk=payment_attempt_id)
    found = RentalFine.objects.get(pk=UUID(attempt.idempotency_key.split(":")[1]))
    booking = _locked(found.rental_id)
    fine = RentalFine.objects.get(pk=found.pk)
    if fine.status == _Fine.PAID:
        if fine.payment_attempt_id != attempt.pk:
            _request_automatic_refund(attempt=attempt, reason_code="rental_charge_paid_twice")
        return True
    if attempt.amount_paise > fine_due_paise(fine):
        # Operations lowered or dropped it while the customer was paying.
        _request_automatic_refund(attempt=attempt, reason_code="rental_fine_changed")
        return True
    fine.status = _Fine.PAID
    fine.approved_paise = attempt.amount_paise
    fine.paid_at = timezone.now()
    fine.payment_attempt = attempt
    fine.save(update_fields=("status", "approved_paise", "paid_at", "payment_attempt"))
    record_adjustment(
        partner_id=booking.asset.partner_id,
        corrects_id=None,
        net_paise=attempt.amount_paise,
        reason=f"Rental fine or toll ({booking.pk})",
        actor=booking.customer,
        idempotency_key=f"rental-fine:{fine.pk}",
    )
    _notify_owner(
        booking,
        "rental_vehicle_fine_paid",
        f"rental-fine-paid:{fine.pk}",
        purpose=PURPOSE,
        amount_asked=_rupees(attempt.amount_paise),
    )
    return True


# Ratings ----------------------------------------------------------------------------------------


def review_of(booking_id: UUID, side: str) -> RentalReview | None:
    return RentalReview.objects.filter(rental_id=booking_id, by=side).first()


def can_review(booking: RentalBooking, side: str) -> bool:
    return completed(booking) and review_of(booking.pk, side) is None


def _require_score(score: int | None) -> None:
    if score is None or not 1 <= score <= MAX_STARS:
        raise RentalStateError("Choose from 1 to 5 stars.", code="review_score_required")


def add_review(
    *,
    booking: RentalBooking,
    side: str,
    vehicle_score: int | None = None,
    partner_score: int | None = None,
    customer_score: int | None = None,
    tags: Sequence[str] = (),
    comment: str = "",
) -> None:
    """One rating from one side. A second one is ignored, so a retry is safe."""
    if not completed(booking):
        raise RentalStateError(
            "You can rate this rental once it is complete.", code="review_not_open"
        )
    if side == RentalReview.Side.CUSTOMER:
        _require_score(vehicle_score)
        _require_score(partner_score)
        scores: dict[str, Any] = {
            "vehicle_score": vehicle_score,
            "partner_score": partner_score,
            "tags": [tag for tag in REVIEW_TAGS if tag in tags],
            "comment": comment.strip(),
        }
    else:
        _require_score(customer_score)
        scores = {"customer_score": customer_score}
    if review_of(booking.pk, side) is not None:
        return
    try:
        with transaction.atomic():
            RentalReview.objects.create(
                rental_id=booking.pk, vehicle_id=booking.asset_id, by=side, **scores
            )
    except IntegrityError:
        return  # A second tap got there first.


@transaction.atomic
def reply_to_review(*, review_id: UUID, partner: Any, reply: str) -> None:
    review = (
        RentalReview.objects.select_for_update(of=("self",))
        .filter(
            pk=review_id,
            vehicle__asset__partner=partner,
            by=RentalReview.Side.CUSTOMER,
            hidden_at__isnull=True,
        )
        .first()
    )
    reply = reply.strip()
    if review is None:
        raise RentalStateError("That review is not yours to answer.", code="review_not_yours")
    if not reply:
        raise RentalStateError("Write a reply.", code="review_reply_required")
    if review.replied_at is not None:
        if review.reply == reply:
            return
        raise RentalStateError("You have already replied.", code="review_replied")
    review.reply = reply
    review.replied_at = timezone.now()
    review.save(update_fields=("reply", "replied_at"))


@transaction.atomic
def set_review_hidden(*, review_id: UUID, hidden: bool, reason: str, actor: Any) -> None:
    review = RentalReview.objects.select_for_update().get(pk=review_id)
    reason = reason.strip()
    if hidden and not reason:
        raise RentalStateError("Say why it is hidden.", code="review_reason_required")
    review.hidden_at = (review.hidden_at or timezone.now()) if hidden else None
    review.hidden_by = actor if hidden else None
    review.hidden_reason = reason if hidden else ""
    review.save(update_fields=("hidden_at", "hidden_by", "hidden_reason"))


def shown_reviews() -> Any:
    """Customers' reviews that anyone may see."""
    return RentalReview.objects.filter(by=RentalReview.Side.CUSTOMER, hidden_at__isnull=True)


def reviewer_name(user: Any) -> str:
    """ "Ananya Rao" -> "Ananya R.". Never a phone number."""
    name = getattr(user, "display_name", "") or getattr(user, "full_name", "")
    parts = str(name or "").split()
    if not parts:
        return "Customer"
    return parts[0] if len(parts) == 1 else f"{parts[0]} {parts[-1][0]}."


def score_of(reviews: Any, field: str) -> dict[str, Any]:
    """Average to one decimal, how many, and how many of each star, five first."""
    totals = reviews.aggregate(average=Avg(field), count=Count("id"))
    each = dict(reviews.values_list(field).annotate(n=Count("id")))
    return {
        "average": round(float(totals["average"]), 1) if totals["average"] else None,
        "count": totals["count"],
        "stars": [each.get(score, 0) for score in (5, 4, 3, 2, 1)],
    }


def ratings_for(vehicle_ids: Sequence[UUID]) -> dict[Any, dict[str, Any]]:
    """Average and count for a page of vehicle cards, in one query."""
    found = {
        row["vehicle_id"]: {"average": round(float(row["average"]), 1), "count": row["count"]}
        for row in shown_reviews()
        .filter(vehicle_id__in=vehicle_ids)
        .values("vehicle_id")
        .annotate(average=Avg("vehicle_score"), count=Count("id"))
        .order_by()
    }
    return {pk: found.get(pk, {"average": None, "count": 0}) for pk in vehicle_ids}


def rating_of(vehicle: RentalVehicle) -> dict[str, Any]:
    return score_of(shown_reviews().filter(vehicle=vehicle), "vehicle_score")

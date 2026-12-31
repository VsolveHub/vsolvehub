"""Handing a vehicle over: licence, condition, the customer's answer, then the code.

The order is kept here, not in the apps. Every action locks the booking and asks `_refuse_closed`
and `step_of` first, so no step can be taken early by calling the server directly. The collection
code is made only when the customer confirms the condition, and `code_for_customer` is the only
thing that gives it out.

The checks open an hour before the booked start time, so they are done when it comes. The code is
taken only from the start time itself: the rental never begins before the hours paid for.
"""

import secrets
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any, Final
from uuid import UUID

from django.db import transaction
from django.utils import timezone

from apps.identity.services import record_access_event
from apps.rental.models import RentalBooking, RentalTransportRequest
from apps.rental.services import (
    HANDOVER_PIN_LENGTH,
    RentalStateError,
    _customer_name,
    _notify_customer,
    _notify_operations,
    _notify_owner,
    _require_rental_capability,
    begin_rental,
    verify_handover_pin,
)
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.conditions import arrived_photos
from apps.rental.vehicles.kinds import VehicleKind
from apps.rental.vehicles.licences import (
    MISMATCH,
    PROBLEMS,
    Need,
    class_needed,
    photo_urls,
    problem_with,
)
from apps.rental.vehicles.models import (
    ConditionPhoto,
    ConditionRecord,
    DrivingLicence,
    LicencePhoto,
    RentalVehicle,
    VehicleBooking,
    VehiclePaper,
)
from apps.rental.vehicles.papers import is_expired, paper_url, papers_are_valid
from common.observability.context import get_request_id

_Status = RentalBooking.Status
_Answer = ConditionRecord.Answer
_Angle = ConditionPhoto.Angle
_By = ConditionPhoto.TakenBy

LICENCE: Final = "LICENCE"
CONDITION: Final = "CONDITION"
WAITING: Final = "WAITING"
DIFFERENT: Final = "DIFFERENT"
CODE: Final = "CODE"
DONE: Final = "DONE"
STEPS: Final = (LICENCE, CONDITION, WAITING, DIFFERENT, CODE, DONE)

VEHICLE_PAPERS: Final = "VEHICLE_PAPERS"
SPARE_KEY: Final = "SPARE_KEY"
HELMETS: Final = "HELMETS"
PRIMARY_KEY: Final = "PRIMARY_KEY"
ITEMS: Final = (VEHICLE_PAPERS, SPARE_KEY, HELMETS, PRIMARY_KEY)

MAX_CUSTOMER_PHOTOS: Final = 4
#: A four-digit code has 10,000 values, so a few wrong ones stop the guessing for a while.
CODE_TRIES: Final = 5
CODE_LOCK: Final = timedelta(minutes=15)

#: How long before the booked start the checks open. The apps know it as `HANDOVER_OPENS_HOURS`.
OPENS_BEFORE: Final = timedelta(hours=1)
TOO_EARLY: Final = "handover_too_early"
LICENCE_VIEW_ACTION: Final = "partner.driving_licence.view"
MISMATCH_CLEARED_ACTION: Final = "operations.driving_licence.mismatch_cleared"
PURPOSE: Final = "rental.booking.handover"

#: The papers the customer carries while they have the vehicle.
CARRIED_PAPERS: Final = (VehiclePaper.Kind.REGISTRATION, VehiclePaper.Kind.INSURANCE)


# Where the handover stands --------------------------------------------------------------------


def angles_for(vehicle: RentalVehicle) -> tuple[str, ...]:
    """The photos every record needs, in the order they are taken."""
    inside = (_Angle.INTERIOR,) if vehicle.kind == VehicleKind.CAR else ()
    return (_Angle.FRONT, _Angle.REAR, _Angle.LEFT, _Angle.RIGHT, *inside, _Angle.DASHBOARD)


def items_for(vehicle: RentalVehicle) -> tuple[str, ...]:
    """What can be handed over with this vehicle."""
    if vehicle.kind == VehicleKind.CAR:
        return (VEHICLE_PAPERS, SPARE_KEY, PRIMARY_KEY)
    helmets = (HELMETS,) if vehicle.helmet_count else ()
    return (VEHICLE_PAPERS, *helmets, PRIMARY_KEY)


def latest_record(booking: RentalBooking) -> ConditionRecord | None:
    return (
        ConditionRecord.objects.filter(rental_id=booking.pk, stage=ConditionRecord.Stage.HANDOVER)
        .prefetch_related("photos")
        .order_by("-revision")
        .first()
    )


def step_of(booking: RentalBooking, record: ConditionRecord | None) -> str:
    """The one thing that can happen next."""
    if booking.status not in (_Status.CONFIRMED, _Status.CANCELLED):
        return DONE
    if booking.vehicle_rental.licence_checked_at is None:
        return LICENCE
    if record is None:
        return CONDITION
    return {_Answer.WAITING: WAITING, _Answer.DIFFERENT: DIFFERENT}.get(
        _Answer(record.answer), CODE
    )


def _wrong_time(rental: VehicleBooking, now: datetime) -> RentalStateError | None:
    if now < rental.starts_at - OPENS_BEFORE:
        return RentalStateError(
            "It's too early. The handover opens an hour before the booked start time.",
            code=TOO_EARLY,
        )
    if now >= rental.ends_at:
        return RentalStateError(
            "The booked time has ended. Contact support.", code="handover_too_late"
        )
    return None


def _not_out_yet(booking: RentalBooking) -> bool:
    return (
        booking.pickup_or_delivery_mode == RentalBooking.Mode.DELIVERY
        and booking.transport.status != RentalTransportRequest.Status.OUT_FOR_DELIVERY
    )


def closed_reason(booking: RentalBooking) -> RentalStateError | None:
    """Why nothing about this handover may happen now, or None when it may go on."""
    now = timezone.now()
    if booking.status != _Status.CONFIRMED:
        return RentalStateError("This booking can't be handed over.", code="handover_not_open")
    if wrong_time := _wrong_time(booking.vehicle_rental, now):
        return wrong_time
    if _not_out_yet(booking):
        return RentalStateError(
            "Start the delivery first, then hand over the vehicle.", code="handover_not_out"
        )
    if not papers_are_valid(booking.asset.vehicle.papers.all(), timezone.localdate(now)):
        return RentalStateError(
            "A paper for this vehicle has expired, so it can't be handed over.",
            code="vehicle_papers_expired",
        )
    if booking.vehicle_rental.licence_mismatch_at is not None:
        return RentalStateError("Keep the keys until support resolves the mismatch.", code=MISMATCH)
    return None


def _refuse_closed(booking: RentalBooking) -> None:
    if reason := closed_reason(booking):
        raise reason


def code_for_customer(booking: RentalBooking, record: ConditionRecord | None) -> str:
    """The collection code, or nothing while any step before it is open."""
    if closed_reason(booking) is not None or step_of(booking, record) != CODE:
        return ""
    return booking.handover_pin_hash


def _locked(booking_id: UUID) -> RentalBooking:
    """Read fresh under a lock. Cancelling takes the same lock, so only one of the two happens."""
    return vehicle_bookings().select_for_update(of=("self",)).get(pk=booking_id)


def _owned(booking: RentalBooking, partner: Any) -> None:
    _require_rental_capability(partner)
    if booking.asset.partner_id != partner.pk:
        raise PermissionError("Not your booking.")


def _update(booking: RentalBooking, **changes: Any) -> None:
    VehicleBooking.objects.filter(pk=booking.pk).update(**changes)


# Step 1: the licence --------------------------------------------------------------------------


def masked_number(number: str) -> str:
    """The state, office and last four: enough to match it with the original."""
    return f"{number[:2]} {number[2:4]} •••• {number[-4:]}"


def _licence_of(booking: RentalBooking) -> DrivingLicence:
    licence = booking.vehicle_rental.licence
    if licence is None or licence.status == DrivingLicence.Status.ERASED:
        raise RentalStateError(
            "There is no licence for this booking. Contact support.",
            code="licence_required",
        )
    return licence


def _refuse_licence_look(booking: RentalBooking) -> None:
    """Open from the payment to the handover, so the partner can look before they set off."""
    if booking.status != _Status.CONFIRMED:
        raise RentalStateError("This licence can't be opened now.", code="handover_not_open")
    wrong_time = _wrong_time(booking.vehicle_rental, timezone.now())
    if wrong_time is not None and wrong_time.code != TOO_EARLY:
        raise wrong_time


def open_licence_for_partner(*, booking: RentalBooking, partner: Any, actor: Any) -> dict[str, Any]:
    """What the partner compares with the original. Each look is recorded first."""
    _owned(booking, partner)
    _refuse_licence_look(booking)
    licence = _licence_of(booking)
    record_access_event(
        actor=actor,
        subject_user=booking.customer,
        action=LICENCE_VIEW_ACTION,
        object_type="driving_licence",
        object_id=licence.pk,
        request_id=get_request_id() or "",
        metadata={"booking_id": str(booking.pk)},
    )
    return {
        "name": _customer_name(booking.customer),
        "number": masked_number(licence.licence_number),
        "licence_class": licence.licence_class,
        "expires_on": licence.expires_on,
        "date_of_birth": licence.date_of_birth,
        "photo_url": photo_urls(licence)[LicencePhoto.Side.FRONT],
    }


@transaction.atomic
def check_licence(*, booking: RentalBooking, partner: Any, matches: bool) -> None:
    """The partner compared the original with the person and the photo."""
    _owned(booking, partner)
    booking = _locked(booking.pk)
    rental = booking.vehicle_rental
    if not matches and rental.licence_mismatch_at is not None:
        return  # Already reported.
    _refuse_closed(booking)
    now = timezone.now()
    if not matches:
        _update(booking, licence_mismatch_at=now, licence_checked_at=None)
        _notify_operations(
            booking,
            "rental_licence_mismatch",
            f"rental-licence-mismatch:{booking.pk}:{now.timestamp()}",
            purpose=PURPOSE,
            partner_name=booking.asset.partner.display_name,
        )
        return
    if rental.licence_checked_at is not None:
        return
    need = Need.of(class_needed(booking.asset.vehicle), rental.starts_at, rental.days)
    if problem := problem_with(_licence_of(booking), need):
        raise RentalStateError(PROBLEMS[problem], code=problem)
    _update(booking, licence_checked_at=now)


@transaction.atomic
def clear_mismatch(*, booking_id: UUID, actor: Any) -> None:
    """Operations settled it. The partner checks the licence again before anything else."""
    booking = _locked(booking_id)
    if booking.vehicle_rental.licence_mismatch_at is None:
        raise RentalStateError(
            "There is no licence problem waiting on this booking.", code="licence_mismatch_missing"
        )
    now = timezone.now()
    _update(booking, licence_mismatch_at=None)
    record_access_event(
        actor=actor,
        subject_user=booking.customer,
        action=MISMATCH_CLEARED_ACTION,
        object_type="rental_booking",
        object_id=booking.pk,
        request_id=get_request_id() or "",
    )
    _notify_owner(
        booking,
        "rental_licence_mismatch_cleared",
        f"rental-licence-mismatch-cleared:{booking.pk}:{now.timestamp()}",
        purpose=PURPOSE,
    )


# Step 2: the condition ------------------------------------------------------------------------


def require_can_photograph(*, booking: RentalBooking, partner: Any) -> None:
    _owned(booking, partner)
    _refuse_closed(booking)
    _refuse_recording(booking, latest_record(booking))


def _refuse_recording(booking: RentalBooking, record: ConditionRecord | None) -> None:
    step = step_of(booking, record)
    if step == LICENCE:
        raise RentalStateError("Check the licence first.", code="licence_check_first")
    if step == WAITING:
        raise RentalStateError(
            "The customer is checking the record you sent.", code="condition_waiting"
        )
    if step == CODE:
        raise RentalStateError(
            "The customer has confirmed the condition. Ask for the code.",
            code="condition_confirmed",
        )


def record_condition(
    *,
    booking: RentalBooking,
    partner: Any,
    odometer_km: int,
    fuel_percent: int,
    marks: str,
    items: Sequence[str],
    photo_ids: Sequence[UUID],
) -> ConditionRecord:
    """Send the vehicle's condition to the customer. After a difference this is the update."""
    require_can_photograph(booking=booking, partner=partner)
    vehicle = booking.asset.vehicle
    if not set(items) <= set(items_for(vehicle)):
        raise RentalStateError("Check the items handed over.", code="condition_items_invalid")
    photos = arrived_photos(
        rental=booking.vehicle_rental, taken_by=_By.PARTNER, photo_ids=photo_ids
    )
    if sorted(photo.angle for photo in photos) != sorted(angles_for(vehicle)):
        raise RentalStateError(
            "Take every photo once before you send the record.", code="condition_photos_missing"
        )
    with transaction.atomic():
        booking = _locked(booking.pk)
        _refuse_closed(booking)
        previous = latest_record(booking)
        _refuse_recording(booking, previous)
        record = ConditionRecord.objects.create(
            rental=booking.vehicle_rental,
            stage=ConditionRecord.Stage.HANDOVER,
            revision=(previous.revision if previous else 0) + 1,
            odometer_km=odometer_km,
            fuel_percent=fuel_percent,
            marks=marks.strip(),
            items=[item for item in ITEMS if item in items],
        )
        record.photos.set(photos)
        _notify_customer(
            booking,
            "rental_condition_ready",
            f"rental-condition-ready:{record.pk}",
            purpose=PURPOSE,
        )
    return record


# Step 3: the customer's answer ----------------------------------------------------------------


def _answerable(booking: RentalBooking, record_id: UUID) -> ConditionRecord:
    """The record on the customer's screen, only while it is still the newest one."""
    record = latest_record(booking)
    if record is None:
        raise RentalStateError(
            "The partner has not recorded the condition yet.", code="condition_missing"
        )
    if record.pk != record_id:
        raise RentalStateError(
            "The partner updated the record. Check it again.", code="condition_updated"
        )
    return record


def require_can_add_photo(booking: RentalBooking) -> None:
    _refuse_closed(booking)
    if step_of(booking, latest_record(booking)) != WAITING:
        raise RentalStateError(
            "There is no record waiting for your answer.", code="condition_not_waiting"
        )


def answer_condition(
    *,
    booking: RentalBooking,
    record_id: UUID,
    matches: bool,
    difference: str = "",
    photo_ids: Sequence[UUID] = (),
) -> None:
    """The customer confirms the record they are looking at, or says what is different."""
    difference = difference.strip()
    if not matches and not difference:
        raise RentalStateError("Describe what is different.", code="condition_difference_required")
    if len(set(photo_ids)) > MAX_CUSTOMER_PHOTOS:
        raise RentalStateError(
            f"Add up to {MAX_CUSTOMER_PHOTOS} photos.", code="condition_too_many_photos"
        )
    photos = arrived_photos(
        rental=booking.vehicle_rental, taken_by=_By.CUSTOMER, photo_ids=photo_ids
    )
    with transaction.atomic():
        booking = _locked(booking.pk)
        _refuse_closed(booking)
        record = _answerable(booking, record_id)
        answer = _Answer.CONFIRMED if matches else _Answer.DIFFERENT
        if record.answer == answer:
            return  # A double tap, or a retry after the reply was lost.
        if step_of(booking, record) != WAITING:
            raise RentalStateError(
                "You have already answered this record.", code="condition_not_waiting"
            )
        record.answer = answer
        record.difference = "" if matches else difference
        record.answered_at = timezone.now()
        record.save(update_fields=("answer", "difference", "answered_at"))
        record.photos.add(*photos)
        if matches:
            _new_code(booking)
        _notify_owner(
            booking,
            "rental_condition_confirmed" if matches else "rental_condition_different",
            f"rental-condition-answered:{record.pk}",
            purpose=PURPOSE,
            customer_name=_customer_name(booking.customer),
        )


def _new_code(booking: RentalBooking) -> None:
    """The code exists only from this moment. What was stored at booking never worked."""
    code = secrets.randbelow(10**HANDOVER_PIN_LENGTH)
    RentalBooking.objects.filter(pk=booking.pk).update(
        handover_pin_hash=f"{code:0{HANDOVER_PIN_LENGTH}d}", updated_at=timezone.now()
    )
    _update(booking, code_failures=0, code_locked_until=None)


# Step 4: the code -----------------------------------------------------------------------------


def hand_over(*, booking: RentalBooking, partner: Any, code: str) -> None:
    """Start the rental with the customer's code."""
    _owned(booking, partner)
    if refusal := _try_code(booking.pk, code):
        # Raised here, after the transaction, so that the wrong try stays counted.
        raise refusal


@transaction.atomic
def _try_code(booking_id: UUID, code: str) -> RentalStateError | None:
    booking = _locked(booking_id)
    rental = booking.vehicle_rental
    if booking.status == _Status.HANDOVER:
        return None  # A double tap.
    _refuse_closed(booking)
    if step_of(booking, latest_record(booking)) != CODE:
        raise RentalStateError(
            "The customer must confirm the vehicle's condition first.", code="handover_not_ready"
        )
    now = timezone.now()
    if now < rental.starts_at:
        raise RentalStateError(
            "The checks are done. Enter the code from the booked start time.", code=TOO_EARLY
        )
    if rental.code_locked_until is not None and rental.code_locked_until > now:
        return _too_many_tries()
    if not verify_handover_pin(booking=booking, pin=code):
        failures = rental.code_failures + 1
        if failures < CODE_TRIES:
            _update(booking, code_failures=failures)
            return RentalStateError(
                "Incorrect code. Ask the customer to check it.", code="handover_pin_invalid"
            )
        _update(booking, code_failures=0, code_locked_until=now + CODE_LOCK)
        return _too_many_tries()
    _update(booking, handed_over_at=now, code_failures=0, code_locked_until=None)
    begin_rental(booking)
    return None


def _too_many_tries() -> RentalStateError:
    return RentalStateError(
        "Too many wrong codes. Wait 15 minutes, then try again.", code="handover_code_locked"
    )


# During the rental ----------------------------------------------------------------------------


def papers_for_customer(booking: RentalBooking) -> list[dict[str, Any]]:
    """Registration and insurance, only while the customer has the vehicle."""
    if booking.status != _Status.HANDOVER:
        raise RentalStateError(
            "The vehicle papers open when your rental starts.", code="vehicle_papers_closed"
        )
    newest: dict[str, VehiclePaper] = {}
    today = timezone.localdate()
    for paper in booking.asset.vehicle.papers.filter(
        kind__in=CARRIED_PAPERS, status=VehiclePaper.Status.APPROVED
    ).order_by("version"):
        if not is_expired(paper, today):
            newest[paper.kind] = paper
    return [
        {
            "kind": kind,
            "expires_on": newest[kind].expires_on,
            "content_type": newest[kind].content_type,
            "url": paper_url(newest[kind]),
        }
        for kind in CARRIED_PAPERS
        if kind in newest
    ]

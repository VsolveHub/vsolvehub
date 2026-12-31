"""Taking a vehicle back: the inspection, the charges, the customer's answer and the deposit.

One rule runs through it. The deposit moves once, when every charge is settled, and never for more
than was asked. Until then nothing is refunded and nothing is kept:

* no charges: the whole deposit goes back at once;
* the customer accepts or disputes each charge, and Operations decides the disputed ones;
* the partner who does nothing within the inspection time asks for nothing. That time starts when
  either side first says the vehicle is back, so the customer's own report can start it;
* what is above the deposit is paid by the customer, and the partner gets it only then.

Every action locks the booking and checks where it stands, so no step can be taken twice or early.
"""

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any, Final
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.services import _request_automatic_refund, initiate_standalone_payment_attempt
from apps.payouts.models import PartnerEarningHold
from apps.payouts.services import place_earning_hold, record_adjustment, release_payout_hold
from apps.rental.models import AssetReservation, RentalBooking, RentalDeposit
from apps.rental.services import (
    RentalStateError,
    _apply_deposit_decision,
    _customer_name,
    _notify_customer,
    _notify_operations,
    _notify_owner,
    _require_rental_capability,
    _rupees,
    finish_return,
)
from apps.rental.vehicles import handover
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.conditions import arrived_photos
from apps.rental.vehicles.models import (
    ConditionPhoto,
    ConditionRecord,
    RentalCharge,
    RentalExtension,
    VehicleBooking,
)

logger = logging.getLogger(__name__)

_Status = RentalBooking.Status
_Charge = RentalCharge.Status
_Kind = RentalCharge.Kind
_Reason = RentalCharge.DisputeReason
_By = ConditionPhoto.TakenBy
_RETURN = ConditionRecord.Stage.RETURN

RETURN: Final = "RETURN"
INSPECTION: Final = "INSPECTION"
REPLY: Final = "REPLY"
REVIEW: Final = "REVIEW"
BALANCE: Final = "BALANCE"
SETTLED: Final = "SETTLED"
STEPS: Final = (RETURN, INSPECTION, REPLY, REVIEW, BALANCE, SETTLED)

REFUND_STATES: Final = ("NONE", "STARTED", "CREDITED", "FAILED")

#: What a partner may ask for. Extra distance is worked out, never typed.
CLAIM_KINDS: Final = (
    _Kind.FUEL.value,
    _Kind.DAMAGE.value,
    _Kind.CLEANING.value,
    _Kind.MISSING_ITEM.value,
)
CUSTOMER_REASONS: Final = (
    _Reason.ALREADY_PRESENT.value,
    _Reason.TOO_HIGH.value,
    _Reason.INCORRECT.value,
)
#: A sanity limit on one claim. Repairs dearer than this go to support and insurance.
MAX_CLAIM_PAISE: Final = 100_000_00
MAX_EVIDENCE_PHOTOS: Final = 4
PURPOSE: Final = "rental.booking.returned"
_REFUND_REASONS: Final = ("rental_deposit_released", "rental_deposit_dispute_residual")


# Where the return stands ----------------------------------------------------------------------


def step_of(booking: RentalBooking) -> str:
    rental = booking.vehicle_rental
    if booking.status == _Status.HANDOVER:
        return RETURN
    if rental.settled_at is not None:
        return BALANCE if rental.balance_paise and rental.balance_paid_at is None else SETTLED
    if booking.status == _Status.DISPUTED:
        return REVIEW
    return REPLY if rental.charges_sent_at is not None else INSPECTION


def require_open(booking: RentalBooking) -> None:
    """A return exists only once the customer has had the vehicle."""
    if booking.status not in (_Status.HANDOVER, _Status.RETURNED, _Status.DISPUTED):
        raise RentalStateError("This rental has not started.", code="return_not_open")


def inspect_by(rental: VehicleBooking) -> datetime | None:
    """The partner's time to ask for anything. It starts when the vehicle is first called back."""
    started = [at for at in (rental.return_reported_at, rental.returned_at) if at is not None]
    if not started:
        return None
    return min(started) + timedelta(hours=rental.rules.inspection_hours)


def _passed(moment: datetime | None) -> bool:
    return moment is not None and moment <= timezone.now()


def handover_record(booking: RentalBooking) -> ConditionRecord | None:
    return handover.latest_record(booking)


def return_record(booking: RentalBooking) -> ConditionRecord | None:
    return (
        ConditionRecord.objects.filter(rental_id=booking.pk, stage=_RETURN)
        .prefetch_related("photos")
        .order_by("-revision")
        .first()
    )


def distance_of(booking: RentalBooking, closing_km: int | None) -> dict[str, int | None]:
    """Driven, included and extra, from the two odometer readings."""
    rental = booking.vehicle_rental
    included = rental.km_limit_per_day * rental.days if rental.km_limit_per_day else None
    before = handover_record(booking)
    if closing_km is None or before is None:
        return {"driven_km": None, "km_included": included, "extra_km": 0, "extra_km_amount": 0}
    driven = max(0, closing_km - before.odometer_km)
    extra = max(0, driven - included) if included is not None else 0
    return {
        "driven_km": driven,
        "km_included": included,
        "extra_km": extra,
        "extra_km_amount": extra * rental.extra_km_paise,
    }


def refund_state(booking: RentalBooking) -> str:
    attempt_id = booking.deposit.payment_attempt_id
    if booking.vehicle_rental.settled_at is None or attempt_id is None:
        return "NONE"
    refund = (
        Refund.objects.filter(payment_attempt_id=attempt_id, reason_code__in=_REFUND_REASONS)
        .order_by("-created_at")
        .first()
    )
    if refund is None:
        return "NONE"
    if refund.status == Refund.Status.SUCCEEDED:
        return "CREDITED"
    return "FAILED" if refund.status == Refund.Status.FAILED else "STARTED"


def returned_time(rental: VehicleBooking) -> datetime | None:
    """When the vehicle was back: the customer's word, unless the partner said it was not."""
    known = [at for at in (rental.return_reported_at, rental.returned_at) if at is not None]
    return min(known) if known else None


def late_of(rental: VehicleBooking, at: datetime) -> dict[str, int]:
    """The late fee for coming back at `at`.

    The grace time is always free. Only the time after it is charged, each started hour in full.
    """
    minutes = max(0, int((at - rental.ends_at).total_seconds() // 60))
    charged = max(0, minutes - rental.rules.grace_minutes)
    hours = -(-charged // 60)
    return {
        "minutes": minutes,
        "grace_minutes": rental.rules.grace_minutes,
        "per_hour_paise": rental.late_fee_per_hour_paise,
        "hours": hours,
        "fee_paise": min(hours * rental.late_fee_per_hour_paise, MAX_CLAIM_PAISE),
    }


def release_extension_hold(booking: RentalBooking) -> None:
    """Give back the days held for an extension that will not be paid."""
    ends_at = booking.vehicle_rental.ends_at
    AssetReservation.objects.filter(pk=booking.reservation_id).update(
        ends_at=ends_at, end_date=timezone.localdate(ends_at), updated_at=timezone.now()
    )


def withdraw_extensions(booking: RentalBooking) -> None:
    """The vehicle is coming back, so nothing is left to extend."""
    lapsed = RentalExtension.objects.filter(
        rental_id=booking.pk, status__in=RentalExtension.OPEN
    ).update(status=RentalExtension.Status.EXPIRED)
    if lapsed:
        release_extension_hold(booking)


# Step 1: bringing it back ---------------------------------------------------------------------


def _locked(booking_id: UUID) -> RentalBooking:
    return vehicle_bookings().select_for_update(of=("self",)).get(pk=booking_id)


def _owned(booking: RentalBooking, partner: Any) -> None:
    _require_rental_capability(partner)
    if booking.asset.partner_id != partner.pk:
        raise PermissionError("Not your booking.")


def _update(booking: RentalBooking, **changes: Any) -> None:
    VehicleBooking.objects.filter(pk=booking.pk).update(**changes)


def _require_on_rent(booking: RentalBooking) -> None:
    if booking.status != _Status.HANDOVER:
        raise RentalStateError("This vehicle is not out on rent.", code="return_not_on_rent")


@transaction.atomic
def report_return(*, booking_id: UUID) -> None:
    """The customer says it is back. The partner's inspection time starts."""
    booking = _locked(booking_id)
    rental = booking.vehicle_rental
    if rental.return_reported_at is not None and booking.status != _Status.CANCELLED:
        return  # A double tap, or a retry.
    _require_on_rent(booking)
    now = timezone.now()
    withdraw_extensions(booking)
    _update(booking, return_reported_at=now)
    _notify_owner(
        booking,
        "rental_vehicle_return_reported",
        f"rental-return-reported:{booking.pk}:{now.timestamp()}",
        purpose=PURPOSE,
        customer_name=_customer_name(booking.customer),
    )


@transaction.atomic
def not_returned(*, booking: RentalBooking, partner: Any) -> None:
    """The partner has not got it. Nothing is refunded on the customer's word alone."""
    _owned(booking, partner)
    booking = _locked(booking.pk)
    _require_on_rent(booking)
    if booking.vehicle_rental.return_reported_at is None:
        return
    _update(booking, return_reported_at=None)
    now = timezone.now()
    key = f"rental-not-returned:{booking.pk}:{now.timestamp()}"
    _notify_customer(booking, "rental_vehicle_not_returned", f"{key}:customer", purpose=PURPOSE)
    _notify_operations(
        booking,
        "rental_vehicle_not_returned_ops",
        f"{key}:operations",
        purpose=PURPOSE,
        partner_name=booking.asset.partner.display_name,
    )


def require_can_inspect(*, booking: RentalBooking, partner: Any) -> None:
    _owned(booking, partner)
    _require_on_rent(booking)


def inspect(
    *,
    booking: RentalBooking,
    partner: Any,
    odometer_km: int,
    fuel_percent: int,
    photo_ids: Sequence[UUID],
) -> None:
    """The partner has it back and records how. The rental ends here; the deposit is still held."""
    require_can_inspect(booking=booking, partner=partner)
    photos = arrived_photos(
        rental=booking.vehicle_rental, taken_by=_By.PARTNER, photo_ids=photo_ids
    )
    if sorted(photo.angle for photo in photos) != sorted(
        handover.angles_for(booking.asset.vehicle)
    ):
        raise RentalStateError(
            "Take every photo once before you continue.", code="condition_photos_missing"
        )
    if any(photo.records.exclude(stage=_RETURN).exists() for photo in photos):
        raise RentalStateError(
            "Take new photos of the vehicle as it is now.", code="condition_photos_old"
        )
    with transaction.atomic():
        booking = _locked(booking.pk)
        if booking.status != _Status.HANDOVER:
            return  # Already recorded, by a second tap or a retry.
        before = handover_record(booking)
        if before is not None and odometer_km < before.odometer_km:
            raise RentalStateError(
                "The reading is lower than at handover. Check it.", code="return_odometer_low"
            )
        now = timezone.now()
        record = ConditionRecord.objects.create(
            rental=booking.vehicle_rental,
            stage=_RETURN,
            revision=1,
            odometer_km=odometer_km,
            fuel_percent=fuel_percent,
        )
        record.photos.set(photos)
        withdraw_extensions(booking)
        _update(booking, returned_at=now)
        finish_return(booking)


# Step 2: the charges --------------------------------------------------------------------------


def require_can_add_evidence(*, booking: RentalBooking, partner: Any) -> None:
    _owned(booking, partner)
    if step_of(booking) != INSPECTION:
        raise RentalStateError("Charges can't be added now.", code="return_charges_closed")


def _evidence(booking: RentalBooking, side: str, photo_ids: Sequence[UUID]) -> list[ConditionPhoto]:
    if len(set(photo_ids)) > MAX_EVIDENCE_PHOTOS:
        raise RentalStateError(
            f"Add up to {MAX_EVIDENCE_PHOTOS} photos.", code="condition_too_many_photos"
        )
    return arrived_photos(rental=booking.vehicle_rental, taken_by=side, photo_ids=photo_ids)


def _check_claims(booking: RentalBooking, claims: Sequence[dict[str, Any]]) -> None:
    kinds = [claim["kind"] for claim in claims]
    if len(set(kinds)) != len(kinds) or not set(kinds) <= set(CLAIM_KINDS):
        raise RentalStateError("Check the charges.", code="return_claims_invalid")
    for claim in claims:
        if not 0 < claim["amount_paise"] <= MAX_CLAIM_PAISE:
            raise RentalStateError("Check the amounts.", code="return_amount_invalid")
        if claim["kind"] == _Kind.DAMAGE and not claim.get("photo_ids"):
            raise RentalStateError("Add a photo of the damage.", code="return_evidence_required")
    before, after = handover_record(booking), return_record(booking)
    if _Kind.FUEL in kinds and not (
        before is not None and after is not None and after.fuel_percent < before.fuel_percent
    ):
        raise RentalStateError(
            "The fuel level is the same as at handover.", code="return_fuel_not_short"
        )


def send_charges(*, booking: RentalBooking, partner: Any, claims: Sequence[dict[str, Any]]) -> None:
    """The partner's claims, with the extra distance the readings work out to.

    With nothing to ask for, the deposit goes back at once. After the inspection time it goes back
    whatever is sent.
    """
    _owned(booking, partner)
    if step_of(booking) != INSPECTION:
        if booking.status in (_Status.RETURNED, _Status.DISPUTED):
            return  # Already sent or settled: a second tap, or a retry.
        raise RentalStateError("Record the return first.", code="return_inspect_first")
    late = _passed(inspect_by(booking.vehicle_rental))
    photos: dict[str, list[ConditionPhoto]] = {}
    if not late:
        _check_claims(booking, claims)
        photos = {
            claim["kind"]: _evidence(booking, _By.PARTNER, claim.get("photo_ids") or [])
            for claim in claims
        }
    with transaction.atomic():
        booking = _locked(booking.pk)
        if step_of(booking) != INSPECTION:
            return
        rental = booking.vehicle_rental
        after = return_record(booking)
        extra = distance_of(booking, after.odometer_km if after else None)
        rows: list[dict[str, Any]] = [] if late else list(claims)
        if not late and extra["extra_km_amount"]:
            rows.append(
                {
                    "kind": _Kind.EXTRA_KM.value,
                    "amount_paise": extra["extra_km_amount"],
                    "note": f"{extra['extra_km']} km above the included distance",
                }
            )
        back_at = returned_time(rental)
        late_fee = late_of(rental, back_at) if back_at is not None and not late else None
        if late_fee is not None and late_fee["fee_paise"]:
            rows.append(
                {
                    "kind": _Kind.LATE_FEE.value,
                    "amount_paise": late_fee["fee_paise"],
                    "note": f"{late_fee['hours']} hours after the free time",
                }
            )
        if not rows:
            _settle(booking, actor=booking.customer)
            return
        for row in rows:
            charge = RentalCharge.objects.create(
                rental=rental,
                kind=row["kind"],
                amount_paise=row["amount_paise"],
                note=(row.get("note") or "").strip(),
            )
            charge.evidence.set(photos.get(row["kind"], []))
        now = timezone.now()
        _update(
            booking,
            charges_sent_at=now,
            reply_due_at=now + timedelta(hours=rental.rules.charge_reply_hours),
        )
        _notify_customer(
            booking,
            "rental_vehicle_charges_sent",
            f"rental-charges-sent:{booking.pk}",
            purpose=PURPOSE,
            partner_name=booking.asset.partner.display_name,
            amount_asked=_rupees(sum(row["amount_paise"] for row in rows)),
        )


# Step 3: the customer's answer ----------------------------------------------------------------


def require_can_dispute(booking: RentalBooking) -> None:
    if step_of(booking) != REPLY or _passed(booking.vehicle_rental.reply_due_at):
        raise RentalStateError("The time to reply has passed.", code="return_reply_closed")


def answer_charge(
    *,
    booking: RentalBooking,
    charge_id: UUID,
    accept: bool,
    reason: str = "",
    note: str = "",
    photo_ids: Sequence[UUID] = (),
) -> None:
    note = note.strip()
    if not accept and (reason not in CUSTOMER_REASONS or not note):
        raise RentalStateError("Say what is wrong with the charge.", code="return_reason_required")
    photos = [] if accept else _evidence(booking, _By.CUSTOMER, photo_ids)
    with transaction.atomic():
        booking = _locked(booking.pk)
        charge = RentalCharge.objects.filter(pk=charge_id, rental_id=booking.pk).first()
        if charge is None:
            raise RentalStateError("That charge is not on this rental.", code="return_no_charge")
        wanted = _Charge.ACCEPTED if accept else _Charge.DISPUTED
        if charge.status == wanted:
            return  # A double tap, or a retry after the reply was lost.
        require_can_dispute(booking)
        if charge.status != _Charge.WAITING:
            raise RentalStateError("You have already answered.", code="return_answered")
        charge.status = wanted
        charge.answered_at = timezone.now()
        if accept:
            charge.approved_paise = charge.amount_paise
        else:
            charge.dispute_reason = reason
            charge.dispute_note = note
        charge.save(
            update_fields=(
                "status",
                "answered_at",
                "approved_paise",
                "dispute_reason",
                "dispute_note",
            )
        )
        charge.evidence.add(*photos)
        _after_replies(booking)


def _after_replies(booking: RentalBooking) -> None:
    """Once every charge is answered: to Operations if any is disputed, else settled."""
    statuses = set(
        RentalCharge.objects.filter(rental_id=booking.pk).values_list("status", flat=True)
    )
    if _Charge.WAITING in statuses:
        return
    if _Charge.DISPUTED not in statuses:
        _settle(booking, actor=booking.customer)
        return
    _to_review(booking)


def _to_review(booking: RentalBooking) -> None:
    booking.status = _Status.DISPUTED
    booking.save(update_fields=("status", "updated_at"))
    # The rent is held back from payout while the charge is open, as for any rental dispute.
    place_earning_hold(
        reason=PartnerEarningHold.Reason.RENTAL_DEPOSIT_DISPUTE,
        source_id=str(booking.pk),
        rental_booking_id=booking.pk,
    )
    disputed = RentalCharge.objects.filter(rental_id=booking.pk, status=_Charge.DISPUTED)
    _notify_operations(
        booking,
        "rental_vehicle_charges_disputed",
        f"rental-charges-disputed:{booking.pk}",
        purpose=PURPOSE,
        amount_asked=_rupees(sum(charge.amount_paise for charge in disputed)),
    )


@transaction.atomic
def decide_charge(*, charge_id: UUID, approved_paise: int, note: str, actor: Any) -> None:
    """Operations settles a disputed charge: anything from nothing up to what was asked."""
    found = RentalCharge.objects.get(pk=charge_id)
    booking = _locked(found.rental_id)
    charge = RentalCharge.objects.get(pk=charge_id)
    if charge.status == _Charge.DECIDED and charge.approved_paise == approved_paise:
        return
    if booking.status != _Status.DISPUTED or charge.status != _Charge.DISPUTED:
        raise RentalStateError(
            "This charge is not waiting for a decision.", code="return_no_charge"
        )
    if not 0 <= approved_paise <= charge.amount_paise:
        raise RentalStateError(
            "Approve no more than was asked.", code="return_approved_above_claim"
        )
    charge.status = _Charge.DECIDED
    charge.approved_paise = approved_paise
    charge.decision_note = note.strip()
    charge.decided_by = actor
    charge.decided_at = timezone.now()
    charge.save(
        update_fields=("status", "approved_paise", "decision_note", "decided_by", "decided_at")
    )
    if not RentalCharge.objects.filter(rental_id=booking.pk, status=_Charge.DISPUTED).exists():
        _settle(booking, actor=actor)


# The deposit ----------------------------------------------------------------------------------


def _settle(booking: RentalBooking, *, actor: Any) -> None:
    """Move the deposit, once. The caller holds the lock on the booking."""
    if booking.vehicle_rental.settled_at is not None:
        return
    total = sum(
        charge.approved_paise or 0 for charge in RentalCharge.objects.filter(rental_id=booking.pk)
    )
    deposit = RentalDeposit.objects.select_for_update(of=("self",)).get(pk=booking.deposit_id)
    if deposit.status not in (RentalDeposit.Status.HELD, RentalDeposit.Status.AUTHORIZED):
        raise RentalStateError("Deposit is not held.")
    consumed = min(total, deposit.amount_paise)
    _apply_deposit_decision(
        booking=booking,
        deposit=deposit,
        consume_paise=consumed,
        reason="Self-drive charges",
        actor=actor,
        reason_code=_REFUND_REASONS[1] if consumed else _REFUND_REASONS[0],
    )
    now = timezone.now()
    balance = total - consumed
    _update(booking, settled_at=now, balance_paise=balance)
    booking.status = _Status.RETURNED
    booking.save(update_fields=("status", "updated_at"))
    release_payout_hold(rental_booking_id=booking.pk)

    key = f"rental-settled:{booking.pk}"
    _notify_customer(
        booking,
        "rental_vehicle_refund",
        f"{key}:customer",
        purpose=PURPOSE,
        refund_amount=_rupees(deposit.amount_paise - consumed),
        deducted_amount=_rupees(consumed),
    )
    if total:
        _notify_owner(
            booking,
            "rental_vehicle_settled_owner",
            f"{key}:owner",
            purpose=PURPOSE,
            approved_amount=_rupees(total),
        )
    if balance:
        _notify_customer(
            booking,
            "rental_vehicle_balance_due",
            f"{key}:balance",
            purpose=PURPOSE,
            amount_asked=_rupees(balance),
        )


# The balance above the deposit ----------------------------------------------------------------

_OPEN_ATTEMPTS = (
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.AUTHORIZED,
)


@transaction.atomic
def pay_balance(*, booking_id: UUID) -> PaymentAttempt:
    """The payment for what is owed: the one already open, or a new one."""
    booking = _locked(booking_id)
    rental = booking.vehicle_rental
    if step_of(booking) != BALANCE:
        raise RentalStateError("There is nothing to pay.", code="return_no_balance")
    if rental.balance_attempt_id is not None:
        current = PaymentAttempt.objects.get(pk=rental.balance_attempt_id)
        if current.status in _OPEN_ATTEMPTS:
            return current
    tries = rental.balance_tries + 1
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.A7_RENTAL_CHARGE,
        amount_paise=rental.balance_paise,
        idempotency_key=f"a7-charge:{booking.pk}:{tries}",
        expires_at=timezone.now() + timedelta(seconds=settings.M1_PAYMENT_WINDOW_SECONDS),
        customer=booking.customer,
    )
    _update(booking, balance_tries=tries, balance_attempt=attempt)
    return attempt


@transaction.atomic
def complete_charge_payment(*, payment_attempt_id: UUID) -> bool:
    """Money for a balance arrived. The partner is credited now, and not before.

    Always True: money it cannot use is sent back here, with its own reason.
    """
    attempt = PaymentAttempt.objects.get(pk=payment_attempt_id)
    # The booking is named in the key, so a payment that lands after a newer one was started is
    # still matched to its rental.
    booking = _locked(UUID(attempt.idempotency_key.split(":")[1]))
    rental = booking.vehicle_rental
    if rental.balance_paid_at is not None:
        if rental.balance_attempt_id != attempt.pk:
            # Paid twice: the second payment goes straight back.
            _request_automatic_refund(attempt=attempt, reason_code="rental_charge_paid_twice")
        return True
    _update(booking, balance_paid_at=timezone.now(), balance_attempt=attempt)
    record_adjustment(
        partner_id=booking.asset.partner_id,
        corrects_id=None,
        net_paise=rental.balance_paise,
        reason=f"Rental charges above the deposit ({booking.pk})",
        actor=booking.customer,
        idempotency_key=f"rental-balance:{booking.pk}",
    )
    _notify_owner(
        booking,
        "rental_vehicle_balance_paid",
        f"rental-balance-paid:{booking.pk}",
        purpose=PURPOSE,
        amount_asked=_rupees(rental.balance_paise),
    )
    return True


# Deadlines ------------------------------------------------------------------------------------


def pass_return_deadlines() -> int:
    """Refund where the partner's time passed; send unanswered charges to Operations.

    Vehicles only: a tool has no `VehicleBooking`, so it is never touched.
    """
    now = timezone.now()
    open_returns = VehicleBooking.objects.filter(settled_at__isnull=True).filter(
        # Out on rent but called back, or back and not yet asked for anything.
        Q(booking__status=_Status.HANDOVER, return_reported_at__isnull=False)
        | Q(
            booking__status=_Status.RETURNED,
            charges_sent_at__isnull=True,
            returned_at__isnull=False,
        )
        # Charges nobody answered.
        | Q(booking__status=_Status.RETURNED, reply_due_at__lte=now)
    )
    done = 0
    for booking_id in open_returns.values_list("pk", flat=True):
        try:
            done += _pass_deadline(booking_id)
        except Exception:
            # One rental that can't be settled yet must not hold up the rest.
            logger.exception(
                "Could not pass a vehicle return deadline", extra={"booking_id": str(booking_id)}
            )
    return done


@transaction.atomic
def _pass_deadline(booking_id: UUID) -> int:
    booking = _locked(booking_id)
    rental = booking.vehicle_rental
    step = step_of(booking)
    if step == REPLY and _passed(rental.reply_due_at):
        RentalCharge.objects.filter(rental_id=booking.pk, status=_Charge.WAITING).update(
            status=_Charge.DISPUTED, dispute_reason=_Reason.NO_REPLY
        )
        _to_review(booking)
        return 1
    if step not in (RETURN, INSPECTION) or not _passed(inspect_by(rental)):
        return 0
    if step == RETURN:
        finish_return(booking)
    _settle(booking, actor=booking.customer)
    return 1

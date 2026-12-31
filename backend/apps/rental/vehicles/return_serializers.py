"""A return as the partner, the customer and Operations see it."""

from typing import Any

from rest_framework import serializers

from apps.rental.models import RentalBooking
from apps.rental.services import _customer_name
from apps.rental.vehicles import handover, returns
from apps.rental.vehicles.conditions import links_for
from apps.rental.vehicles.handover_serializers import (
    MAX_ODOMETER_KM,
    ConditionPhotoSerializer,
    ConditionRecordSerializer,
)
from apps.rental.vehicles.listings import display_number
from apps.rental.vehicles.models import RentalCharge

# Requests -------------------------------------------------------------------------------------


class ReturnInspectionRequestSerializer(serializers.Serializer[Any]):
    odometer_km = serializers.IntegerField(min_value=0, max_value=MAX_ODOMETER_KM)
    fuel_percent = serializers.IntegerField(min_value=0, max_value=100)
    photo_ids = serializers.ListField(child=serializers.UUIDField(), max_length=12)


class ChargeClaimSerializer(serializers.Serializer[Any]):
    kind = serializers.ChoiceField(choices=returns.CLAIM_KINDS)
    amount_paise = serializers.IntegerField(min_value=1, max_value=returns.MAX_CLAIM_PAISE)
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(),
        max_length=returns.MAX_EVIDENCE_PHOTOS,
        required=False,
        default=list,
    )


class ReturnChargesRequestSerializer(serializers.Serializer[Any]):
    claims = serializers.ListField(
        child=ChargeClaimSerializer(),
        max_length=len(returns.CLAIM_KINDS),
        help_text="Empty: nothing to ask for. The extra distance is added by the server.",
    )


class ChargeReplySerializer(serializers.Serializer[Any]):
    accept = serializers.BooleanField()
    reason = serializers.ChoiceField(
        choices=returns.CUSTOMER_REASONS, required=False, allow_blank=True, default=""
    )
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(),
        max_length=returns.MAX_EVIDENCE_PHOTOS,
        required=False,
        default=list,
    )


class ChargeDecisionSerializer(serializers.Serializer[Any]):
    approved_paise = serializers.IntegerField(min_value=0)
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")


# Responses ------------------------------------------------------------------------------------


class RentalChargeSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=RentalCharge.Kind.choices)
    amount_paise = serializers.IntegerField()
    note = serializers.CharField()
    status = serializers.ChoiceField(choices=RentalCharge.Status.choices)
    approved_paise = serializers.IntegerField(allow_null=True)
    dispute_reason = serializers.CharField(help_text="Empty unless disputed.")
    dispute_note = serializers.CharField()
    decision_note = serializers.CharField()
    evidence = ConditionPhotoSerializer(many=True)


class VehicleReturnSerializer(serializers.Serializer[Any]):
    step = serializers.ChoiceField(choices=returns.STEPS)
    return_reported_at = serializers.DateTimeField(allow_null=True)
    returned_at = serializers.DateTimeField(allow_null=True)
    inspect_by = serializers.DateTimeField(allow_null=True)
    reply_by = serializers.DateTimeField(allow_null=True)
    deposit_paise = serializers.IntegerField()
    charges = RentalChargeSerializer(many=True)
    claimed_paise = serializers.IntegerField(help_text="What was asked, in all.")
    deposit_used_paise = serializers.IntegerField(help_text="Zero until settled.")
    refund_paise = serializers.IntegerField(help_text="Zero until settled.")
    balance_paise = serializers.IntegerField(help_text="Above the deposit, still to pay.")
    balance_paid_at = serializers.DateTimeField(allow_null=True)
    refund_state = serializers.ChoiceField(choices=returns.REFUND_STATES)
    driven_km = serializers.IntegerField(allow_null=True)
    km_included = serializers.IntegerField(allow_null=True, help_text="Null: unlimited.")
    extra_km = serializers.IntegerField()
    extra_km_paise = serializers.IntegerField(help_text="Per kilometre.")
    late_fee_paise = serializers.IntegerField(
        help_text="Worked out from the return time. Added to the charges when they are sent."
    )
    angles = serializers.ListField(child=serializers.CharField())
    items = serializers.ListField(child=serializers.CharField(), help_text="What was handed over.")
    before = ConditionRecordSerializer(allow_null=True, help_text="The handover record.")
    after = ConditionRecordSerializer(allow_null=True, help_text="The return record.")


def _charges(booking: RentalBooking) -> list[dict[str, Any]]:
    rows = RentalCharge.objects.filter(rental_id=booking.pk).prefetch_related("evidence")
    return [
        {
            "id": charge.pk,
            "kind": charge.kind,
            "amount_paise": charge.amount_paise,
            "note": charge.note,
            "status": charge.status,
            "approved_paise": charge.approved_paise,
            "dispute_reason": charge.dispute_reason,
            "dispute_note": charge.dispute_note,
            "decision_note": charge.decision_note,
            "evidence": links_for(charge.evidence.all()),
        }
        for charge in rows
    ]


def return_data(booking: RentalBooking) -> dict[str, Any]:
    rental = booking.vehicle_rental
    charges = _charges(booking)
    before = returns.handover_record(booking)
    after = returns.return_record(booking)
    distance = returns.distance_of(booking, after.odometer_km if after else None)
    deposit = booking.deposit
    settled = rental.settled_at is not None
    used = deposit.consumed_paise or 0 if settled else 0
    back_at = returns.returned_time(rental)
    return dict(
        VehicleReturnSerializer(
            {
                "step": returns.step_of(booking),
                "return_reported_at": rental.return_reported_at,
                "returned_at": rental.returned_at,
                "inspect_by": returns.inspect_by(rental),
                "reply_by": rental.reply_due_at,
                "deposit_paise": deposit.amount_paise,
                "charges": charges,
                "claimed_paise": sum(charge["amount_paise"] for charge in charges),
                "deposit_used_paise": used,
                "refund_paise": deposit.amount_paise - used if settled else 0,
                "balance_paise": rental.balance_paise,
                "balance_paid_at": rental.balance_paid_at,
                "refund_state": returns.refund_state(booking),
                "driven_km": distance["driven_km"],
                "km_included": distance["km_included"],
                "extra_km": distance["extra_km"],
                "extra_km_paise": rental.extra_km_paise,
                "late_fee_paise": returns.late_of(rental, back_at)["fee_paise"] if back_at else 0,
                "angles": list(handover.angles_for(booking.asset.vehicle)),
                "items": before.items if before else [],
                "before": before,
                "after": after,
            }
        ).data
    )


class OpsVehicleChargeSerializer(serializers.Serializer[Any]):
    """One disputed charge with what each side saw."""

    booking_id = serializers.UUIDField()
    reference = serializers.CharField()
    vehicle_title = serializers.CharField()
    registration_number = serializers.CharField()
    customer_name = serializers.CharField()
    partner_name = serializers.CharField()
    deposit_paise = serializers.IntegerField()
    charge = RentalChargeSerializer()
    before = ConditionRecordSerializer(allow_null=True)
    after = ConditionRecordSerializer(allow_null=True)


def ops_charge_row(booking: RentalBooking, charge_id: Any, reference: str) -> dict[str, Any]:
    charge = next(row for row in _charges(booking) if row["id"] == charge_id)
    return dict(
        OpsVehicleChargeSerializer(
            {
                "booking_id": booking.pk,
                "reference": reference,
                "vehicle_title": booking.asset.title,
                "registration_number": display_number(booking.asset.vehicle.registration_number),
                "customer_name": _customer_name(booking.customer),
                "partner_name": booking.asset.partner.display_name,
                "deposit_paise": booking.deposit.amount_paise,
                "charge": charge,
                "before": returns.handover_record(booking),
                "after": returns.return_record(booking),
            }
        ).data
    )

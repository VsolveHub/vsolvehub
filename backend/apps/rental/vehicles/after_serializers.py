"""Fines, ratings, receipts and the dashboard as the three sides see them."""

from typing import Any

from django.db.models import Q, Sum
from rest_framework import serializers

from apps.payouts.models import PartnerLedgerEntry
from apps.rental.models import RentalBooking
from apps.rental.services import _customer_name
from apps.rental.vehicles import after, returns
from apps.rental.vehicles.bookings import reference_of
from apps.rental.vehicles.conditions import links_for
from apps.rental.vehicles.handover_serializers import ConditionPhotoSerializer
from apps.rental.vehicles.listings import LIVE, display_number, listing_state
from apps.rental.vehicles.models import RentalFine, RentalReview

# Requests -------------------------------------------------------------------------------------


class FineRequestSerializer(serializers.Serializer[Any]):
    kind = serializers.ChoiceField(choices=RentalFine.Kind.choices)
    occurred_at = serializers.DateTimeField()
    place = serializers.CharField(max_length=160)
    amount_paise = serializers.IntegerField(min_value=1, max_value=after.MAX_FINE_PAISE)
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(), max_length=returns.MAX_EVIDENCE_PHOTOS
    )


class FineDisputeSerializer(serializers.Serializer[Any]):
    reason = serializers.ChoiceField(choices=after.FINE_REASONS)
    note = serializers.CharField(max_length=480)
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(),
        max_length=returns.MAX_EVIDENCE_PHOTOS,
        required=False,
        default=list,
    )


class RentalReviewRequestSerializer(serializers.Serializer[Any]):
    vehicle_score = serializers.IntegerField(min_value=1, max_value=5)
    partner_score = serializers.IntegerField(min_value=1, max_value=5)
    tags = serializers.ListField(
        child=serializers.ChoiceField(choices=after.REVIEW_TAGS), required=False, default=list
    )
    comment = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")


class CustomerRatingRequestSerializer(serializers.Serializer[Any]):
    score = serializers.IntegerField(min_value=1, max_value=5)


class ReviewReplySerializer(serializers.Serializer[Any]):
    reply = serializers.CharField(max_length=480)


class ReviewVisibilitySerializer(serializers.Serializer[Any]):
    hidden = serializers.BooleanField()
    reason = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")


# Responses ------------------------------------------------------------------------------------


class RentalFineSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=RentalFine.Kind.choices)
    occurred_at = serializers.DateTimeField()
    place = serializers.CharField()
    amount_paise = serializers.IntegerField()
    status = serializers.ChoiceField(choices=RentalFine.Status.choices)
    due_paise = serializers.IntegerField(help_text="What the customer can pay now.")
    approved_paise = serializers.IntegerField(allow_null=True)
    dispute_note = serializers.CharField()
    decision_note = serializers.CharField()
    photos = ConditionPhotoSerializer(many=True)


def fine_row(fine: RentalFine) -> dict[str, Any]:
    return {
        "id": fine.pk,
        "kind": fine.kind,
        "occurred_at": fine.occurred_at,
        "place": fine.place,
        "amount_paise": fine.amount_paise,
        "status": fine.status,
        "due_paise": after.fine_due_paise(fine),
        "approved_paise": fine.approved_paise,
        "dispute_note": fine.dispute_note,
        "decision_note": fine.decision_note,
        "photos": links_for(fine.photos.all()),
    }


def _fines(booking: RentalBooking) -> list[dict[str, Any]]:
    rows = RentalFine.objects.filter(rental_id=booking.pk).prefetch_related("photos")
    return [fine_row(fine) for fine in rows]


class MyRentalReviewSerializer(serializers.Serializer[Any]):
    vehicle_score = serializers.IntegerField()
    partner_score = serializers.IntegerField()
    comment = serializers.CharField()


class MyAfterSerializer(serializers.Serializer[Any]):
    completed = serializers.BooleanField(help_text="The receipt is ready.")
    can_review = serializers.BooleanField()
    review = MyRentalReviewSerializer(allow_null=True)
    fines = RentalFineSerializer(many=True)


def my_after_data(booking: RentalBooking) -> dict[str, Any]:
    review = after.review_of(booking.pk, RentalReview.Side.CUSTOMER)
    return dict(
        MyAfterSerializer(
            {
                "completed": after.completed(booking),
                "can_review": after.can_review(booking, RentalReview.Side.CUSTOMER),
                "review": review,
                "fines": _fines(booking),
            }
        ).data
    )


class PartnerAfterSerializer(serializers.Serializer[Any]):
    completed = serializers.BooleanField()
    earned_paise = serializers.IntegerField(help_text="Rent, charges and fines received so far.")
    payable_at = serializers.DateTimeField(allow_null=True, help_text="When the rent clears.")
    deposit_returned_paise = serializers.IntegerField()
    listing_live = serializers.BooleanField()
    customer_name = serializers.CharField()
    can_rate_customer = serializers.BooleanField()
    customer_score = serializers.IntegerField(allow_null=True)
    can_add_fine = serializers.BooleanField()
    fine_until = serializers.DateTimeField(allow_null=True)
    handed_over_at = serializers.DateTimeField(allow_null=True)
    returned_at = serializers.DateTimeField(allow_null=True)
    fines = RentalFineSerializer(many=True)


def partner_after_data(booking: RentalBooking) -> dict[str, Any]:
    rental = booking.vehicle_rental
    fine_keys = [
        f"rental-fine:{pk}"
        for pk in RentalFine.objects.filter(rental_id=booking.pk).values_list("pk", flat=True)
    ]
    ledger = PartnerLedgerEntry.objects.filter(
        Q(rental_booking_id=booking.pk)
        | Q(idempotency_key__in=[f"rental-balance:{booking.pk}", *fine_keys]),
        partner_id=booking.asset.partner_id,
    )
    earning = ledger.filter(kind=PartnerLedgerEntry.Kind.EARNING).first()
    mine = after.review_of(booking.pk, RentalReview.Side.PARTNER)
    deposit = booking.deposit
    settled = rental.settled_at is not None
    return dict(
        PartnerAfterSerializer(
            {
                "completed": after.completed(booking),
                "earned_paise": ledger.aggregate(total=Sum("net_paise"))["total"] or 0,
                "payable_at": earning.clears_at if earning else None,
                "deposit_returned_paise": (
                    deposit.amount_paise - (deposit.consumed_paise or 0) if settled else 0
                ),
                "listing_live": listing_state(booking.asset.vehicle, _today()) == LIVE,
                "customer_name": _customer_name(booking.customer),
                "can_rate_customer": after.can_review(booking, RentalReview.Side.PARTNER),
                "customer_score": mine.customer_score if mine else None,
                "can_add_fine": after.can_add_fine(booking),
                "fine_until": after.fine_until(rental),
                "handed_over_at": rental.handed_over_at,
                "returned_at": returns.returned_time(rental),
                "fines": _fines(booking),
            }
        ).data
    )


def _today() -> Any:
    from django.utils import timezone  # noqa: PLC0415

    return timezone.localdate()


class OpsVehicleFineSerializer(serializers.Serializer[Any]):
    booking_id = serializers.UUIDField()
    reference = serializers.CharField()
    vehicle_title = serializers.CharField()
    registration_number = serializers.CharField()
    customer_name = serializers.CharField()
    partner_name = serializers.CharField()
    handed_over_at = serializers.DateTimeField(allow_null=True)
    returned_at = serializers.DateTimeField(allow_null=True)
    fine = RentalFineSerializer()


def ops_fine_row(booking: RentalBooking, fine: RentalFine) -> dict[str, Any]:
    return dict(
        OpsVehicleFineSerializer(
            {
                "booking_id": booking.pk,
                "reference": reference_of(booking.pk),
                "vehicle_title": booking.asset.title,
                "registration_number": display_number(booking.asset.vehicle.registration_number),
                "customer_name": _customer_name(booking.customer),
                "partner_name": booking.asset.partner.display_name,
                "handed_over_at": booking.vehicle_rental.handed_over_at,
                "returned_at": returns.returned_time(booking.vehicle_rental),
                "fine": fine_row(fine),
            }
        ).data
    )


class ScoreSerializer(serializers.Serializer[Any]):
    average = serializers.FloatField(allow_null=True)
    count = serializers.IntegerField()
    stars = serializers.ListField(child=serializers.IntegerField(), help_text="Five stars first.")


class PublicReviewSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField()
    name = serializers.SerializerMethodField()
    score = serializers.IntegerField(source="vehicle_score")
    comment = serializers.CharField()
    reply = serializers.CharField()
    created_at = serializers.DateTimeField()

    def get_name(self, review: RentalReview) -> str:
        return after.reviewer_name(review.rental.booking.customer)


class PartnerReviewsSerializer(serializers.Serializer[Any]):
    vehicle = ScoreSerializer(help_text="For the vehicle chosen, or all of them.")
    partner = ScoreSerializer()
    reviews = PublicReviewSerializer(many=True)


class OpsReviewSerializer(PublicReviewSerializer):
    vehicle_title = serializers.CharField(source="vehicle.asset.title")
    partner_name = serializers.CharField(source="vehicle.asset.partner.display_name")
    hidden = serializers.SerializerMethodField()
    hidden_reason = serializers.CharField()

    def get_hidden(self, review: RentalReview) -> bool:
        return review.hidden_at is not None


class VehicleDashboardItemSerializer(serializers.Serializer[Any]):
    kind = serializers.ChoiceField(
        choices=("LATE", "INSPECT", "EXTENSION", "DELIVERY", "PAPERS", "COLLECTION", "RETURN")
    )
    booking_id = serializers.UUIDField(allow_null=True)
    vehicle_id = serializers.UUIDField()
    vehicle_title = serializers.CharField()
    at = serializers.DateTimeField(allow_null=True)
    days_left = serializers.IntegerField(allow_null=True)


class VehicleDashboardDaySerializer(serializers.Serializer[Any]):
    day = serializers.DateField()
    count = serializers.IntegerField(help_text="Collections and returns.")


class VehicleDashboardSerializer(serializers.Serializer[Any]):
    vehicles = serializers.IntegerField()
    available = serializers.IntegerField()
    reserved = serializers.IntegerField()
    on_rent = serializers.IntegerField()
    attention = VehicleDashboardItemSerializer(many=True)
    today = VehicleDashboardItemSerializer(many=True)
    week = VehicleDashboardDaySerializer(many=True)
    earned_paise = serializers.IntegerField(help_text="This month.")

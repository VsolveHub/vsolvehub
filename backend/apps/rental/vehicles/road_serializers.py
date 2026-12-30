"""A rental on the road, as the customer, the partner and Operations see it."""

from typing import Any

from django.utils import timezone
from rest_framework import serializers

from apps.rental.models import RentalBooking
from apps.rental.services import _customer_name
from apps.rental.vehicles import returns, road
from apps.rental.vehicles.conditions import links_for
from apps.rental.vehicles.handover_serializers import ConditionPhotoSerializer
from apps.rental.vehicles.listings import display_number
from apps.rental.vehicles.models import RentalExtension, RentalIncident

# Requests -------------------------------------------------------------------------------------


class ExtensionRequestSerializer(serializers.Serializer[Any]):
    days = serializers.IntegerField(min_value=1, max_value=30)


class ExtensionAnswerSerializer(serializers.Serializer[Any]):
    approve = serializers.BooleanField()


class IncidentReportSerializer(serializers.Serializer[Any]):
    kind = serializers.ChoiceField(choices=road.CUSTOMER_KINDS)
    description = serializers.CharField(max_length=960)
    report_number = serializers.CharField(
        max_length=60, required=False, allow_blank=True, default=""
    )
    place = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")
    latitude = serializers.DecimalField(
        max_digits=9,
        decimal_places=6,
        min_value=-90,
        max_value=90,
        required=False,
        allow_null=True,
        default=None,
    )
    longitude = serializers.DecimalField(
        max_digits=9,
        decimal_places=6,
        min_value=-180,
        max_value=180,
        required=False,
        allow_null=True,
        default=None,
    )
    photo_ids = serializers.ListField(
        child=serializers.UUIDField(),
        max_length=road.MAX_REPORT_PHOTOS,
        required=False,
        default=list,
    )


class CaseNoteSerializer(serializers.Serializer[Any]):
    text = serializers.CharField(max_length=480)


class CaseResolveSerializer(serializers.Serializer[Any]):
    resolution = serializers.ChoiceField(choices=RentalIncident.Resolution.choices)
    note = serializers.CharField(max_length=480, required=False, allow_blank=True, default="")


# Responses ------------------------------------------------------------------------------------


class ExtensionQuoteSerializer(serializers.Serializer[Any]):
    days = serializers.IntegerField()
    ends_at = serializers.DateTimeField()
    rent_paise = serializers.IntegerField()
    fee_paise = serializers.IntegerField()
    total_paise = serializers.IntegerField()


class RentalExtensionSerializer(ExtensionQuoteSerializer):
    id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=RentalExtension.Status.choices)
    expires_at = serializers.DateTimeField()


class RoadLateSerializer(serializers.Serializer[Any]):
    minutes = serializers.IntegerField(help_text="Past the return time. 0 while on time.")
    grace_minutes = serializers.IntegerField()
    per_hour_paise = serializers.IntegerField()
    hours = serializers.IntegerField(help_text="Hours charged for, after the free time.")
    fee_paise = serializers.IntegerField()


class RoadCaseSerializer(serializers.Serializer[Any]):
    id = serializers.UUIDField()
    number = serializers.CharField()
    kind = serializers.ChoiceField(choices=RentalIncident.Kind.choices)
    status = serializers.ChoiceField(choices=RentalIncident.Status.choices)
    description = serializers.CharField()
    report_number = serializers.CharField()
    place = serializers.CharField()
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, allow_null=True)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, allow_null=True)
    partner_helping_at = serializers.DateTimeField(allow_null=True)
    created_at = serializers.DateTimeField()
    photos = ConditionPhotoSerializer(many=True)


class VehicleRoadSerializer(serializers.Serializer[Any]):
    ends_at = serializers.DateTimeField()
    late = RoadLateSerializer()
    next_booking_at = serializers.DateTimeField(
        allow_null=True, help_text="When the next customer's time starts. Says nothing about who."
    )
    next_customer_waiting = serializers.BooleanField()
    can_extend = serializers.BooleanField()
    extension = RentalExtensionSerializer(allow_null=True, help_text="The latest one.")
    cases = RoadCaseSerializer(many=True)


class CaseEntrySerializer(serializers.Serializer[Any]):
    text = serializers.CharField()
    created_at = serializers.DateTimeField()


class OpsRoadCaseSerializer(RoadCaseSerializer):
    booking_id = serializers.UUIDField()
    reference = serializers.CharField()
    vehicle_title = serializers.CharField()
    registration_number = serializers.CharField()
    customer_name = serializers.CharField()
    customer_phone = serializers.CharField()
    partner_name = serializers.CharField()
    partner_phone = serializers.CharField()
    owner_id = serializers.UUIDField(allow_null=True)
    owner_name = serializers.CharField()
    resolution = serializers.ChoiceField(
        choices=RentalIncident.Resolution.choices, allow_blank=True
    )
    closing_note = serializers.CharField()
    resolved_at = serializers.DateTimeField(allow_null=True)
    entries = CaseEntrySerializer(many=True)


def case_number(incident: RentalIncident) -> str:
    return f"RH{incident.pk.hex[:8].upper()}"


def _case(incident: RentalIncident) -> dict[str, Any]:
    return {
        "id": incident.pk,
        "number": case_number(incident),
        "kind": incident.kind,
        "status": incident.status,
        "description": incident.description,
        "report_number": incident.report_number,
        "place": incident.place,
        "latitude": incident.latitude,
        "longitude": incident.longitude,
        "partner_helping_at": incident.partner_helping_at,
        "created_at": incident.created_at,
        "photos": links_for(incident.photos.all()),
    }


def _extension(booking: RentalBooking) -> dict[str, Any] | None:
    found = RentalExtension.objects.filter(rental_id=booking.pk).order_by("-created_at").first()
    if found is None:
        return None
    return {
        "id": found.pk,
        "status": found.status,
        "days": found.days,
        "ends_at": found.ends_at,
        "rent_paise": found.rent_paise,
        "fee_paise": found.fee_paise,
        "total_paise": found.total_paise,
        "expires_at": found.expires_at,
    }


def road_data(booking: RentalBooking) -> dict[str, Any]:
    rental = booking.vehicle_rental
    back_at = returns.returned_time(rental)
    late = returns.late_of(rental, back_at or timezone.now())
    next_at = road.next_booking_at(booking)
    out = booking.status == RentalBooking.Status.HANDOVER
    cases = (
        RentalIncident.objects.filter(rental_id=booking.pk)
        .prefetch_related("photos")
        .order_by("-created_at")
    )
    return dict(
        VehicleRoadSerializer(
            {
                "ends_at": rental.ends_at,
                "late": late,
                "next_booking_at": next_at,
                # Only when it is true: somebody is booked within a day and this one is late.
                "next_customer_waiting": out
                and road.overdue(rental)
                and next_at is not None
                and (next_at - timezone.now()).total_seconds() < 24 * 3600,
                "can_extend": out and rental.return_reported_at is None,
                "extension": _extension(booking),
                "cases": [_case(incident) for incident in cases],
            }
        ).data
    )


def ops_case_row(booking: RentalBooking, incident: RentalIncident, reference: str) -> Any:
    owner = incident.owner
    return dict(
        OpsRoadCaseSerializer(
            {
                **_case(incident),
                "booking_id": booking.pk,
                "reference": reference,
                "vehicle_title": booking.asset.title,
                "registration_number": display_number(booking.asset.vehicle.registration_number),
                "customer_name": _customer_name(booking.customer),
                "customer_phone": str(booking.customer.phone_number or ""),
                "partner_name": booking.asset.partner.display_name,
                "partner_phone": str(booking.asset.partner.user.phone_number or ""),
                "owner_id": incident.owner_id,
                "owner_name": _customer_name(owner) if owner else "",
                "resolution": incident.resolution,
                "closing_note": incident.closing_note,
                "resolved_at": incident.resolved_at,
                "entries": list(incident.entries.all()),
            }
        ).data
    )

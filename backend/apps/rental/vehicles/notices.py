"""In-app notices about a vehicle, and the daily look at paper expiry dates."""

from datetime import timedelta
from typing import Any

from django.utils import timezone

from apps.notifications.models import NotificationIntent
from apps.rental.models import RentalAsset, RentalBooking
from apps.rental.services import _notify_operations, _notify_rental
from apps.rental.vehicles.models import RentalVehicle, VehiclePaper
from apps.rental.vehicles.papers import EXPIRY_WARNING_DAYS

#: The feed target: both partner apps open the vehicle from it.
VEHICLE_TARGET = "RENTAL_VEHICLE"
#: How far back an expired paper is still announced, for days the job did not run.
EXPIRED_LOOKBACK_DAYS = 7


def notify_partner(vehicle: RentalVehicle, template_code: str, key: str, **context: Any) -> None:
    _notify_rental(
        recipient_id=vehicle.asset.partner.user_id,
        audience=NotificationIntent.Audience.PARTNER,
        purpose="rental.vehicle",
        template_code=template_code,
        context={
            "vehicle_title": vehicle.asset.title,
            "target_kind": VEHICLE_TARGET,
            "target_id": str(vehicle.pk),
            **context,
        },
        idempotency_key=key,
    )


def _tell_operations(paper: VehiclePaper) -> None:
    """A rental already paid for carries on, so somebody has to sort the paper out."""
    paid = RentalBooking.objects.filter(
        asset_id=paper.vehicle_id,
        status__in=(RentalBooking.Status.CONFIRMED, RentalBooking.Status.HANDOVER),
    ).select_related("asset__partner", "customer")
    for booking in paid:
        _notify_operations(
            booking,
            "rental_vehicle_paper_expired_booked",
            f"vehicle-paper-booked:{paper.pk}:{booking.pk}",
            purpose="rental.vehicle",
            paper=paper.get_kind_display(),
            expires_on=f"{paper.expires_on:%d %b %Y}",
        )


def send_paper_reminders() -> int:
    """Warn 15 days before a paper runs out, and again when it has. Once each per paper.

    Hiding the vehicle needs no step here: `listings.live_vehicles` reads the expiry date.
    """
    today = timezone.localdate()
    papers = VehiclePaper.objects.filter(
        status=VehiclePaper.Status.APPROVED,
        expires_on__gte=today - timedelta(days=EXPIRED_LOOKBACK_DAYS),
        expires_on__lte=today + timedelta(days=EXPIRY_WARNING_DAYS),
        vehicle__retired_at__isnull=True,
        vehicle__asset__moderation_status__in=(
            RentalAsset.ModerationStatus.APPROVED,
            RentalAsset.ModerationStatus.PAUSED,
        ),
    ).select_related("vehicle__asset__partner")
    for paper in papers:
        if paper.expires_on is None:
            continue
        expired = paper.expires_on < today
        notify_partner(
            paper.vehicle,
            "rental_vehicle_paper_expired" if expired else "rental_vehicle_paper_expiring",
            f"vehicle-paper-{'expired' if expired else 'expiring'}:{paper.pk}",
            paper=paper.get_kind_display(),
            expires_on=f"{paper.expires_on:%d %b %Y}",
        )
        if expired:
            _tell_operations(paper)
    return len(papers)

"""Car owners who share seats: their car, whether they may post, and how they are rated."""

from dataclasses import dataclass
from datetime import date
from typing import Any
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, Q
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.partners.driving_papers import valid_paper_filter
from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile
from apps.payouts.models import PartnerPayoutAccount
from apps.rides.models import CaptainVehicle, normalise_registration_number
from apps.rides.services import VEHICLE_EDITABLE_STATUSES
from apps.shared_trips.access import require_active
from apps.shared_trips.exceptions import SharedTripError
from apps.shared_trips.models import (
    BookingSide,
    BookingStatus,
    RideStatus,
    SharedCar,
    SharedRating,
    SharedRide,
)

__all__ = [
    "DATED_PAPERS",
    "PersonStats",
    "driver_stats",
    "has_payout_account",
    "is_approved_driver",
    "require_can_post",
    "rider_stats",
    "save_car",
    "set_woman_verified",
]

#: Papers that must stay valid on every day a ride runs.
DATED_PAPERS = (PartnerDocument.Kind.DRIVING_LICENCE, PartnerDocument.Kind.VEHICLE_INSURANCE)


def is_approved_driver(partner: PartnerProfile) -> bool:
    return PartnerApplication.objects.filter(
        partner=partner,
        track=PartnerApplication.Track.SHARED_DRIVER,
        status=PartnerApplication.Status.APPROVED,
    ).exists()


def has_payout_account(partner: PartnerProfile) -> bool:
    """The driver saved where to be paid. It may still be in its cooling period."""
    return PartnerPayoutAccount.objects.filter(
        partner=partner,
        status__in=(
            PartnerPayoutAccount.Status.PENDING,
            PartnerPayoutAccount.Status.VERIFIED,
        ),
    ).exists()


def require_can_post(partner: PartnerProfile, *, last_day: date) -> SharedCar:
    """The driver's car, or the first reason they cannot offer a ride ending on `last_day`."""
    require_active(partner.user)
    car = SharedCar.objects.filter(partner=partner).first()
    if car is None or not is_approved_driver(partner):
        raise SharedTripError(
            "shared_driver_not_approved", "Finish your car owner application before posting a ride."
        )
    if not has_payout_account(partner):
        raise SharedTripError(
            "shared_payout_account_needed", "Add your payout account before posting a ride."
        )
    valid = PartnerDocument.objects.filter(application__partner=partner)
    for kind in DATED_PAPERS:
        if not valid.filter(valid_paper_filter(kind, on_day=last_day)).exists():
            paper = (
                "insurance" if kind == PartnerDocument.Kind.VEHICLE_INSURANCE else "driving licence"
            )
            raise SharedTripError(
                "shared_papers_expired",
                f"Your {paper} isn't valid on that day. Update it to post this ride.",
            )
    return car


def save_car(
    *,
    partner: PartnerProfile,
    make_model: str,
    colour: str,
    registration_number: str,
    passenger_seats: int,
    has_ac: bool,
    wants_women_only: bool,
    accept_terms: bool,
) -> SharedCar:
    """Save the car while the application can still be edited (D3)."""
    application = PartnerApplication.objects.filter(
        partner=partner, track=PartnerApplication.Track.SHARED_DRIVER
    ).first()
    if application is None or application.status not in VEHICLE_EDITABLE_STATUSES:
        raise SharedTripError(
            "shared_car_locked", "Your car details can't be changed while they are checked."
        )
    registration = normalise_registration_number(registration_number)
    taken = SharedTripError(
        "shared_car_taken", "This registration number is already used by another account."
    )
    if (
        CaptainVehicle.objects.filter(registration_number=registration)
        .exclude(partner=partner)
        .exists()
    ):
        raise taken
    now = timezone.now()
    existing = SharedCar.objects.filter(partner=partner).first()
    accepted = existing.terms_accepted_at if existing else None
    try:
        with transaction.atomic():
            car, _ = SharedCar.objects.update_or_create(
                partner=partner,
                defaults={
                    "make_model": make_model.strip(),
                    "colour": colour.strip(),
                    "registration_number": registration,
                    "passenger_seats": passenger_seats,
                    "has_ac": has_ac,
                    "wants_women_only": wants_women_only,
                    "terms_accepted_at": (accepted or now) if accept_terms else None,
                },
            )
    except IntegrityError as exc:
        raise taken from exc
    return car


@transaction.atomic
def set_woman_verified(*, operator: Any, partner_id: UUID, verified: bool) -> SharedCar:
    """Operations confirms (or withdraws) that a driver is a woman, for women-only rides."""
    car = SharedCar.objects.select_for_update().filter(partner_id=partner_id).first()
    if car is None:
        raise NotFound("We couldn't find this car owner.")
    if verified == (car.woman_verified_at is not None):
        return car
    car.woman_verified_at = timezone.now() if verified else None
    car.woman_verified_by = operator if verified else None
    car.save(update_fields=("woman_verified_at", "woman_verified_by", "updated_at"))
    if not verified:
        open_rides = SharedRide.objects.filter(
            driver_id=partner_id, women_only=True, status=RideStatus.OPEN
        )
        if open_rides.exists():
            raise SharedTripError(
                "shared_women_only_rides_open",
                "This driver has women-only rides posted. Cancel those first.",
            )
    return car


@dataclass(frozen=True, slots=True)
class PersonStats:
    trips: int
    #: None until someone has rated them.
    rating: float | None
    ratings: int


def _stats(trips: int, ratings: Any) -> PersonStats:
    found = ratings.aggregate(average=Avg("stars"), count=Count("id"))
    average = found["average"]
    return PersonStats(
        trips=trips,
        rating=None if average is None else round(float(average), 1),
        ratings=found["count"],
    )


def driver_stats(partner: PartnerProfile) -> PersonStats:
    return _stats(
        SharedRide.objects.filter(driver=partner, status=RideStatus.COMPLETED).count(),
        SharedRating.objects.filter(booking__ride__driver=partner, side=BookingSide.RIDER),
    )


def rider_stats(user: Any) -> PersonStats:
    return _stats(
        user.shared_bookings.filter(Q(status=BookingStatus.DROPPED)).count(),
        SharedRating.objects.filter(booking__rider=user, side=BookingSide.DRIVER),
    )

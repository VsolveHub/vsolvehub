"""When a vehicle is free: rental times, bookings with the gap between them, blocked days, hours.

A tool is held by the day. A vehicle is held by the hour: a rental is a whole number of 24-hour
days from an exact collection time, so one car can come back at 10 AM and leave again at 2 PM.
Collection and return must both fall inside the partner's open hours; the days between may not.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Final
from uuid import UUID

from django.db import transaction
from django.db.models import Exists, OuterRef, Q, QuerySet
from django.utils import timezone

from apps.partners.models import PartnerProfile
from apps.rental.models import AssetReservation, RentalPickupClosedDate, RentalPickupDay
from apps.rental.pickup_hours import STEP_MINUTES
from apps.rental.services import RentalStateError
from apps.rental.vehicles.listings import live_vehicles, own_vehicle_locked
from apps.rental.vehicles.models import RentalVehicle, VehicleBlock
from apps.rental.vehicles.rules import rules_in_force

MAX_RENTAL_DAYS: Final = 30
#: How far ahead a rental may start, and how far the calendars reach.
MAX_DAYS_AHEAD: Final = 180

HOLDING = (AssetReservation.Status.TENTATIVE, AssetReservation.Status.CONFIRMED)


@dataclass(frozen=True, slots=True)
class RentalPeriod:
    """`days` times 24 hours from an exact start. India has no clock changes."""

    starts_at: datetime
    days: int

    @property
    def ends_at(self) -> datetime:
        return self.starts_at + timedelta(days=self.days)


def rental_period(starts_at: datetime, days: int) -> RentalPeriod:
    """A period a customer may ask for. Whether a vehicle is free then is a separate question."""
    start = timezone.localtime(starts_at)
    now = timezone.now()
    if not 1 <= days <= MAX_RENTAL_DAYS:
        raise RentalStateError(
            f"Choose from 1 to {MAX_RENTAL_DAYS} days.", code="rental_days_invalid"
        )
    if start.minute % STEP_MINUTES or start.second or start.microsecond:
        raise RentalStateError("Choose a time on the hour or half hour.", code="rental_time_step")
    if start <= now:
        raise RentalStateError(
            "This time has passed. Choose a later time.", code="rental_time_passed"
        )
    if start > now + timedelta(days=MAX_DAYS_AHEAD):
        raise RentalStateError(
            f"Choose a start in the next {MAX_DAYS_AHEAD} days.", code="rental_too_far_ahead"
        )
    return RentalPeriod(starts_at=start, days=days)


def booking_gap() -> timedelta:
    """Time kept free after each rental, for checking and cleaning."""
    rules = rules_in_force()
    return timedelta(minutes=rules.booking_gap_minutes if rules else 0)


def _open_at(moment: datetime) -> Exists:
    return Exists(
        RentalPickupDay.objects.filter(
            partner=OuterRef("asset__partner_id"),
            weekday=moment.weekday(),
            opens_at__lte=moment.time(),
            closes_at__gte=moment.time(),
        )
    )


def free_for(vehicles: QuerySet[RentalVehicle], period: RentalPeriod) -> QuerySet[RentalVehicle]:
    """The vehicles that can be collected and returned at these times."""
    start, end = timezone.localtime(period.starts_at), timezone.localtime(period.ends_at)
    gap = booking_gap()
    taken = AssetReservation.objects.filter(asset=OuterRef("pk"), status__in=HOLDING).filter(
        Q(starts_at__lt=end + gap, ends_at__gt=start - gap)
        # Held by the day, without times: the whole of each day.
        | Q(starts_at__isnull=True, start_date__lte=end.date(), end_date__gte=start.date())
    )
    blocked = VehicleBlock.objects.filter(
        vehicle=OuterRef("pk"), day__range=(start.date(), end.date())
    )
    closed = RentalPickupClosedDate.objects.filter(
        partner=OuterRef("asset__partner_id"), date__in=(start.date(), end.date())
    )
    return vehicles.filter(
        ~Exists(taken),
        ~Exists(blocked),
        ~Exists(closed),
        _open_at(start),
        _open_at(end),
        # Its papers, insurance included, must last until it is back.
        pk__in=live_vehicles(end.date()).values("pk"),
    )


def busy_times(vehicle_id: UUID, *, gap: timedelta) -> list[dict[str, datetime]]:
    """Upcoming rentals of this vehicle, each stretched by the gap. Says nothing about who."""
    today = timezone.localdate()
    midnight = datetime.min.time()
    busy = []
    for hold in AssetReservation.objects.filter(
        asset=vehicle_id, status__in=HOLDING, end_date__gte=today
    ).order_by("start_date"):
        starts = hold.starts_at or timezone.make_aware(datetime.combine(hold.start_date, midnight))
        ends = hold.ends_at or timezone.make_aware(
            datetime.combine(hold.end_date + timedelta(days=1), midnight)
        )
        busy.append({"starts_at": starts - gap, "ends_at": ends + gap})
    return busy


def _booked_days(vehicle_id: UUID, today: date) -> set[date]:
    """Every day a rental touches, collection and return days included."""
    days: set[date] = set()
    for start, end in AssetReservation.objects.filter(
        asset=vehicle_id, status__in=HOLDING, end_date__gte=today
    ).values_list("start_date", "end_date"):
        days.update(start + timedelta(days=offset) for offset in range((end - start).days + 1))
    return {day for day in days if day >= today}


def vehicle_calendar(vehicle: RentalVehicle) -> dict[str, Any]:
    """The partner's calendar of one vehicle, from today."""
    today = timezone.localdate()
    return {
        "first_day": today,
        "last_day": today + timedelta(days=MAX_DAYS_AHEAD),
        "booked_days": sorted(_booked_days(vehicle.pk, today)),
        "blocks": list(vehicle.blocks.filter(day__gte=today)),
    }


@transaction.atomic
def block_days(
    *, partner: PartnerProfile, vehicle_id: UUID, days: list[date], reason: str
) -> RentalVehicle:
    """Keep these days free of rentals. A day with a booking cannot be blocked."""
    vehicle = own_vehicle_locked(partner, vehicle_id)
    today = timezone.localdate()
    if any(not today <= day <= today + timedelta(days=MAX_DAYS_AHEAD) for day in days):
        raise RentalStateError(
            f"Choose days from today to {MAX_DAYS_AHEAD} days ahead.", code="vehicle_day_invalid"
        )
    if booked := sorted(_booked_days(vehicle.pk, today) & set(days)):
        names = ", ".join(f"{day.day} {day:%b}" for day in booked)
        raise RentalStateError(f"Booked days can't be blocked: {names}.", code="vehicle_day_booked")
    VehicleBlock.objects.bulk_create(
        [VehicleBlock(vehicle=vehicle, day=day, reason=reason) for day in set(days)],
        update_conflicts=True,
        unique_fields=["vehicle", "day"],
        update_fields=["reason"],
    )
    return vehicle


@transaction.atomic
def free_days(*, partner: PartnerProfile, vehicle_id: UUID, days: list[date]) -> RentalVehicle:
    """Open blocked days for rentals again."""
    vehicle = own_vehicle_locked(partner, vehicle_id)
    vehicle.blocks.filter(day__in=days).delete()
    return vehicle

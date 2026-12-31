"""The partner's vehicle rentals at a glance. Every count here is read from the bookings."""

from datetime import datetime, time, timedelta
from typing import Any, Final

from django.db.models import Q, Sum
from django.utils import timezone

from apps.payouts.models import PartnerLedgerEntry
from apps.rental.models import RentalBooking
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.listings import LIVE, listing_state, vehicles_of
from apps.rental.vehicles.models import RentalExtension, VehiclePaper

_Status = RentalBooking.Status
#: Papers this close to expiring are pointed out.
PAPER_DAYS: Final = 30
WEEK: Final = 7


def _item(kind: str, booking: RentalBooking, at: datetime | None = None) -> dict[str, Any]:
    return {
        "kind": kind,
        "booking_id": booking.pk,
        "vehicle_id": booking.asset_id,
        "vehicle_title": booking.asset.title,
        "at": at,
        "days_left": None,
    }


def _attention(partner: Any, open_bookings: list[RentalBooking]) -> list[dict[str, Any]]:
    now = timezone.now()
    today = timezone.localdate()
    asked = set(
        RentalExtension.objects.filter(
            rental__booking__asset__partner=partner,
            status=RentalExtension.Status.REQUESTED,
            expires_at__gt=now,
        ).values_list("rental_id", flat=True)
    )
    items: list[dict[str, Any]] = []
    for booking in open_bookings:
        rental = booking.vehicle_rental
        if booking.status == _Status.HANDOVER:
            if rental.return_reported_at is not None:
                items.append(_item("INSPECT", booking, rental.return_reported_at))
            elif rental.ends_at < now:
                items.append(_item("LATE", booking, rental.ends_at))
            if booking.pk in asked:
                items.append(_item("EXTENSION", booking))
        elif booking.status == _Status.RETURNED and rental.charges_sent_at is None:
            if rental.settled_at is None:
                items.append(_item("INSPECT", booking, rental.returned_at))
        elif booking.status == _Status.AWAITING_TRANSPORT_QUOTE:
            transport = getattr(booking, "transport", None)
            if transport is not None and transport.status == "REQUESTED":
                items.append(_item("DELIVERY", booking))

    soon = VehiclePaper.objects.filter(
        vehicle__asset__partner=partner,
        vehicle__retired_at__isnull=True,
        status=VehiclePaper.Status.APPROVED,
        expires_on__lte=today + timedelta(days=PAPER_DAYS),
    ).select_related("vehicle__asset")
    for paper in soon.order_by("expires_on"):
        if any(i["kind"] == "PAPERS" and i["vehicle_id"] == paper.vehicle_id for i in items):
            continue
        items.append(
            {
                "kind": "PAPERS",
                "booking_id": None,
                "vehicle_id": paper.vehicle_id,
                "vehicle_title": paper.vehicle.asset.title,
                "at": None,
                "days_left": max(0, (paper.expires_on - today).days),  # type: ignore[operator]
            }
        )
    return items


def _earned_this_month(partner: Any) -> int:
    start = timezone.make_aware(datetime.combine(timezone.localdate().replace(day=1), time.min))
    rows = PartnerLedgerEntry.objects.filter(partner=partner, created_at__gte=start).filter(
        Q(rental_booking__vehicle_rental__isnull=False)
        # Charges and fines paid on top of the deposit.
        | Q(idempotency_key__startswith="rental-balance:")
        | Q(idempotency_key__startswith="rental-fine:")
    )
    return rows.aggregate(total=Sum("net_paise"))["total"] or 0


def dashboard_of(partner: Any) -> dict[str, Any]:
    today = timezone.localdate()
    vehicles = list(vehicles_of(partner))
    open_bookings = list(
        vehicle_bookings()
        .filter(asset__partner=partner)
        .filter(
            Q(status__in=(_Status.AWAITING_TRANSPORT_QUOTE, _Status.CONFIRMED, _Status.HANDOVER))
            | Q(status=_Status.RETURNED, vehicle_rental__settled_at__isnull=True)
        )
        .order_by("vehicle_rental__starts_at")
    )
    on_rent = {b.asset_id for b in open_bookings if b.status == _Status.HANDOVER}
    reserved = {b.asset_id for b in open_bookings if b.status == _Status.CONFIRMED} - on_rent
    live = {v.pk for v in vehicles if listing_state(v, today) == LIVE}

    moves: list[dict[str, Any]] = []
    for booking in open_bookings:
        rental = booking.vehicle_rental
        if booking.status == _Status.CONFIRMED:
            moves.append(_item("COLLECTION", booking, rental.starts_at))
        if booking.status in (_Status.CONFIRMED, _Status.HANDOVER):
            moves.append(_item("RETURN", booking, rental.ends_at))
    moves.sort(key=lambda move: move["at"])
    days = [today + timedelta(days=offset) for offset in range(WEEK)]
    on = [timezone.localdate(move["at"]) for move in moves]
    return {
        "vehicles": len(vehicles),
        "available": len(live - on_rent - reserved),
        "reserved": len(reserved),
        "on_rent": len(on_rent),
        "attention": _attention(partner, open_bookings),
        "today": [move for move in moves if timezone.localdate(move["at"]) == today],
        "week": [{"day": day, "count": on.count(day)} for day in days],
        "earned_paise": _earned_this_month(partner),
    }

"""The reminder both sides get when a handover opens, an hour before the rental starts."""

from django.utils import timezone

from apps.rental.models import RentalBooking, RentalTransportRequest
from apps.rental.pickup_hours import clock
from apps.rental.services import _customer_name, _notify_customer, _notify_owner
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.handover import OPENS_BEFORE, PURPOSE


def send_handover_reminders() -> int:
    """Tell both sides once, when the handover opens an hour before the booked start time."""
    now = timezone.now()
    soon = vehicle_bookings().filter(
        status=RentalBooking.Status.CONFIRMED,
        vehicle_rental__starts_at__gt=now,
        vehicle_rental__starts_at__lte=now + OPENS_BEFORE,
    )
    reminded = 0
    for booking in soon:
        _remind_of_handover(booking)
        reminded += 1
    return reminded


def _remind_of_handover(booking: RentalBooking) -> None:
    key = f"rental-handover-soon:{booking.pk}"
    start_time = clock(timezone.localtime(booking.vehicle_rental.starts_at).time())
    delivered = booking.pickup_or_delivery_mode == RentalBooking.Mode.DELIVERY
    asset = booking.asset
    _notify_customer(
        booking,
        "rental_vehicle_delivery_soon" if delivered else "rental_vehicle_pickup_soon",
        f"{key}:customer",
        purpose=PURPOSE,
        start_time=start_time,
        place=", ".join(part for part in (asset.pickup_address_line, asset.pickup_area) if part)
        or asset.pickup_city,
    )
    waiting_to_leave = (
        delivered and booking.transport.status != RentalTransportRequest.Status.OUT_FOR_DELIVERY
    )
    _notify_owner(
        booking,
        "rental_vehicle_delivery_due" if waiting_to_leave else "rental_vehicle_handover_open",
        f"{key}:owner",
        purpose=PURPOSE,
        start_time=start_time,
        customer_name=_customer_name(booking.customer),
    )

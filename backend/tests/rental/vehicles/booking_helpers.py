"""Customers who may drive, and a vehicle rental brought to each point of its life."""

import re
from datetime import datetime, timedelta
from typing import Any

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.rental.models import RentalAsset, RentalBooking
from apps.rental.services import complete_rental_booking_payment
from apps.rental.vehicles import bookings
from apps.rental.vehicles.models import DrivingLicence, RentalVehicle
from tests.rental.vehicles.test_licences import send, start

ADDRESS = {
    "line": "Flat 302, Lake View Apartments",
    "area": "Gachibowli",
    "city": "Hyderabad",
    "pincode": "500032",
    "contact_phone": "+91 98765 43210",
}


def person(phone: str, name: str) -> Any:
    return get_user_model().objects.create(phone_number=phone, full_name=name)


def license_for(customer: Any, vehicle: RentalVehicle) -> DrivingLicence:
    """A licence they may rent with. The `store` fixture must be in use."""
    digits = re.sub(r"\D", "", str(customer.phone_number))[-7:]
    return send(customer, vehicle, licence_number=f"TS092018{digits}")


def book(
    customer: Any,
    vehicle: RentalVehicle,
    *,
    starts_at: datetime | None = None,
    days: int = 2,
    **changes: Any,
) -> RentalBooking:
    asked: dict[str, Any] = {"mode": "PICKUP", "terms_accepted": True, **changes}
    return bookings.book_vehicle(
        customer=customer,
        vehicle_id=vehicle.pk,
        starts_at=starts_at or start(),
        days=days,
        **asked,
    )


def ask_delivery(customer: Any, vehicle: RentalVehicle, **changes: Any) -> RentalBooking:
    RentalAsset.objects.filter(pk=vehicle.pk).update(delivery_available=True)
    return book(
        customer,
        vehicle,
        mode="DELIVERY",
        terms_accepted=False,
        delivery_address=ADDRESS,
        delivery_note="Gate 2",
        **changes,
    )


def pay(booking: RentalBooking) -> RentalBooking:
    """What the payment provider's answer does."""
    booking = RentalBooking.objects.select_related("deposit").get(pk=booking.pk)
    attempt_id = booking.deposit.payment_attempt_id
    assert attempt_id is not None
    PaymentAttempt.objects.filter(pk=attempt_id).update(
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        provider_payment_id=f"pay_{attempt_id.hex[:16]}",
    )
    with transaction.atomic():  # As the capture does; it locks the rows.
        complete_rental_booking_payment(payment_attempt_id=attempt_id)
    return RentalBooking.objects.get(pk=booking.pk)


def let_payment_lapse(booking: RentalBooking) -> None:
    """Five minutes with nothing paid. The expiry job then closes it."""
    booking = RentalBooking.objects.select_related("deposit").get(pk=booking.pk)
    PaymentAttempt.objects.filter(pk=booking.deposit.payment_attempt_id).update(
        created_at=timezone.now() - timedelta(minutes=6),
        expires_at=timezone.now() - timedelta(seconds=1),
        provider_order_id=f"order_{booking.pk.hex[:16]}",
    )

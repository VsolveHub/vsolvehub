"""Car owners, passengers and shared rides at each point of their life. Test rows only.

Everything goes through the public API or the services the apps call, so a test sees what a phone
would see.
"""

import itertools
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from django.db import transaction
from django.utils import timezone
from freezegun import freeze_time
from rest_framework.test import APIClient

from apps.commerce.models import PaymentAttempt
from apps.identity.models import User, UserSession
from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile
from apps.payouts.models import PartnerPayoutAccount
from apps.shared_trips.base import boarding_pin
from apps.shared_trips.bookings import complete_payment
from apps.shared_trips.models import RiderIdCheck, SharedBooking, SharedCar, SharedTripRules
from apps.shared_trips.setup import save_rules
from tests.rides.helpers import (
    customer_client,
    make_user,
    operations_client,
    partner_client,
    set_status,
    start_application,
)

ME = "/api/v1/shared-trips"
DRIVER = "/api/v1/partner/shared-trips"
OPS = "/api/v1/operations/shared-trips"

RULES: dict[str, int] = {
    "platform_fee_paise": 4900,
    "fare_per_km_paise": 153,
    "max_over_percent": 20,
    "full_refund_hours": 24,
    "no_refund_hours": 2,
    "partial_refund_percent": 50,
    "reply_minutes": 15,
    "payment_minutes": 10,
    "wait_minutes": 5,
    "pin_tries": 5,
    "max_delay_minutes": 15,
    "book_ahead_days": 30,
}

HYDERABAD = {
    "town": "Hyderabad",
    "meeting_point": "LB Nagar Metro",
    "latitude": "17.345700",
    "longitude": "78.551500",
}
SURYAPET = {
    "town": "Suryapet",
    "meeting_point": "Hi-Tech bus stand",
    "latitude": "17.140500",
    "longitude": "79.623600",
}
KODAD = {
    "town": "Kodad",
    "meeting_point": "RTC bus stand",
    "latitude": "16.998000",
    "longitude": "79.965000",
}
VIJAYAWADA = {
    "town": "Vijayawada",
    "meeting_point": "Benz Circle",
    "latitude": "16.500900",
    "longitude": "80.645600",
}

_plates = itertools.count(1000)


def make_rules(**changes: int) -> SharedTripRules:
    current = SharedTripRules.objects.filter(is_active=True).first()
    return save_rules(
        operator=make_user("Asha Operations"),
        changes={**RULES, **changes},
        base_version=current.version if current else 0,
    )


@dataclass(frozen=True)
class Rider:
    user: User
    api: APIClient


@dataclass(frozen=True)
class Driver:
    user: User
    partner: PartnerProfile
    api: APIClient


def make_rider(name: str = "Kiran Das", *, verified: bool = True) -> Rider:
    user = make_user(name)
    if verified:
        RiderIdCheck.objects.create(user=user, status=RiderIdCheck.Status.APPROVED)
    return Rider(user, customer_client(user))


def add_paper(partner: PartnerProfile, kind: str, expires_on: date | None) -> PartnerDocument:
    application = PartnerApplication.objects.get(partner=partner)
    return PartnerDocument.objects.create(
        application=application,
        kind=kind,
        version=PartnerDocument.objects.filter(application=application, kind=kind).count() + 1,
        object_key=f"partner-documents/test/{uuid.uuid4().hex}.pdf",
        content_type="application/pdf",
        size_bytes=1024,
        sha256="0" * 64,
        status=PartnerDocument.Status.APPROVED,
        expires_on=expires_on,
    )


def add_payout_account(partner: PartnerProfile) -> PartnerPayoutAccount:
    return PartnerPayoutAccount.objects.create(
        partner=partner,
        status=PartnerPayoutAccount.Status.VERIFIED,
        account_last4="1234",
        ifsc="HDFC0000001",
        holder_name=partner.display_name,
        effective_from=timezone.now() - timedelta(days=5),
        verified_at=timezone.now() - timedelta(days=5),
    )


def make_driver(name: str = "Arjun Mehta", *, seats: int = 4, woman: bool = False) -> Driver:
    """An approved car owner with valid papers and somewhere to be paid."""
    user = make_user(name)
    application = start_application(user, track=PartnerApplication.Track.SHARED_DRIVER)
    set_status(application, PartnerApplication.Status.APPROVED)
    partner = application.partner
    in_a_year = timezone.localdate() + timedelta(days=365)
    add_paper(partner, PartnerDocument.Kind.DRIVING_LICENCE, in_a_year)
    add_paper(partner, PartnerDocument.Kind.VEHICLE_INSURANCE, in_a_year)
    add_payout_account(partner)
    now = timezone.now()
    SharedCar.objects.create(
        partner=partner,
        make_model="Honda City",
        colour="White",
        registration_number=f"TS09EF{next(_plates)}",
        passenger_seats=seats,
        terms_accepted_at=now,
        woman_verified_at=now if woman else None,
        woman_verified_by=make_user("Checker") if woman else None,
    )
    return Driver(user, partner, partner_client(user))


def operator(*, stepped_up: bool = True) -> Rider:
    user = make_user("Asha K")
    api = operations_client(user)
    if stepped_up:
        UserSession.objects.filter(user=user).update(stepped_up_at=timezone.now())
    return Rider(user, api)


def key() -> dict[str, str]:
    return {"HTTP_IDEMPOTENCY_KEY": uuid.uuid4().hex}


def ride_body(leaves: datetime, **changes: Any) -> dict[str, Any]:
    return {
        "start": HYDERABAD,
        "end": VIJAYAWADA,
        "stops": [SURYAPET],
        "departs_at": leaves.isoformat(),
        "seats_offered": 3,
        **changes,
    }


def post_ride(driver: Driver, leaves: datetime, **changes: Any) -> dict[str, Any]:
    response = driver.api.post(
        f"{DRIVER}/rides/", ride_body(leaves, **changes), format="json", **key()
    )
    assert response.status_code == 201, response.json()
    body: dict[str, Any] = response.json()
    return body


def reserve_body(
    ride: dict[str, Any], *, seats: int = 1, start: int = 0, end: int = -1, **changes: Any
) -> dict[str, Any]:
    a, b = ride["stops"][start], ride["stops"][end]
    return {
        "ride_id": ride["id"],
        "from_stop_id": a["id"],
        "to_stop_id": b["id"],
        "seat_price_paise": b["price_paise"] - a["price_paise"],
        "passengers": [{"name": f"Person {n + 1}"} for n in range(seats)],
        **changes,
    }


def reserve(rider: Rider, ride: dict[str, Any], **changes: Any) -> dict[str, Any]:
    response = rider.api.post(
        f"{ME}/bookings/", reserve_body(ride, **changes), format="json", **key()
    )
    assert response.status_code == 201, response.json()
    body: dict[str, Any] = response.json()
    return body


def capture(attempt_id: Any) -> None:
    """What the payment provider's answer does."""
    attempt = PaymentAttempt.objects.get(pk=attempt_id)
    PaymentAttempt.objects.filter(pk=attempt.pk).update(
        status=PaymentAttempt.Status.CAPTURED,
        captured_at=timezone.now(),
        provider_payment_id=f"pay_{attempt.pk.hex[:16]}",
    )
    with transaction.atomic():
        complete_payment(payment_attempt_id=attempt.pk)


def pay(rider: Rider, booking: dict[str, Any], **funding: Any) -> dict[str, Any]:
    response = rider.api.post(
        f"{ME}/bookings/{booking['id']}/pay/", funding, format="json", **key()
    )
    assert response.status_code == 201, response.json()
    capture(response.json()["id"])
    return booking_now(rider, booking)


def book(rider: Rider, ride: dict[str, Any], **changes: Any) -> dict[str, Any]:
    return pay(rider, reserve(rider, ride, **changes))


def booking_now(rider: Rider, booking: dict[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = rider.api.get(f"{ME}/bookings/{booking['id']}/").json()
    return body


def ride_now(driver: Driver, ride: dict[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = driver.api.get(f"{DRIVER}/rides/{ride['id']}/").json()
    return body


def step(driver: Driver, ride: dict[str, Any], name: str, **body: Any) -> Any:
    return driver.api.post(f"{DRIVER}/rides/{ride['id']}/{name}/", body, format="json")


def arrive(driver: Driver, ride: dict[str, Any], index: int) -> Any:
    stop = ride["stops"][index]
    return step(
        driver,
        ride,
        "arrive",
        latitude=f"{stop['latitude']:.6f}",
        longitude=f"{stop['longitude']:.6f}",
    )


def board(
    driver: Driver, booking: dict[str, Any], *, pin: str | None = None, seats: int | None = None
) -> Any:
    return driver.api.post(
        f"{DRIVER}/bookings/{booking['id']}/board/",
        {
            "pin": pin or boarding_pin(uuid.UUID(booking["id"])),
            "seats": seats or booking["seats"],
        },
        format="json",
        **key(),
    )


def act(driver: Driver, booking: dict[str, Any], name: str, **body: Any) -> Any:
    return driver.api.post(f"{DRIVER}/bookings/{booking['id']}/{name}/", body, format="json")


def start_trip(driver: Driver, ride: dict[str, Any], leaves: datetime) -> None:
    """At the first pickup, ten minutes before leaving. Freeze the clock around the rest."""
    with freeze_time(leaves - timedelta(minutes=10)):
        assert step(driver, ride, "set-off").status_code == 200
        assert arrive(driver, ride, 0).status_code == 200


def finish_trip(
    driver: Driver, ride: dict[str, Any], booking: dict[str, Any], leaves: datetime
) -> datetime:
    """One group travels the whole way. Returns when the trip ended."""
    start_trip(driver, ride, leaves)
    with freeze_time(leaves):
        assert board(driver, booking).status_code == 200
        assert step(driver, ride, "leave-stop", from_stop=0).status_code == 200
        for index in range(1, len(ride["stops"]) - 1):
            assert step(driver, ride, "leave-stop", from_stop=index).status_code == 200
    ends = datetime.fromisoformat(ride["arrives_at"])
    with freeze_time(ends):
        assert arrive(driver, ride, -1).status_code == 200
        assert act(driver, booking, "drop-off").status_code == 200
        done = step(driver, ride, "complete")
        assert done.status_code == 200, done.json()
    return ends


def code_of(response: Any) -> tuple[int, str]:
    return response.status_code, str(response.json()["error"]["code"])


def status_of(booking: dict[str, Any]) -> str:
    return SharedBooking.objects.values_list("status", flat=True).get(pk=booking["id"])

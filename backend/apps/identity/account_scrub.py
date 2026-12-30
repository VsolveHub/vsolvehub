"""Personal details a Customer left on records that have to be kept.

Bookings, rides and applications stay after an account is deleted (tax and consumer law, and the
other party's own record). The names, phone numbers, messages and exact places written on them are
not needed for that, so erasure removes them.

Call this before the records move to an archive user: every query here finds rows by their owner.
"""

from __future__ import annotations

from datetime import datetime
from decimal import ROUND_DOWN, Decimal

from apps.identity.models import User

#: What an employer sees where the applicant's name was.
ERASED_APPLICANT_NAME = "Deleted user"
#: For columns that may not be blank.
ERASED_LABEL = "Deleted"
ERASED_PARCEL_PHONE = "0000000000"


def coarse(value: Decimal) -> Decimal:
    """About a kilometre: the area a past booking was in, not the house."""

    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_DOWN)


def _scrub_job_applications(*, user: User, now: datetime) -> None:
    from apps.listings.models import Application, ApplicationAttachment  # noqa: PLC0415

    ApplicationAttachment.objects.filter(application__applicant=user).delete()
    Application.objects.filter(applicant=user).update(
        applicant_snapshot={"name": ERASED_APPLICANT_NAME},
        cover_note="",
        resume_url="",
        updated_at=now,
    )


def _scrub_rides(user: User) -> None:
    """Keep the fare and the area; drop the addresses, the route and who was at each end."""

    from apps.rides.models import (  # noqa: PLC0415
        FareQuote,
        ParcelDetails,
        Ride,
        RideTrackPoint,
    )

    ParcelDetails.objects.filter(ride__rider=user).update(
        pickup_name=ERASED_LABEL,
        pickup_phone=ERASED_PARCEL_PHONE,
        pickup_building="",
        pickup_unit="",
        pickup_instructions="",
        drop_name=ERASED_LABEL,
        drop_phone=ERASED_PARCEL_PHONE,
        drop_building="",
        drop_unit="",
        drop_instructions="",
    )
    RideTrackPoint.objects.filter(ride__rider=user).delete()
    FareQuote.objects.filter(rider=user).update(route_polyline="")

    for ride in Ride.objects.filter(rider=user):
        Ride.objects.filter(pk=ride.pk).update(
            pickup_label=ERASED_LABEL,
            pickup_latitude=coarse(ride.pickup_latitude),
            pickup_longitude=coarse(ride.pickup_longitude),
            # A rental has no destination, and must keep none.
            drop_label=ERASED_LABEL if ride.drop_label else "",
            drop_latitude=None if ride.drop_latitude is None else coarse(ride.drop_latitude),
            drop_longitude=None if ride.drop_longitude is None else coarse(ride.drop_longitude),
        )
    for quote in FareQuote.objects.filter(rider=user):
        FareQuote.objects.filter(pk=quote.pk).update(
            pickup_label=ERASED_LABEL,
            pickup_latitude=coarse(quote.pickup_latitude),
            pickup_longitude=coarse(quote.pickup_longitude),
            drop_label=ERASED_LABEL if quote.drop_label else "",
            drop_latitude=None if quote.drop_latitude is None else coarse(quote.drop_latitude),
            drop_longitude=None if quote.drop_longitude is None else coarse(quote.drop_longitude),
        )


def _scrub_stays(*, user: User, now: datetime) -> None:
    from apps.stay.models import StayEnquiry, StayReservation, StayVisit  # noqa: PLC0415

    StayReservation.objects.filter(customer=user).update(
        guest_name="", guest_phone="", updated_at=now
    )
    StayEnquiry.objects.filter(customer=user).update(message="", updated_at=now)
    StayVisit.objects.filter(customer=user).update(message="", updated_at=now)


def _scrub_assistant_chats(user: User) -> None:
    from apps.assistant.models import AssistantMessage, AssistantSession  # noqa: PLC0415

    AssistantMessage.objects.filter(session__customer=user).delete()
    AssistantSession.objects.filter(customer=user).update(state={})


def _scrub_driving_licences(user: User) -> None:
    from apps.rental.vehicles.licences import erase_customer_licences  # noqa: PLC0415

    erase_customer_licences(user)


def _scrub_shared_trips(user: User) -> None:
    from apps.shared_trips.erasure import erase_rider  # noqa: PLC0415

    erase_rider(user)


def scrub_customer_records(*, user: User, now: datetime) -> None:
    _scrub_job_applications(user=user, now=now)
    _scrub_rides(user)
    _scrub_stays(user=user, now=now)
    _scrub_assistant_chats(user)
    _scrub_driving_licences(user)
    _scrub_shared_trips(user)

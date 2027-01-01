"""Who hears about a ride, and when (brief §5.7).

Each function records a notification intent inside the caller's transaction, so a notice exists
exactly when the change it describes committed; the platform's delivery sweep sends it. Every
intent has an idempotency key built from the event, so a repeated or retried step never notifies
twice. Contexts hold names, amounts and ids only: never an address, a position or a start code.
"""

from typing import Any
from uuid import UUID

from django.utils import timezone

from apps.identity.models import User
from apps.mobile import offer_cards
from apps.notifications.models import NotificationIntent
from apps.notifications.services import request_notification
from apps.rides.fares import rental_included_km
from apps.rides.models import ParcelDetails, Ride, RideKind, RideOffer, RideSosEvent, VehicleType

__all__ = [
    "captain_arrived",
    "captain_assigned",
    "captain_cancelled",
    "duty_ended_for_fee",
    "new_offer",
    "no_captain_found",
    "parcel_delivered",
    "parcel_item_not_allowed",
    "parcel_picked_up",
    "parcel_returned",
    "parcel_returning",
    "ride_cancelled",
    "sos_raised",
]

_PUSH = NotificationIntent.Channel.PUSH
_CUSTOMER = NotificationIntent.Audience.CUSTOMER
_PARTNER = NotificationIntent.Audience.PARTNER
_OPERATIONS = NotificationIntent.Audience.OPERATIONS


def _rupees(paise: int) -> str:
    return f"₹{paise // 100}"


def _code(ride: Ride, ride_code: str, parcel_code: str) -> str:
    """A Pick up & Drop parcel gets its own wording for the steps it shares with rides."""
    return parcel_code if ride.kind == RideKind.PARCEL else ride_code


def _send(
    *,
    recipient_id: Any,
    audience: str,
    template_code: str,
    key: str,
    context: dict[str, Any],
    channel: str = _PUSH,
) -> None:
    request_notification(
        recipient_id=recipient_id,
        purpose=f"rides.{template_code}",
        channel=channel,
        audience=audience,
        template_code=template_code,
        context=context,
        idempotency_key=f"rides:{template_code}:{key}",
    )


def _km(metres: int) -> str:
    return f"{metres / 1000:.1f}"


def new_offer(offer: RideOffer, ride: Ride) -> None:
    """The captain's alert: wakes a phone that is in the background or locked."""
    context: dict[str, Any] = {
        "ride_id": str(ride.id),
        "offer_id": str(offer.id),
        "amount": _rupees(ride.fare_paise),
        "pickup_distance_m": offer.pickup_distance_m,
        "pickup_km": _km(offer.pickup_distance_m),
        "trip_km": _km(ride.quote.distance_m),
        "expires_at": offer.expires_at.isoformat(),
    }
    offer_cards.attach_card(context, _offer_card(offer, ride))
    _send(
        recipient_id=offer.captain.user_id,
        audience=_PARTNER,
        template_code=_code(ride, "rides_offer_new", "parcel_offer_new"),
        # The offer row is reused when a ride searches again, so the time makes each offer unique.
        key=f"{offer.id}:{offer.offered_at.timestamp()}",
        context=context,
    )


def _offer_card(offer: RideOffer, ride: Ride) -> dict[str, Any]:
    """The card the captain's phone draws (partner app 1.5.3): what the offer screen shows."""
    parcel = ride.parcel if ride.kind == RideKind.PARCEL else None
    return offer_cards.ride_card(
        kind=str(ride.kind),
        vehicle=VehicleType(ride.vehicle_type).label,
        fare_paise=ride.fare_paise,
        pickup_distance_m=offer.pickup_distance_m,
        trip_distance_m=ride.quote.distance_m,
        trip_duration_s=ride.quote.duration_s,
        now=timezone.now(),
        collect_at=(
            ("PICKUP" if parcel.payer == ParcelDetails.Payer.SENDER else "DROP") if parcel else ""
        ),
        pickup_meet=parcel.pickup_meet_at if parcel else "",
        drop_meet=parcel.drop_meet_at if parcel else "",
        rental_hours=ride.rental_hours,
        rental_km=rental_included_km(ride.rental_hours) if ride.rental_hours else None,
        pickup_at=ride.pickup_at,
        round_trip=ride.round_trip,
        return_at=ride.return_at,
    )


def captain_assigned(ride: Ride) -> None:
    captain = ride.captain
    if captain is None:
        return
    _send(
        recipient_id=ride.rider_id,
        audience=_CUSTOMER,
        template_code=_code(ride, "rides_captain_assigned", "parcel_captain_assigned"),
        key=f"{ride.id}:{ride.captain_assigned_at}",
        context={
            "ride_id": str(ride.id),
            "partner_name": captain.display_name,
        },
    )


def captain_arrived(ride: Ride) -> None:
    if ride.captain is None:
        return
    _send(
        recipient_id=ride.rider_id,
        audience=_CUSTOMER,
        template_code=_code(ride, "rides_captain_arrived", "parcel_captain_arrived"),
        key=f"{ride.id}:{ride.captain_arrived_at}",
        context={"ride_id": str(ride.id), "partner_name": ride.captain.display_name},
    )


def no_captain_found(ride: Ride) -> None:
    _send(
        recipient_id=ride.rider_id,
        audience=_CUSTOMER,
        template_code=_code(ride, "rides_no_captain_found", "parcel_no_captain_found"),
        key=str(ride.id),
        context={"ride_id": str(ride.id)},
    )


def _tell_booker(ride: Ride, template_code: str, *, with_captain: bool = False) -> None:
    """One notice to the person who booked, once per parcel and event."""
    context = {"ride_id": str(ride.id)}
    if with_captain and ride.captain is not None:
        context["partner_name"] = ride.captain.display_name
    _send(
        recipient_id=ride.rider_id,
        audience=_CUSTOMER,
        template_code=template_code,
        key=str(ride.id),
        context=context,
    )


def parcel_picked_up(ride: Ride) -> None:
    _tell_booker(ride, "parcel_picked_up", with_captain=True)


def parcel_delivered(ride: Ride) -> None:
    _tell_booker(ride, "parcel_delivered")


def parcel_returning(ride: Ride) -> None:
    _tell_booker(ride, "parcel_returning", with_captain=True)


def parcel_returned(ride: Ride) -> None:
    _tell_booker(ride, "parcel_returned")


def parcel_item_not_allowed(ride: Ride) -> None:
    _tell_booker(ride, "parcel_item_not_allowed")


def captain_cancelled(ride: Ride, at: Any) -> None:
    """The rider hears that another captain is being found."""
    _send(
        recipient_id=ride.rider_id,
        audience=_CUSTOMER,
        template_code="rides_finding_another_captain",
        key=f"{ride.id}:{at}",
        context={"ride_id": str(ride.id)},
    )


def ride_cancelled(ride: Ride, *, captain_user_id: UUID | None) -> None:
    """Tell the side that did not cancel. A rider who cancels needs no push about it; Operations
    cancelling tells both."""
    by_operations = ride.cancelled_by == "OPERATIONS"
    context = {"ride_id": str(ride.id)}
    if captain_user_id is not None:
        _send(
            recipient_id=captain_user_id,
            audience=_PARTNER,
            template_code="rides_cancelled_captain",
            key=f"{ride.id}:captain",
            context=context,
        )
    if by_operations:
        _send(
            recipient_id=ride.rider_id,
            audience=_CUSTOMER,
            template_code="rides_cancelled_by_operations",
            key=f"{ride.id}:rider",
            context=context,
        )


def duty_ended_for_fee(*, session_id: UUID, captain_user_id: Any) -> None:
    """The captain was waiting for rides and a daily fee took them off duty."""
    _send(
        recipient_id=captain_user_id,
        audience=_PARTNER,
        template_code="rides_duty_ended_fee",
        key=str(session_id),
        context={"duty_session_id": str(session_id)},
    )


def sos_raised(sos: RideSosEvent, *, raised_by_kind: str) -> None:
    """Every Operations user, at once, in their console feed."""
    recipients = (
        User.objects.filter(
            userrole__role__code="operations", userrole__revoked_at__isnull=True, is_active=True
        )
        .distinct()
        .values_list("id", flat=True)
    )
    for recipient_id in recipients:
        _send(
            recipient_id=recipient_id,
            audience=_OPERATIONS,
            channel=NotificationIntent.Channel.IN_APP,
            template_code="rides_sos_raised",
            key=f"{sos.id}:{recipient_id}",
            context={
                "sos_id": str(sos.id),
                "ride_id": str(sos.ride_id),
                "raised_by": raised_by_kind,
            },
        )

"""While the vehicle is out: more days, running late, and help on the road.

An extension is asked for, agreed by the partner, then paid for. Agreeing holds the days; only
the payment moves the return time. A case (breakdown, accident, not returned) goes to the partner
and to Operations at once.

Every action locks what it changes and checks where it stands, so a double tap or a retry never
does anything twice.
"""

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any, Final
from uuid import UUID

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.commerce.models import PaymentAttempt
from apps.commerce.services import _request_automatic_refund, initiate_standalone_payment_attempt
from apps.rental.models import (
    AssetReservation,
    RentalAsset,
    RentalBooking,
    RentalPickupClosedDate,
    RentalPickupDay,
)
from apps.rental.services import (
    RentalStateError,
    _customer_name,
    _notify_customer,
    _notify_operations,
    _notify_owner,
    _rupees,
    rental_platform_fee_paise,
)
from apps.rental.vehicles import returns
from apps.rental.vehicles.availability import HOLDING, MAX_RENTAL_DAYS, booking_gap
from apps.rental.vehicles.bookings import vehicle_bookings
from apps.rental.vehicles.conditions import arrived_photos
from apps.rental.vehicles.licences import require_licence
from apps.rental.vehicles.models import (
    ConditionPhoto,
    RentalExtension,
    RentalIncident,
    RentalIncidentEntry,
    VehicleBlock,
    VehicleBooking,
)
from apps.rental.vehicles.papers import papers_are_valid

logger = logging.getLogger(__name__)

_Status = RentalBooking.Status
_Extension = RentalExtension.Status
_Incident = RentalIncident.Status
_Kind = RentalIncident.Kind

PURPOSE: Final = "rental.booking.on_road"
#: How long the partner has to answer, and then the customer to pay.
EXTENSION_WINDOW: Final = timedelta(hours=2)
CUSTOMER_KINDS: Final = (
    _Kind.ACCIDENT.value,
    _Kind.BREAKDOWN.value,
    _Kind.TYRE_BATTERY.value,
    _Kind.LOST_KEY.value,
)
#: The order Operations sees them in: what can hurt somebody first.
URGENCY: Final = (
    _Kind.ACCIDENT.value,
    _Kind.BREAKDOWN.value,
    _Kind.NOT_RETURNED.value,
    _Kind.TYRE_BATTERY.value,
    _Kind.LOST_KEY.value,
)
MAX_REPORT_PHOTOS: Final = 4
_OPEN_CASES = (_Incident.OPEN, _Incident.TAKEN)
_OPEN_ATTEMPTS = (
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.AUTHORIZED,
)


def _locked(booking_id: UUID) -> RentalBooking:
    return vehicle_bookings().select_for_update(of=("self",)).get(pk=booking_id)


def _locked_with_asset(booking: RentalBooking) -> RentalBooking:
    """The asset first, as booking does, so nobody can take the days while we look."""
    RentalAsset.objects.select_for_update().get(pk=booking.asset_id)
    return _locked(booking.pk)


def require_out(booking: RentalBooking) -> None:
    if booking.status != _Status.HANDOVER:
        raise RentalStateError("This vehicle is not out on rent.", code="road_not_on_rent")


def _require_extendable(booking: RentalBooking) -> None:
    require_out(booking)
    if booking.vehicle_rental.return_reported_at is not None:
        raise RentalStateError(
            "This vehicle has been returned, so it can't be extended.", code="extension_returned"
        )


# Extensions -----------------------------------------------------------------------------------


def next_booking_at(booking: RentalBooking) -> datetime | None:
    """When the next customer's time starts. Says nothing about who."""
    return (
        AssetReservation.objects.filter(
            asset_id=booking.asset_id,
            status__in=HOLDING,
            starts_at__gt=booking.vehicle_rental.starts_at,
        )
        .exclude(pk=booking.reservation_id)
        .order_by("starts_at")
        .values_list("starts_at", flat=True)
        .first()
    )


def _require_free(booking: RentalBooking, days: int) -> datetime:
    """The new return time, or the reason these days can't be had."""
    rental = booking.vehicle_rental
    if not 1 <= days <= MAX_RENTAL_DAYS - rental.days:
        raise RentalStateError(
            f"A rental can be {MAX_RENTAL_DAYS} days at most.", code="extension_too_long"
        )
    ends_at = rental.ends_at + timedelta(days=days)
    if ends_at <= timezone.now():
        raise RentalStateError("That return time has passed. Add more days.", code="extension_past")
    current, new = timezone.localtime(rental.ends_at), timezone.localtime(ends_at)
    gap = booking_gap()
    taken = (
        AssetReservation.objects.filter(asset_id=booking.asset_id, status__in=HOLDING)
        .exclude(pk=booking.reservation_id)
        .filter(
            Q(starts_at__lt=ends_at + gap, ends_at__gt=rental.starts_at)
            | Q(starts_at__isnull=True, start_date__lte=new.date(), end_date__gte=current.date())
        )
    )
    blocked = VehicleBlock.objects.filter(
        vehicle_id=booking.asset_id, day__gt=current.date(), day__lte=new.date()
    )
    if taken.exists() or blocked.exists():
        raise RentalStateError(
            "This vehicle is booked next, so it can't be extended that far.",
            code="extension_booked_next",
        )
    partner_id = booking.asset.partner_id
    open_then = RentalPickupDay.objects.filter(
        partner_id=partner_id,
        weekday=new.weekday(),
        opens_at__lte=new.time(),
        closes_at__gte=new.time(),
    )
    closed = RentalPickupClosedDate.objects.filter(partner_id=partner_id, date=new.date())
    if closed.exists() or not open_then.exists():
        raise RentalStateError(
            "The partner is closed at that return time.", code="extension_partner_closed"
        )
    vehicle = booking.asset.vehicle
    if not papers_are_valid(vehicle.papers.all(), new.date()):
        raise RentalStateError(
            "A paper for this vehicle expires before then.", code="extension_papers_expire"
        )
    try:
        require_licence(
            customer=booking.customer,
            vehicle=vehicle,
            starts_at=rental.starts_at,
            days=rental.days + days,
        )
    except RentalStateError as exc:
        raise RentalStateError(
            "Your licence doesn't last until that return date.", code=exc.code
        ) from exc
    return ends_at


def _price(booking: RentalBooking, days: int) -> tuple[int, int]:
    """Rent and platform fee at the rates this rental was booked at."""
    rent = booking.vehicle_rental.daily_rate_paise * days
    return rent, rental_platform_fee_paise(rent, booking.platform_fee_percent)


def quote_extension(*, booking: RentalBooking, days: int) -> dict[str, Any]:
    _require_extendable(booking)
    ends_at = _require_free(booking, days)
    rent, fee = _price(booking, days)
    return {
        "days": days,
        "ends_at": ends_at,
        "rent_paise": rent,
        "fee_paise": fee,
        "total_paise": rent + fee,
    }


@transaction.atomic
def request_extension(*, booking: RentalBooking, days: int) -> None:
    booking = _locked_with_asset(booking)
    _require_extendable(booking)
    open_one = RentalExtension.objects.filter(
        rental_id=booking.pk, status__in=RentalExtension.OPEN
    ).first()
    if open_one is not None:
        if open_one.days == days:
            return  # A double tap, or a retry.
        raise RentalStateError(
            "You already have an extension waiting.", code="extension_already_open"
        )
    ends_at = _require_free(booking, days)
    rent, fee = _price(booking, days)
    extension = RentalExtension.objects.create(
        rental=booking.vehicle_rental,
        days=days,
        ends_at=ends_at,
        rent_paise=rent,
        fee_paise=fee,
        expires_at=timezone.now() + EXTENSION_WINDOW,
    )
    _notify_owner(
        booking,
        "rental_vehicle_extension_requested",
        f"rental-extension:{extension.pk}:requested",
        purpose=PURPOSE,
        customer_name=_customer_name(booking.customer),
    )


@transaction.atomic
def answer_extension(
    *, booking: RentalBooking, partner: Any, extension_id: UUID, approve: bool
) -> None:
    returns._owned(booking, partner)
    booking = _locked_with_asset(booking)
    extension = RentalExtension.objects.filter(pk=extension_id, rental_id=booking.pk).first()
    if extension is None:
        raise RentalStateError("This request no longer exists.", code="extension_not_found")
    wanted = _Extension.APPROVED if approve else _Extension.DECLINED
    if extension.status == wanted:
        return
    if extension.status != _Extension.REQUESTED or extension.expires_at <= timezone.now():
        raise RentalStateError("This request is closed.", code="extension_closed")
    now = timezone.now()
    extension.status, extension.answered_at = wanted, now
    if approve:
        _require_extendable(booking)
        ends_at = _require_free(booking, extension.days)
        extension.expires_at = now + EXTENSION_WINDOW
        AssetReservation.objects.filter(pk=booking.reservation_id).update(
            ends_at=ends_at, end_date=timezone.localdate(ends_at), updated_at=now
        )
    extension.save(update_fields=("status", "answered_at", "expires_at"))
    _notify_customer(
        booking,
        f"rental_vehicle_extension_{'approved' if approve else 'declined'}",
        f"rental-extension:{extension.pk}:{wanted}",
        purpose=PURPOSE,
        amount_asked=_rupees(extension.total_paise),
    )


@transaction.atomic
def pay_extension(*, booking_id: UUID) -> PaymentAttempt:
    """The payment for the agreed days: the one already open, or a new one."""
    booking = _locked(booking_id)
    _require_extendable(booking)
    extension = RentalExtension.objects.filter(
        rental_id=booking.pk, status=_Extension.APPROVED
    ).first()
    if extension is None or extension.expires_at <= timezone.now():
        raise RentalStateError("There is no extension to pay for.", code="extension_closed")
    if extension.payment_attempt_id is not None:
        current = PaymentAttempt.objects.get(pk=extension.payment_attempt_id)
        if current.status in _OPEN_ATTEMPTS:
            return current
    extension.tries += 1
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.A7_RENTAL_EXTENSION,
        amount_paise=extension.total_paise,
        idempotency_key=f"a7-extension:{extension.pk}:{extension.tries}",
        expires_at=extension.expires_at,
        customer=booking.customer,
    )
    extension.payment_attempt = attempt
    extension.save(update_fields=("tries", "payment_attempt"))
    return attempt


@transaction.atomic
def complete_extension_payment(*, payment_attempt_id: UUID) -> bool:
    """The money arrived, so the return time moves. Money that arrives too late goes back.

    Always True: money it cannot use is sent back here, with its own reason.
    """
    attempt = PaymentAttempt.objects.get(pk=payment_attempt_id)
    extension_id = UUID(attempt.idempotency_key.split(":")[1])
    booking = _locked(RentalExtension.objects.get(pk=extension_id).rental_id)
    extension = RentalExtension.objects.get(pk=extension_id)
    if extension.status == _Extension.PAID:
        if extension.payment_attempt_id != attempt.pk:
            _request_automatic_refund(attempt=attempt, reason_code="rental_extension_paid_twice")
        return True
    if extension.status != _Extension.APPROVED or booking.status != _Status.HANDOVER:
        _request_automatic_refund(attempt=attempt, reason_code="rental_extension_too_late")
        return True
    now = timezone.now()
    extension.status, extension.paid_at, extension.payment_attempt = _Extension.PAID, now, attempt
    extension.save(update_fields=("status", "paid_at", "payment_attempt"))
    rental = booking.vehicle_rental
    VehicleBooking.objects.filter(pk=booking.pk).update(
        ends_at=extension.ends_at, days=rental.days + extension.days
    )
    # The partner's earning is written from the rent at return, so the extra rent is in it.
    booking.price_paise += extension.rent_paise
    booking.platform_fee_paise += extension.fee_paise
    booking.end_date = timezone.localdate(extension.ends_at)
    booking.save(update_fields=("price_paise", "platform_fee_paise", "end_date", "updated_at"))
    for notify, side in ((_notify_owner, "owner"), (_notify_customer, "customer")):
        notify(
            booking,
            "rental_vehicle_extension_paid",
            f"rental-extension:{extension.pk}:paid:{side}",
            purpose=PURPOSE,
            amount_asked=_rupees(extension.total_paise),
        )
    return True


def lapse_extensions() -> int:
    """Close requests nobody answered and agreed days nobody paid for."""
    due = RentalExtension.objects.filter(
        status__in=RentalExtension.OPEN, expires_at__lte=timezone.now()
    ).values_list("pk", "rental_id")
    done = 0
    for extension_id, booking_id in list(due):
        try:
            done += _lapse(extension_id, booking_id)
        except Exception:
            logger.exception(
                "Could not lapse a vehicle extension", extra={"booking_id": str(booking_id)}
            )
    return done


@transaction.atomic
def _lapse(extension_id: UUID, booking_id: UUID) -> int:
    booking = _locked(booking_id)
    lapsed = RentalExtension.objects.filter(
        pk=extension_id, status__in=RentalExtension.OPEN, expires_at__lte=timezone.now()
    ).update(status=_Extension.EXPIRED)
    if not lapsed:
        return 0
    returns.release_extension_hold(booking)
    _notify_customer(
        booking,
        "rental_vehicle_extension_expired",
        f"rental-extension:{extension_id}:expired",
        purpose=PURPOSE,
    )
    return 1


# Cases ----------------------------------------------------------------------------------------


def _log(incident: RentalIncident, text: str, author: Any = None) -> None:
    RentalIncidentEntry.objects.create(incident=incident, text=text, author=author)


def require_can_report(booking: RentalBooking) -> None:
    require_out(booking)


def report_incident(
    *,
    booking: RentalBooking,
    kind: str,
    description: str,
    report_number: str = "",
    place: str = "",
    latitude: Any = None,
    longitude: Any = None,
    photo_ids: Sequence[UUID] = (),
) -> None:
    """The customer's call for help. Partner and Operations are told at once."""
    require_out(booking)
    if kind not in CUSTOMER_KINDS or not description.strip():
        raise RentalStateError("Describe the problem.", code="incident_description_required")
    if len(set(photo_ids)) > MAX_REPORT_PHOTOS:
        raise RentalStateError(
            f"Add up to {MAX_REPORT_PHOTOS} photos.", code="condition_too_many_photos"
        )
    photos = arrived_photos(
        rental=booking.vehicle_rental,
        taken_by=ConditionPhoto.TakenBy.CUSTOMER,
        photo_ids=photo_ids,
    )
    with transaction.atomic():
        booking = _locked(booking.pk)
        require_out(booking)
        if RentalIncident.objects.filter(
            rental_id=booking.pk, kind=kind, status__in=_OPEN_CASES
        ).exists():
            return  # A double tap, or a second report of the same thing.
        incident = RentalIncident.objects.create(
            rental=booking.vehicle_rental,
            kind=kind,
            description=description.strip(),
            report_number=report_number.strip(),
            place=place.strip(),
            latitude=latitude,
            longitude=longitude,
        )
        incident.photos.set(photos)
        _log(incident, "Customer sent the report.")
        _tell_of_case(booking, incident)


def _tell_of_case(booking: RentalBooking, incident: RentalIncident) -> None:
    key = f"rental-incident:{incident.pk}"
    label = _Kind(incident.kind).label
    _notify_owner(
        booking,
        "rental_vehicle_incident_reported",
        f"{key}:owner",
        purpose=PURPOSE,
        incident_kind=label,
        customer_name=_customer_name(booking.customer),
    )
    _notify_operations(
        booking,
        "rental_vehicle_incident_ops",
        f"{key}:operations",
        purpose=PURPOSE,
        incident_kind=label,
    )


def overdue(rental: VehicleBooking) -> bool:
    """Past the free time and not called back."""
    return (
        rental.return_reported_at is None and returns.late_of(rental, timezone.now())["hours"] > 0
    )


@transaction.atomic
def report_not_returned(*, booking: RentalBooking, partner: Any) -> None:
    """The partner raises a late vehicle with Operations."""
    returns._owned(booking, partner)
    booking = _locked(booking.pk)
    require_out(booking)
    if RentalIncident.objects.filter(
        rental_id=booking.pk, kind=_Kind.NOT_RETURNED, status__in=_OPEN_CASES
    ).exists():
        return
    if not overdue(booking.vehicle_rental):
        raise RentalStateError("This vehicle is not late yet.", code="incident_not_late")
    incident = RentalIncident.objects.create(
        rental=booking.vehicle_rental,
        kind=_Kind.NOT_RETURNED,
        description="The partner reported that the vehicle has not been returned.",
    )
    _log(incident, "Partner alerted Operations.", partner.user)
    _notify_operations(
        booking,
        "rental_vehicle_incident_ops",
        f"rental-incident:{incident.pk}:operations",
        purpose=PURPOSE,
        incident_kind=_Kind.NOT_RETURNED.label,
    )
    _notify_customer(
        booking,
        "rental_vehicle_overdue",
        f"rental-incident:{incident.pk}:customer",
        purpose=PURPOSE,
    )


def _case(booking_id: UUID, incident_id: UUID) -> RentalIncident:
    incident = RentalIncident.objects.filter(pk=incident_id, rental_id=booking_id).first()
    if incident is None:
        raise RentalStateError("This report no longer exists.", code="incident_not_found")
    return incident


@transaction.atomic
def partner_helping(*, booking: RentalBooking, partner: Any, incident_id: UUID) -> None:
    returns._owned(booking, partner)
    booking = _locked(booking.pk)
    incident = _case(booking.pk, incident_id)
    if incident.partner_helping_at is not None or incident.status == _Incident.RESOLVED:
        return
    incident.partner_helping_at = timezone.now()
    incident.save(update_fields=("partner_helping_at",))
    _log(incident, "Partner is arranging help.", partner.user)
    _notify_customer(
        booking,
        "rental_vehicle_help_coming",
        f"rental-incident:{incident.pk}:help",
        purpose=PURPOSE,
        partner_name=booking.asset.partner.display_name,
    )


# Operations -----------------------------------------------------------------------------------


def _locked_case(incident_id: UUID) -> RentalIncident:
    incident = RentalIncident.objects.select_for_update().filter(pk=incident_id).first()
    if incident is None:
        raise RentalStateError("This report no longer exists.", code="incident_not_found")
    if incident.status == _Incident.RESOLVED:
        raise RentalStateError("This case is already resolved.", code="incident_resolved")
    return incident


@transaction.atomic
def take_case(*, incident_id: UUID, actor: Any) -> None:
    incident = _locked_case(incident_id)
    if incident.owner_id == actor.pk:
        return
    if incident.owner_id is not None:
        raise RentalStateError("Somebody else has this case.", code="incident_taken")
    incident.owner, incident.status = actor, _Incident.TAKEN
    incident.save(update_fields=("owner", "status"))
    _log(incident, "Operations took the case.", actor)


@transaction.atomic
def add_note(*, incident_id: UUID, text: str, actor: Any) -> None:
    _log(_locked_case(incident_id), text.strip(), actor)


@transaction.atomic
def resolve_case(*, incident_id: UUID, resolution: str, note: str, actor: Any) -> None:
    incident = _locked_case(incident_id)
    incident.status = _Incident.RESOLVED
    incident.resolution = resolution
    incident.closing_note = note.strip()
    incident.owner = incident.owner or actor
    incident.resolved_at = timezone.now()
    incident.save(update_fields=("status", "resolution", "closing_note", "owner", "resolved_at"))
    _log(incident, f"Resolved: {RentalIncident.Resolution(resolution).label}.", actor)
    booking = vehicle_bookings().get(pk=incident.rental_id)
    _notify_customer(
        booking,
        "rental_vehicle_incident_resolved",
        f"rental-incident:{incident.pk}:resolved",
        purpose=PURPOSE,
        incident_kind=_Kind(incident.kind).label,
    )

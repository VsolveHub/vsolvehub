"""Booking a vehicle: choosing the times under a lock, paying, delivery answers and lists.

A vehicle rental is an ordinary `RentalBooking` with a `VehicleBooking` beside it. Payment,
refunds and the delivery price go through `apps.rental.services` and `apps.rental.transport`,
which hand a vehicle back to `before_payment`, `require_still_free` and `record_cancellation`.
"""

import secrets
from datetime import datetime
from typing import Any, Final
from uuid import UUID

from django.db import transaction
from django.db.models import Q, QuerySet
from django.db.models.functions import Now
from django.utils import timezone

from apps.commerce.services.customer_payments import NO_FUNDING, FundingRequest
from apps.loyalty import exceptions as loyalty_exceptions
from apps.rental import transport
from apps.rental.models import (
    AssetReservation,
    RentalAsset,
    RentalBooking,
    RentalBookingLine,
    RentalDeposit,
    RentalTransportRequest,
)
from apps.rental.services import (
    RentalStateError,
    current_platform_fee_percent,
    initiate_rental_booking_payment,
    rental_platform_fee_paise,
)
from apps.rental.vehicles.availability import (
    HOLDING,
    RentalPeriod,
    booking_gap,
    free_for,
    rental_period,
)
from apps.rental.vehicles.browse import visible_vehicles
from apps.rental.vehicles.licences import require_licence
from apps.rental.vehicles.models import RentalVehicle, VehicleBooking
from apps.rental.vehicles.papers import papers_are_valid
from apps.rental.vehicles.rules import rules_in_force

_Status = RentalBooking.Status
_Mode = RentalBooking.Mode
_Transport = RentalTransportRequest.Status

PAID_STATUSES: Final = (_Status.CONFIRMED, _Status.HANDOVER, _Status.RETURNED, _Status.DISPUTED)
REFERENCE_PREFIX: Final = "VR"
_REFERENCE_DIGITS: Final = 8


def reference_of(booking_id: UUID) -> str:
    """The short number people read out: "VR1A2B3C4D"."""
    return f"{REFERENCE_PREFIX}{booking_id.hex[:_REFERENCE_DIGITS].upper()}"


def id_start_from_reference(text: str) -> str | None:
    """How the ids of a booking number begin, or None when the text is not one."""
    digits = text.strip().lstrip("#").upper().removeprefix(REFERENCE_PREFIX)
    if len(digits) != _REFERENCE_DIGITS or not set(digits) <= set("0123456789ABCDEF"):
        return None
    return digits.lower()


# Booking --------------------------------------------------------------------------------------


def _unavailable() -> RentalStateError:
    return RentalStateError(
        "This vehicle is no longer free at these times.", code="vehicle_unavailable"
    )


def _own_booking(
    *, customer: Any, asset: RentalAsset, period: RentalPeriod, mode: str
) -> RentalBooking | None:
    """The customer's booking already holding these times, when it is this same one.

    A double tap, or coming back after a payment that did not finish, must continue the first
    booking: their own hold would otherwise tell them that somebody else took the vehicle.
    """
    gap = booking_gap()
    mine = (
        RentalBooking.objects.filter(
            customer=customer,
            asset=asset,
            reservation__status__in=HOLDING,
            status__in=(
                _Status.AWAITING_TRANSPORT_QUOTE,
                _Status.PENDING_PAYMENT,
                _Status.CONFIRMED,
            ),
            vehicle_rental__starts_at__lt=period.ends_at + gap,
            vehicle_rental__ends_at__gt=period.starts_at - gap,
        )
        .select_related("vehicle_rental", "deposit__payment_attempt")
        .first()
    )
    if mine is None:
        return None
    rental = mine.vehicle_rental
    same = (rental.starts_at, rental.days, mine.pickup_or_delivery_mode) == (
        period.starts_at,
        period.days,
        mode,
    )
    if not same:
        raise RentalStateError(
            "You already have a booking for this vehicle at these times. Open it in My rentals.",
            code="vehicle_already_yours",
        )
    attempt = mine.deposit.payment_attempt
    if (
        mine.status == _Status.PENDING_PAYMENT
        and attempt is not None
        and attempt.expires_at is not None
        and attempt.expires_at <= timezone.now()
    ):
        raise RentalStateError(
            "Your last payment is still closing. Try again in a minute.",
            code="payment_still_closing",
        )
    return mine


def _bookable_vehicle(vehicle_id: UUID, period: RentalPeriod, *, delivery: bool) -> RentalVehicle:
    vehicle = visible_vehicles().filter(pk=vehicle_id).first()
    if vehicle is None:
        raise RentalStateError("This vehicle is no longer listed.", code="vehicle_not_listed")
    if not free_for(visible_vehicles().filter(pk=vehicle_id), period).exists():
        raise _unavailable()
    if delivery and not vehicle.asset.delivery_available:
        raise RentalStateError(
            "Delivery isn't offered for this vehicle.", code="delivery_not_offered"
        )
    if delivery and timezone.localdate(period.starts_at) <= timezone.localdate():
        raise RentalStateError(
            "Delivery needs at least one day's notice.", code="delivery_too_soon"
        )
    return vehicle


def _write_booking(
    *,
    customer: Any,
    vehicle: RentalVehicle,
    period: RentalPeriod,
    mode: str,
    address: dict[str, str],
) -> RentalBooking:
    rules = rules_in_force()
    if rules is None:
        raise RentalStateError(
            "Vehicles can't be booked right now. Try again later.", code="self_drive_rules_missing"
        )
    asset = vehicle.asset
    delivery = mode == _Mode.DELIVERY
    first_day = timezone.localdate(period.starts_at)
    last_day = timezone.localdate(period.ends_at)
    reservation = AssetReservation.objects.create(
        asset=asset,
        status=(
            AssetReservation.Status.TENTATIVE if delivery else AssetReservation.Status.CONFIRMED
        ),
        start_date=first_day,
        end_date=last_day,
        starts_at=period.starts_at,
        ends_at=period.ends_at,
    )
    deposit = RentalDeposit.objects.create(
        amount_paise=asset.deposit_paise,
        status=(
            RentalDeposit.Status.REQUESTED if asset.deposit_paise else RentalDeposit.Status.HELD
        ),
    )
    rent = asset.daily_rate_paise * period.days
    fee_percent = current_platform_fee_percent()
    booking = RentalBooking.objects.create(
        customer=customer,
        asset=asset,
        reservation=reservation,
        deposit=deposit,
        status=_Status.AWAITING_TRANSPORT_QUOTE if delivery else _Status.PENDING_PAYMENT,
        start_date=first_day,
        end_date=last_day,
        price_paise=rent,
        platform_fee_percent=fee_percent,
        platform_fee_paise=rental_platform_fee_paise(rent, fee_percent),
        pickup_or_delivery_mode=mode,
        delivery_address=address,
        handover_pin_hash=f"{secrets.randbelow(10000):04d}",
    )
    RentalBookingLine.objects.create(
        booking=booking,
        asset=asset,
        quantity=1,
        unit_price_paise=asset.daily_rate_paise,
        deposit_paise=asset.deposit_paise,
    )
    VehicleBooking.objects.create(
        booking=booking,
        starts_at=period.starts_at,
        ends_at=period.ends_at,
        days=period.days,
        rules=rules,
        daily_rate_paise=asset.daily_rate_paise,
        km_limit_per_day=vehicle.km_limit_per_day,
        extra_km_paise=vehicle.extra_km_paise,
        late_fee_per_hour_paise=vehicle.late_fee_per_hour_paise,
    )
    return booking


@transaction.atomic
def book_vehicle(
    *,
    customer: Any,
    vehicle_id: UUID,
    starts_at: datetime,
    days: int,
    mode: str,
    terms_accepted: bool = False,
    delivery_address: dict[str, Any] | None = None,
    delivery_note: str = "",
    funding: FundingRequest = NO_FUNDING,
) -> RentalBooking:
    """Book for collection and start its payment, or ask the partner for a delivery price.

    Every booking and every calendar change of a vehicle locks its asset row first, so of two
    people asking for the same times the second sees the first one's hold and is refused.
    """
    require_no_balance(customer.pk)
    period = rental_period(starts_at, days)
    delivery = mode == _Mode.DELIVERY
    if delivery and (funding.coupon_code or funding.coin_burn_amount):
        raise loyalty_exceptions.funding_refused(
            "Apply your coupon or V Coins when you accept the delivery price."
        )
    address = transport.clean_delivery_address(delivery_address or {}) if delivery else {}
    asset = RentalAsset.objects.select_for_update().get(pk=vehicle_id, vehicle__isnull=False)
    if own := _own_booking(customer=customer, asset=asset, period=period, mode=mode):
        return own
    vehicle = _bookable_vehicle(vehicle_id, period, delivery=delivery)
    booking = _write_booking(
        customer=customer, vehicle=vehicle, period=period, mode=mode, address=address
    )
    if delivery:
        transport.open_transport_request(booking=booking, customer_note=delivery_note)
    else:
        _accept_terms(booking, terms_accepted)
        initiate_rental_booking_payment(booking=booking, funding=funding)
    return booking


def _accept_terms(booking: RentalBooking, accepted: bool) -> None:
    if not accepted:
        raise RentalStateError("Accept the rental terms to continue.", code="terms_required")
    VehicleBooking.objects.filter(pk=booking.pk).update(terms_accepted_at=timezone.now())


# Called by the shared rental code, for vehicles only ------------------------------------------


def require_no_balance(customer_id: Any) -> None:
    """Charges above an earlier deposit are paid before the next vehicle."""
    if VehicleBooking.objects.filter(
        booking__customer_id=customer_id, balance_paise__gt=0, balance_paid_at__isnull=True
    ).exists():
        raise RentalStateError(
            "Pay the balance on your earlier rental to book again.", code="vehicle_balance_due"
        )


def before_payment(booking: RentalBooking) -> None:
    """The last gate before any money is asked for, whichever way the customer came."""
    require_no_balance(booking.customer_id)
    rental = VehicleBooking.objects.select_for_update().get(pk=booking.pk)
    if rental.terms_accepted_at is None:
        # Only an app from before self-drive can get here.
        raise RentalStateError("Update the app to pay for this vehicle.", code="terms_required")
    if rental.starts_at <= timezone.now():
        raise RentalStateError(
            "This time has passed. Choose a later time.", code="rental_time_passed"
        )
    vehicle = booking.asset.vehicle
    if not papers_are_valid(vehicle.papers.all(), timezone.localdate(rental.ends_at)):
        raise RentalStateError(
            "A paper for this vehicle has expired. You haven't been charged. Choose another.",
            code="vehicle_papers_expired",
        )
    rental.licence = require_licence(
        customer=booking.customer,
        vehicle=vehicle,
        starts_at=rental.starts_at,
        days=rental.days,
    )
    rental.save(update_fields=("licence",))


def require_still_free(booking: RentalBooking) -> None:
    """A delivery that ended let its times go. Take them again only if nobody else has.

    The caller holds the lock on the asset row.
    """
    rental = booking.vehicle_rental
    period = RentalPeriod(starts_at=rental.starts_at, days=rental.days)
    if not free_for(visible_vehicles().filter(pk=booking.asset_id), period).exists():
        raise _unavailable()


def record_cancellation(booking: RentalBooking, *, by: str, reason: str) -> None:
    """Who cancelled, and why, for both sides' screens and Operations. `by` is a role."""
    VehicleBooking.objects.filter(pk=booking.pk).update(
        cancelled_by=by.upper(), cancel_reason=reason.strip()[:240]
    )


# Answering a delivery price -------------------------------------------------------------------


@transaction.atomic
def answer_delivery(
    *,
    booking: RentalBooking,
    customer: Any,
    action: str,
    note: str = "",
    terms_accepted: bool = False,
    funding: FundingRequest = NO_FUNDING,
) -> None:
    """`reject` the price, or pay: `accept` it, or `collect` the vehicle yourself instead."""
    if action == "reject":
        transport.reject_quote(booking=booking, customer=customer, note=note)
        return
    _accept_terms(booking, terms_accepted)
    pay = transport.accept_quote if action == "accept" else transport.switch_to_pickup
    pay(booking=booking, customer=customer, funding=funding)


# Lists ----------------------------------------------------------------------------------------


def vehicle_bookings() -> QuerySet[RentalBooking]:
    """Vehicle rentals with everything their screens read."""
    return (
        RentalBooking.objects.filter(vehicle_rental__isnull=False)
        .select_related(
            "asset__partner__user",
            "asset__vehicle",
            "customer",
            "deposit__payment_attempt",
            "vehicle_rental",
            "transport",
        )
        .prefetch_related("asset__media", "deposit__payment_attempt__refunds")
    )


_ASKED = (_Transport.REQUESTED, _Transport.QUOTED)

#: A delivery request that was never paid for, once its collection time has come.
_LAPSED = Q(status=_Status.AWAITING_TRANSPORT_QUOTE, vehicle_rental__starts_at__lte=Now())


def has_lapsed(booking: RentalBooking) -> bool:
    """The same, for one booking."""
    return (
        booking.status == _Status.AWAITING_TRANSPORT_QUOTE
        and booking.vehicle_rental.starts_at <= timezone.now()
    )


CUSTOMER_TABS: Final[dict[str, Q]] = {
    "upcoming": Q(
        status__in=(_Status.AWAITING_TRANSPORT_QUOTE, _Status.PENDING_PAYMENT, _Status.CONFIRMED)
    )
    & ~_LAPSED,
    "active": Q(status=_Status.HANDOVER),
    "past": Q(status__in=(_Status.RETURNED, _Status.DISPUTED)),
    "cancelled": Q(status=_Status.CANCELLED) | _LAPSED,
}

PARTNER_TABS: Final[dict[str, Q]] = {
    # A price to send, one being answered, or an accepted one being paid.
    "requests": Q(status=_Status.AWAITING_TRANSPORT_QUOTE, transport__status__in=_ASKED)
    | Q(status=_Status.PENDING_PAYMENT, pickup_or_delivery_mode=_Mode.DELIVERY),
    "upcoming": Q(status=_Status.CONFIRMED),
    "active": Q(status=_Status.HANDOVER),
    "returned": Q(status__in=(_Status.RETURNED, _Status.DISPUTED)),
    # A checkout nobody paid was never announced to the partner, so it is not here either.
    "cancelled": Q(status=_Status.CANCELLED, deposit__payment_attempt__captured_at__isnull=False)
    | Q(status=_Status.CANCELLED, pickup_or_delivery_mode=_Mode.DELIVERY)
    | Q(status=_Status.AWAITING_TRANSPORT_QUOTE) & ~Q(transport__status__in=_ASKED),
}


def seen_by_partner() -> Q:
    """Every booking in one of the partner's tabs."""
    seen = Q()
    for tab in PARTNER_TABS.values():
        seen |= tab
    return seen

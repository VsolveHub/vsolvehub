"""The ride engine (brief §5.4, §5.6): booking, finding a captain, and the trip steps.

Every state change happens here, inside a transaction that locks the ride, and writes one
`RideTransition`. Dispatch runs in Celery and is delivered at least once, so every step re-reads
the ride first and does nothing if someone else already moved it on.
"""

import hashlib
import hmac
import logging
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ImproperlyConfigured
from django.db import IntegrityError, models, transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError

from apps.foundation.services import enqueue_outbox_event
from apps.identity.account_status import pending_deletion_user_ids
from apps.partners.driving_papers import valid_paper_filter
from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile
from apps.rides import location, notify, selectors
from apps.rides.exceptions import (
    InvalidTransitionError,
    LocationUnavailableError,
    NotAtDropError,
    NotAtPickupError,
    NotOnDutyError,
    ParcelDetailsRequiredError,
    PaymentNotCollectedError,
    QuoteExpiredError,
    QuoteUsedError,
    RideAlreadyOpenError,
    RideNoLongerAvailableError,
    RoutingUnavailableApiError,
    TooManyBookedError,
    VehicleUnavailableError,
    WaitNotOverError,
)
from apps.rides.fares import (
    metres_between,
    rental_extras,
    track_metres,
    trip_fare_paise,
    waiting_charge_paise,
)
from apps.rides.models import (
    OPEN_RIDE_STATES,
    ActorKind,
    CaptainDutySession,
    CaptainPass,
    CaptainVehicle,
    FareQuote,
    ParcelDetails,
    Ride,
    RideKind,
    RideOffer,
    RideRateCard,
    RideRating,
    RideSosEvent,
    RideState,
    RideTrackPoint,
    RideTransition,
    RoundTripStage,
)
from apps.rides.routing import RoutingUnavailableError, get_route
from apps.rides.services import require_can_drive

__all__ = [
    "CAPTAIN_CANCEL_REASONS",
    "DELIVERY_PIN_VISIBLE_STATES",
    "ITEM_NOT_ALLOWED",
    "OTP_INVALID",
    "OTP_LOCKED",
    "OTP_MAX_ATTEMPTS",
    "OTP_VISIBLE_STATES",
    "PIN_INVALID",
    "PIN_LOCKED",
    "RIDER_CANCEL_REASONS",
    "RIDE_REQUESTED",
    "ROUND_TRIP_STEPS",
    "accept_offer",
    "captain_cancel",
    "captain_current_ride",
    "complete_trip",
    "create_ride",
    "current_offer",
    "decline_offer",
    "deliver_parcel",
    "mark_arrived",
    "mark_arrived_at_drop",
    "mark_payment_not_received",
    "mark_payment_received",
    "mark_receiver_unavailable",
    "mark_returned",
    "operations_cancel",
    "otp_fingerprint",
    "parcel_delivery_pin",
    "pin_fingerprint",
    "raise_sos",
    "rate_ride",
    "receiver_unavailable_allowed_at",
    "redrive_dispatch",
    "resolve_sos",
    "ride_otp",
    "rider_cancel",
    "run_dispatch_round",
    "searching_again",
    "set_round_trip_stage",
    "start_booked_rides",
    "start_trip",
]

logger = logging.getLogger(__name__)

#: Outbox event written when a ride is booked; its handler starts round 1.
RIDE_REQUESTED = "rides.ride_requested"
#: History reasons for a trip booked for later (D7, §3.1).
BOOKED_RETRY = "booked_retry"
RIDER_BUSY = "rider_busy"


def _transition(
    ride: Ride,
    to_state: str,
    *,
    actor: Any,
    actor_kind: str,
    now: datetime,
    reason: str = "",
    first: bool = False,
) -> None:
    """Record the move and set the new state. The caller saves the ride.

    `first` marks the ride's opening row, which has no state to come from.
    """
    RideTransition.objects.create(
        ride=ride,
        from_state="" if first else ride.state,
        to_state=to_state,
        actor=actor,
        actor_kind=actor_kind,
        reason=reason,
        at=now,
    )
    ride.state = to_state


# --- Booking ----------------------------------------------------------------------------------


def _parcel_details(ride: Ride, parcel: dict[str, Any]) -> ParcelDetails:
    """Save the parcel's two ends. `create_ride` has already checked each has a name and a phone."""
    pickup, drop = parcel["pickup"], parcel["drop"]
    fields = {
        f"{side}_{name}": end.get(name, "")
        for side, end in (("pickup", pickup), ("drop", drop))
        for name in ("name", "phone", "building", "unit", "meet_at", "instructions")
    }
    return ParcelDetails.objects.create(
        ride=ride,
        mode=parcel["mode"],
        payer=parcel["payer"],
        pin_required=parcel["pin_required"],
        **fields,
    )


def _require_room_to_book(rider: Any) -> None:
    """D6: a rider holds at most `RIDES_MAX_BOOKED_PER_RIDER` booked trips.

    The rider's row is locked first, so two bookings at once cannot both pass the count.
    """
    get_user_model().objects.select_for_update().filter(pk=rider.pk).first()
    held = Ride.objects.filter(rider=rider, state=RideState.BOOKED).count()
    if held >= int(settings.RIDES_MAX_BOOKED_PER_RIDER):
        raise TooManyBookedError


@transaction.atomic
def create_ride(*, rider: Any, quote_id: UUID, parcel: dict[str, Any] | None = None) -> Ride:
    """Book a ride (or a Pick up & Drop parcel) from the rider's own quote and look for a captain.

    A parcel quote needs `parcel`: both ends' details, who pays and the PIN setting. A quote with
    a pickup time makes a `BOOKED` trip: no search yet, and it is not the rider's open ride.
    """
    quote = (
        FareQuote.objects.select_for_update()
        .select_related("service_area")
        .filter(id=quote_id, rider=rider)
        .first()
    )
    if quote is None:
        raise NotFound("We couldn't find this price. Check the fares again.")
    if quote.consumed_at is not None:
        raise QuoteUsedError
    now = timezone.now()
    if quote.expires_at <= now:
        raise QuoteExpiredError
    if quote.kind == RideKind.PARCEL and (
        parcel is None
        or not all(
            end.get("name") and end.get("phone") for end in (parcel["pickup"], parcel["drop"])
        )
    ):
        raise ParcelDetailsRequiredError
    if quote.kind != RideKind.PARCEL and parcel is not None:
        raise ValidationError({"parcel": "Parcel details are only for a Pick up & Drop quote."})
    vehicle_on_sale = RideRateCard.objects.filter(
        service_area=quote.service_area,
        vehicle_type=quote.vehicle_type,
        kind=quote.kind,
        is_active=True,
    ).exists()
    if not quote.service_area.is_active or not vehicle_on_sale:
        raise VehicleUnavailableError
    booked = quote.pickup_at is not None
    if booked:
        _require_room_to_book(rider)
    elif Ride.objects.filter(rider=rider, state__in=OPEN_RIDE_STATES).exists():
        raise RideAlreadyOpenError
    first_state = RideState.BOOKED if booked else RideState.SEARCHING

    ride = Ride(
        rider=rider,
        quote=quote,
        service_area=quote.service_area,
        vehicle_type=quote.vehicle_type,
        kind=quote.kind,
        pickup_latitude=quote.pickup_latitude,
        pickup_longitude=quote.pickup_longitude,
        pickup_label=quote.pickup_label,
        drop_latitude=quote.drop_latitude,
        drop_longitude=quote.drop_longitude,
        drop_label=quote.drop_label,
        pickup_at=quote.pickup_at,
        state=first_state,
        rental_hours=quote.rental_hours,
        round_trip=quote.round_trip,
        return_at=quote.return_at,
        fare_paise=quote.fare_paise,
    )
    try:
        with transaction.atomic():
            ride.save()
    except IntegrityError as exc:
        # Two bookings raced; the one-open-ride-per-rider rule let exactly one through.
        raise RideAlreadyOpenError from exc
    if parcel is not None:
        _parcel_details(ride, parcel)
    _transition(ride, first_state, actor=rider, actor_kind=ActorKind.RIDER, now=now, first=True)

    quote.consumed_at = now
    quote.save(update_fields=("consumed_at",))
    if not booked:
        enqueue_outbox_event(
            aggregate_type="ride",
            aggregate_id=ride.id,
            event_type=RIDE_REQUESTED,
            idempotency_key=str(ride.id),
            payload={"ride_id": str(ride.id)},
        )
    logger.info(
        "ride_created",
        extra={
            "ride_id": str(ride.id),
            "rider_id": str(rider.pk),
            "service_area_id": str(ride.service_area_id),
            "vehicle_type": ride.vehicle_type,
            "kind": ride.kind,
        },
    )
    return ride


# --- Dispatch ---------------------------------------------------------------------------------


def _search_started_at(ride: Ride) -> datetime:
    """When the current search began: booking, or the last time a captain cancelled."""
    started = (
        RideTransition.objects.filter(ride=ride, to_state=RideState.SEARCHING)
        .order_by("-at")
        .values_list("at", flat=True)
        .first()
    )
    return started or ride.created_at


def _permit_needed(ride: Ride, *, partner: Any, now: datetime) -> list[Any]:
    """A private outstation trip needs a commercial permit that is good until the trip ends."""
    if ride.kind != RideKind.OUTSTATION:
        return []
    last_day = timezone.localdate(ride.return_at or ride.pickup_at or now)
    return [
        models.Exists(
            PartnerDocument.objects.filter(
                valid_paper_filter(PartnerDocument.Kind.COMMERCIAL_PERMIT, on_day=last_day),
                application__partner=partner,
            )
        )
    ]


def _eligible_captains(ride: Ride, *, candidate_ids: list[str], now: datetime) -> set[UUID]:
    """Which of these nearby captains may get this ride now, locked so no other round takes them.

    Locked rows another dispatch is holding are skipped: that captain is about to get an offer.
    A captain is offered a ride once per search; after a captain cancels, a new search may offer
    it again to the others, but never to a captain who cancelled it. A parcel goes only to
    captains who take parcel orders (D17).
    """
    vehicle_match: dict[str, Any] = {"vehicle_type": ride.vehicle_type}
    if ride.kind == RideKind.PARCEL:
        vehicle_match["takes_parcels"] = True
    cancelled_by = RideTransition.objects.filter(
        ride=ride, actor_kind=ActorKind.CAPTAIN, to_state=RideState.SEARCHING
    ).values("actor_id")
    partner = models.OuterRef("pk")
    eligible = (
        PartnerProfile.objects.select_for_update(skip_locked=True)
        .filter(id__in=candidate_ids)
        .exclude(user_id=ride.rider_id)
        .exclude(user_id__in=pending_deletion_user_ids())
        .filter(
            models.Exists(
                CaptainDutySession.objects.filter(partner=partner, ended_at__isnull=True)
            ),
            models.Exists(
                CaptainPass.objects.filter(
                    partner=partner, status=CaptainPass.Status.ACTIVE, ends_at__gt=now
                )
            ),
            models.Exists(
                PartnerApplication.objects.filter(
                    partner=partner,
                    track=PartnerApplication.Track.RIDE_CAPTAIN,
                    status=PartnerApplication.Status.APPROVED,
                )
            ),
            models.Exists(CaptainVehicle.objects.filter(partner=partner, **vehicle_match)),
            *_permit_needed(ride, partner=partner, now=now),
        )
        .exclude(models.Exists(Ride.objects.filter(captain=partner, state__in=OPEN_RIDE_STATES)))
        .exclude(
            models.Exists(
                RideOffer.objects.filter(
                    captain=partner, status=RideOffer.Status.PENDING, expires_at__gt=now
                )
            )
        )
        .exclude(
            models.Exists(
                RideOffer.objects.filter(
                    captain=partner, ride=ride, offered_at__gte=_search_started_at(ride)
                )
            )
        )
        .exclude(user_id__in=cancelled_by)
    )
    return set(eligible.values_list("id", flat=True))


def _offer_round(ride: Ride, *, round_no: int, now: datetime) -> list[RideOffer]:
    """Offer the ride to the nearest eligible captains within this round's radius."""
    nearby = location.nearby(
        key=location.geo_key(ride.vehicle_type),
        latitude=float(ride.pickup_latitude),
        longitude=float(ride.pickup_longitude),
        radius_m=settings.RIDES_DISPATCH_RADII_M[round_no - 1],
    )
    if not nearby:
        return []
    eligible = _eligible_captains(ride, candidate_ids=[pid for pid, _ in nearby], now=now)
    chosen = [(UUID(pid), metres) for pid, metres in nearby if UUID(pid) in eligible]
    chosen = chosen[: settings.RIDES_OFFERS_PER_ROUND]
    expires_at = now + timedelta(seconds=settings.RIDES_OFFER_SECONDS)
    earlier = {
        offer.captain_id: offer
        for offer in RideOffer.objects.filter(ride=ride, captain_id__in=[c for c, _ in chosen])
    }
    offers: list[RideOffer] = []
    for captain_id, metres in chosen:
        offer = earlier.get(captain_id) or RideOffer(ride=ride, captain_id=captain_id)
        offer.round = round_no
        offer.status = RideOffer.Status.PENDING
        offer.pickup_distance_m = metres
        offer.offered_at = now
        offer.expires_at = expires_at
        offer.responded_at = None
        offer.save()
        notify.new_offer(offer, ride)
        offers.append(offer)
    return offers


def _schedule_round(ride_id: UUID, round_no: int, *, countdown: int | None = None) -> None:
    """Run round `round_no` once this transaction commits: when the offers expire, or sooner."""
    from apps.rides.tasks import dispatch_round  # noqa: PLC0415 - tasks imports this module

    wait = settings.RIDES_OFFER_SECONDS if countdown is None else countdown

    def send() -> None:
        try:
            dispatch_round.apply_async(args=[str(ride_id), round_no], countdown=wait)
        except Exception:
            # The broker is down. The ride stays SEARCHING and the 30 s sweep moves it on.
            logger.exception("ride_dispatch_schedule_failed", extra={"ride_id": str(ride_id)})

    transaction.on_commit(send)


def run_dispatch_round(*, ride_id: UUID, round_no: int) -> None:
    """Run dispatch round `round_no` for a ride. Safe to call twice, late, or out of order.

    Nothing happens unless the ride is still searching, the previous round was the last one run,
    and none of its offers is still waiting for an answer. A round with nobody to offer moves
    straight to the next; after the last round the ride ends as NO_CAPTAIN_FOUND.
    """
    with transaction.atomic():
        ride = Ride.objects.select_for_update().filter(id=ride_id).first()
        if ride is None or ride.state != RideState.SEARCHING:
            return
        if ride.dispatch_round != round_no - 1:
            return
        now = timezone.now()
        if ride.offers.filter(status=RideOffer.Status.PENDING, expires_at__gt=now).exists():
            return
        ride.offers.filter(status=RideOffer.Status.PENDING).update(status=RideOffer.Status.EXPIRED)

        last_round = len(settings.RIDES_DISPATCH_RADII_M)
        for number in range(round_no, last_round + 1):
            try:
                offers = _offer_round(ride, round_no=number, now=now)
            except location.LocationStoreError:
                # Redis is down: keep the progress so far and let the sweep retry this round.
                logger.warning("ride_dispatch_round_skipped", extra={"ride_id": str(ride.id)})
                ride.save(update_fields=("dispatch_round", "updated_at"))
                return
            ride.dispatch_round = number
            if offers:
                ride.save(update_fields=("dispatch_round", "updated_at"))
                _schedule_round(ride.id, number + 1)
                logger.info(
                    "ride_offers_sent",
                    extra={"ride_id": str(ride.id), "round": number, "offers": len(offers)},
                )
                return

        if _retry_booked_search(ride, now=now):
            return
        ride.no_captain_found_at = now
        _transition(
            ride, RideState.NO_CAPTAIN_FOUND, actor=None, actor_kind=ActorKind.SYSTEM, now=now
        )
        ride.save(update_fields=("state", "dispatch_round", "no_captain_found_at", "updated_at"))
        notify.no_captain_found(ride)
        logger.info("ride_no_captain_found", extra={"ride_id": str(ride.id)})


#: At most this many stuck rides are moved on per sweep; the next sweep takes the rest.
_REDRIVE_BATCH = 100


def redrive_dispatch() -> int:
    """Every 30 s: move on any searching ride whose round has ended (ADR-0006 recovery).

    This covers a lost Celery message, a broker outage and a Redis outage alike.
    """
    now = timezone.now()
    waiting = RideOffer.objects.filter(
        ride=models.OuterRef("pk"), status=RideOffer.Status.PENDING, expires_at__gt=now
    )
    # A booked trip between searches waits for its retry (D7), not for the next sweep.
    retrying = RideTransition.objects.filter(
        ride=models.OuterRef("pk"),
        reason=BOOKED_RETRY,
        at__gt=now - timedelta(seconds=int(settings.RIDES_BOOKED_RETRY_SECONDS)),
    )
    stuck = list(
        Ride.objects.filter(state=RideState.SEARCHING)
        .exclude(models.Exists(waiting))
        .exclude(models.Exists(retrying))
        .order_by("created_at")
        .values_list("id", "dispatch_round")[:_REDRIVE_BATCH]
    )
    for ride_id, dispatch_round in stuck:
        run_dispatch_round(ride_id=ride_id, round_no=dispatch_round + 1)
    if stuck:
        logger.info("ride_dispatch_redriven", extra={"rides": len(stuck)})
    return len(stuck)


# --- Booked for later (D7, §3.1, §4.3) ---------------------------------------------------------


def _search_until(ride: Ride) -> datetime:
    """A booked trip stops looking for a captain this long before its pickup time."""
    if ride.pickup_at is None:
        raise ValueError(f"Ride {ride.id} has no pickup time")
    return ride.pickup_at - timedelta(minutes=int(settings.RIDES_BOOKED_SEARCH_UNTIL_MINUTES))


def _retry_booked_search(ride: Ride, *, now: datetime) -> bool:
    """Every round found nobody. A booked trip with time left starts again in a few minutes.

    The history row starts a new search, so a captain offered it before may get it again.
    The caller holds the ride's lock. Returns False when the ride should end as usual.
    """
    if ride.pickup_at is None or now >= _search_until(ride):
        return False
    ride.dispatch_round = 0
    _transition(
        ride,
        RideState.SEARCHING,
        actor=None,
        actor_kind=ActorKind.SYSTEM,
        now=now,
        reason=BOOKED_RETRY,
    )
    ride.save(update_fields=("state", "dispatch_round", "updated_at"))
    _schedule_round(ride.id, 1, countdown=int(settings.RIDES_BOOKED_RETRY_SECONDS))
    logger.info("ride_booked_search_retry", extra={"ride_id": str(ride.id)})
    return True


@transaction.atomic
def _start_booked_ride(ride_id: UUID) -> bool:
    """Move one due booked trip to searching. Returns whether its search started.

    While the rider is on another ride it waits for the next run; from `_search_until` it ends
    `NO_CAPTAIN_FOUND` with `rider_busy`, and the rider is told.
    """
    ride = Ride.objects.select_for_update().filter(id=ride_id, state=RideState.BOOKED).first()
    if ride is None:
        return False
    now = timezone.now()
    busy = Ride.objects.filter(rider_id=ride.rider_id, state__in=OPEN_RIDE_STATES).exists()
    if not busy:
        try:
            with transaction.atomic():
                _transition(
                    ride, RideState.SEARCHING, actor=None, actor_kind=ActorKind.SYSTEM, now=now
                )
                ride.save(update_fields=("state", "updated_at"))
        except IntegrityError:
            # The rider booked a ride for now at this moment: the one-open-ride rule chose it.
            ride.state = RideState.BOOKED
            busy = True
    if busy:
        if now < _search_until(ride):
            return False
        ride.no_captain_found_at = now
        _transition(
            ride,
            RideState.NO_CAPTAIN_FOUND,
            actor=None,
            actor_kind=ActorKind.SYSTEM,
            now=now,
            reason=RIDER_BUSY,
        )
        ride.save(update_fields=("state", "no_captain_found_at", "updated_at"))
        notify.no_captain_found(ride)
        logger.info("ride_booked_rider_busy", extra={"ride_id": str(ride.id)})
        return False
    _schedule_round(ride.id, 1, countdown=0)
    logger.info("ride_booked_search_started", extra={"ride_id": str(ride.id)})
    return True


#: At most this many booked trips are started per run; the next run takes the rest.
_START_BATCH = 100


def start_booked_rides() -> int:
    """Every 60 s: start the search for booked trips whose pickup is within the lead time."""
    due_by = timezone.now() + timedelta(minutes=int(settings.RIDES_BOOKED_LEAD_MINUTES))
    due = list(
        Ride.objects.filter(state=RideState.BOOKED, pickup_at__lte=due_by)
        .order_by("pickup_at")
        .values_list("id", flat=True)[:_START_BATCH]
    )
    started = sum(1 for ride_id in due if _start_booked_ride(ride_id))
    if started:
        logger.info("rides_booked_started", extra={"rides": started})
    return started


# --- Offers -----------------------------------------------------------------------------------


def current_offer(partner: PartnerProfile) -> RideOffer | None:
    """The offer to show the captain now: unanswered, in time, on a ride still searching."""
    return (
        RideOffer.objects.select_related("ride__quote", "ride__parcel")
        .filter(
            captain=partner,
            status=RideOffer.Status.PENDING,
            expires_at__gt=timezone.now(),
            ride__state=RideState.SEARCHING,
        )
        .order_by("-offered_at")
        .first()
    )


@transaction.atomic
def accept_offer(*, partner: PartnerProfile, offer_id: UUID) -> Ride:
    """The captain takes the ride. The first accept wins; every other offer is withdrawn.

    The ride row is locked first, so two captains accepting at once are served one after the
    other, and the second finds the ride already taken. Accepting the same offer again returns
    the ride.
    """
    ride_id = (
        RideOffer.objects.filter(id=offer_id, captain=partner).values_list("ride_id", flat=True)
    ).first()
    if ride_id is None:
        raise NotFound("We couldn't find this ride request.")
    ride = Ride.objects.select_for_update().get(pk=ride_id)
    offer = RideOffer.objects.select_for_update().get(pk=offer_id)
    if offer.status == RideOffer.Status.ACCEPTED and ride.captain_id == partner.id:
        return ride

    now = timezone.now()
    live = offer.status == RideOffer.Status.PENDING and offer.expires_at > now
    if ride.state != RideState.SEARCHING or not live:
        raise RideNoLongerAvailableError
    if selectors.open_duty_session(partner) is None:
        raise NotOnDutyError
    # Suspended, or the pass ran out, while the offer was on screen: the same gate as duty.
    require_can_drive(partner)

    offer.status = RideOffer.Status.ACCEPTED
    offer.responded_at = now
    offer.save(update_fields=("status", "responded_at"))
    ride.offers.filter(status=RideOffer.Status.PENDING).update(
        status=RideOffer.Status.WITHDRAWN, responded_at=now
    )
    ride.captain = partner
    ride.captain_assigned_at = now
    _transition(
        ride,
        RideState.CAPTAIN_ASSIGNED,
        actor=partner.user,
        actor_kind=ActorKind.CAPTAIN,
        now=now,
    )
    try:
        with transaction.atomic():
            ride.save(update_fields=("state", "captain", "captain_assigned_at", "updated_at"))
    except IntegrityError as exc:
        # The captain already has another open ride; the database refused a second one.
        raise RideNoLongerAvailableError from exc
    notify.captain_assigned(ride)
    logger.info(
        "ride_offer_accepted",
        extra={"ride_id": str(ride.id), "partner_id": str(partner.id), "round": offer.round},
    )
    return ride


def decline_offer(*, partner: PartnerProfile, offer_id: UUID) -> None:
    """The captain says no. Saying no twice, or too late, changes nothing.

    When nobody in the round is still deciding, the next round starts now instead of waiting for
    the timer.
    """
    with transaction.atomic():
        offer = (
            RideOffer.objects.select_for_update()
            .select_related("ride")
            .filter(id=offer_id, captain=partner)
            .first()
        )
        if offer is None:
            raise NotFound("We couldn't find this ride request.")
        now = timezone.now()
        if offer.status != RideOffer.Status.PENDING or offer.expires_at <= now:
            return
        offer.status = RideOffer.Status.DECLINED
        offer.responded_at = now
        offer.save(update_fields=("status", "responded_at"))
        ride = offer.ride
        still_deciding = RideOffer.objects.filter(
            ride=ride, status=RideOffer.Status.PENDING, expires_at__gt=now
        ).exists()
        if ride.state == RideState.SEARCHING and not still_deciding:
            _schedule_round(ride.id, ride.dispatch_round + 1, countdown=0)
    logger.info(
        "ride_offer_declined", extra={"ride_id": str(offer.ride_id), "partner_id": str(partner.id)}
    )


# --- Trip steps (brief §5.4) ------------------------------------------------------------------

#: Wrong start codes allowed before the ride is locked (also a database constraint).
OTP_MAX_ATTEMPTS = 5
#: The rider sees the start code only while the captain is on the way or at the pickup, and
#: again while a parcel is coming back (the sender gives it to take the item).
OTP_VISIBLE_STATES = (
    RideState.CAPTAIN_ASSIGNED,
    RideState.CAPTAIN_ARRIVED,
    RideState.RETURNING,
)
#: Refusals `start_trip` returns instead of raising, so the counted attempt is kept.
OTP_INVALID = "otp_invalid"
OTP_LOCKED = "otp_locked"
#: The same for the parcel delivery PIN, which has its own counter (`ParcelDetails.pin_attempts`).
PIN_INVALID = "pin_invalid"
PIN_LOCKED = "pin_locked"
#: The booker sees the delivery PIN from the time a captain is assigned until the parcel is
#: delivered or goes back (§3.2).
DELIVERY_PIN_VISIBLE_STATES = (
    RideState.CAPTAIN_ASSIGNED,
    RideState.CAPTAIN_ARRIVED,
    RideState.IN_TRIP,
)


def _otp_secret() -> bytes:
    secret = str(settings.RIDES_OTP_SECRET)
    if not secret:
        raise ImproperlyConfigured("RIDES_OTP_SECRET is not set, so no ride can start.")
    return secret.encode()


def ride_otp(ride_id: UUID) -> str:
    """The ride's 4-digit start code: derived from its id, never stored, never logged."""
    digest = hmac.new(_otp_secret(), str(ride_id).encode(), hashlib.sha256).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 10_000:04d}"


def otp_fingerprint(ride_id: UUID, otp: str) -> str:
    """What the idempotency record stores for a typed code: an HMAC, so the table cannot be
    searched for the 10,000 possible codes."""
    message = f"rides.start-otp.v1:{ride_id}:{otp}".encode()
    return hmac.new(_otp_secret(), message, hashlib.sha256).hexdigest()


def parcel_delivery_pin(ride_id: UUID) -> str:
    """A parcel's 4-digit delivery PIN: derived from its id like the start code, with its own
    message prefix so the two never match. Never stored, never logged."""
    message = f"rides.parcel-pin.v1:{ride_id}".encode()
    digest = hmac.new(_otp_secret(), message, hashlib.sha256).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 10_000:04d}"


def pin_fingerprint(ride_id: UUID, pin: str) -> str:
    """What the idempotency record stores for a typed PIN, as `otp_fingerprint` does for codes."""
    message = f"rides.parcel-pin-attempt.v1:{ride_id}:{pin}".encode()
    return hmac.new(_otp_secret(), message, hashlib.sha256).hexdigest()


def _captain_ride(partner: PartnerProfile, ride_id: UUID) -> Ride:
    """The captain's own ride, locked. Anyone else's ride is a 404, so ids cannot be probed."""
    ride = Ride.objects.select_for_update().filter(id=ride_id, captain=partner).first()
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    return ride


def _is_near(
    position: dict[str, str] | None, latitude: Decimal, longitude: Decimal, now: datetime
) -> bool:
    """The captain's last ping is fresh and within the arrival radius of this point."""
    if position is None:
        return False
    captured_at = datetime.fromisoformat(position["captured_at"])
    if now - captured_at > timedelta(seconds=int(settings.RIDES_PING_MAX_AGE_SECONDS)):
        return False
    distance = metres_between(
        float(position["latitude"]),
        float(position["longitude"]),
        float(latitude),
        float(longitude),
    )
    return distance <= int(settings.RIDES_ARRIVAL_RADIUS_M)


def _drop_point(ride: Ride) -> tuple[Decimal, Decimal]:
    """The drop of a ride that has one. Only a rental has none (`rides_ride_drop_matches_kind`)."""
    if ride.drop_latitude is None or ride.drop_longitude is None:
        raise InvalidTransitionError
    return ride.drop_latitude, ride.drop_longitude


def _last_position(partner: PartnerProfile) -> dict[str, str] | None:
    try:
        return location.last_position(partner.id)
    except location.LocationStoreError as exc:
        raise LocationUnavailableError from exc


def _log_step(event: str, ride: Ride) -> None:
    logger.info(event, extra={"ride_id": str(ride.id), "partner_id": str(ride.captain_id)})


@transaction.atomic
def mark_arrived(*, partner: PartnerProfile, ride_id: UUID) -> Ride:
    """The captain is at the pickup: their last ping is under 30 s old and within 200 m."""
    ride = _captain_ride(partner, ride_id)
    if ride.state == RideState.CAPTAIN_ARRIVED:
        return ride
    if ride.state != RideState.CAPTAIN_ASSIGNED:
        raise InvalidTransitionError
    position = _last_position(partner)
    now = timezone.now()
    if not _is_near(position, ride.pickup_latitude, ride.pickup_longitude, now):
        raise NotAtPickupError

    ride.captain_arrived_at = now
    _transition(
        ride, RideState.CAPTAIN_ARRIVED, actor=partner.user, actor_kind=ActorKind.CAPTAIN, now=now
    )
    ride.save(update_fields=("state", "captain_arrived_at", "updated_at"))
    notify.captain_arrived(ride)
    _log_step("ride_captain_arrived", ride)
    return ride


@transaction.atomic
def start_trip(*, partner: PartnerProfile, ride_id: UUID, otp: str) -> tuple[Ride, str | None]:
    """Start the trip with the rider's code. Returns (ride, refusal).

    A wrong code is counted and *returned* as `otp_invalid` (or `otp_locked` on the fifth),
    never raised: raising would roll the count back. The waiting charge is fixed here, from the
    time between arriving and starting.
    """
    ride = _captain_ride(partner, ride_id)
    if ride.state == RideState.IN_TRIP:
        return ride, None
    if ride.state != RideState.CAPTAIN_ARRIVED:
        raise InvalidTransitionError
    if ride.otp_attempts >= OTP_MAX_ATTEMPTS:
        return ride, OTP_LOCKED
    if not hmac.compare_digest(otp, ride_otp(ride.id)):
        ride.otp_attempts += 1
        ride.save(update_fields=("otp_attempts", "updated_at"))
        logger.info(
            "ride_otp_wrong", extra={"ride_id": str(ride.id), "attempts": ride.otp_attempts}
        )
        return ride, OTP_LOCKED if ride.otp_attempts >= OTP_MAX_ATTEMPTS else OTP_INVALID

    now = timezone.now()
    card = FareQuote.objects.select_related("rate_card").get(pk=ride.quote_id).rate_card
    wait_from = ride.captain_arrived_at or now
    if ride.pickup_at is not None:
        # A booked trip's free wait starts at the booked time: arriving early costs nothing (D8).
        wait_from = max(wait_from, ride.pickup_at)
    ride.waiting_paise = waiting_charge_paise(
        card, waited_s=max(0, int((now - wait_from).total_seconds()))
    )
    ride.started_at = now
    if ride.kind == RideKind.PARCEL:
        # A parcel's fare is fixed at pickup: it is collected here or at the drop (§3.3).
        ride.final_fare_paise = ride.fare_paise + ride.waiting_paise
    _transition(ride, RideState.IN_TRIP, actor=partner.user, actor_kind=ActorKind.CAPTAIN, now=now)
    ride.save(
        update_fields=("state", "started_at", "waiting_paise", "final_fare_paise", "updated_at")
    )
    if ride.kind == RideKind.PARCEL:
        notify.parcel_picked_up(ride)
    _log_step("ride_started", ride)
    return ride, None


def _end_pass_if_trip_limit_reached(partner: PartnerProfile, now: datetime) -> None:
    """A pass with `max_trips` ends after the trip that reaches it (Taxi brief A4).

    Only its end time moves: dispatch stops at once, and `expire_passes` expires it, starts a
    queued pass from that moment and ends duty, as for a pass that ran out of time. Called inside
    the caller's transaction, after the trip's own transition is written.
    """
    captain_pass = selectors.active_pass(partner, now=now)
    if captain_pass is None or captain_pass.max_trips is None:
        return
    # Strictly after the start: a queued pass starts at the very moment the trip that ended the
    # pass before it was finished, and that trip belongs to the earlier pass.
    trips = RideTransition.objects.filter(
        ride__captain=partner,
        to_state__in=(RideState.COMPLETED, RideState.RETURNED),
        at__gt=captain_pass.starts_at,
    ).count()
    if trips >= captain_pass.max_trips:
        captain_pass.ends_at = now
        captain_pass.save(update_fields=("ends_at", "updated_at"))


def _settle_rental_extras(ride: Ride, *, ended_at: datetime) -> int:
    """Set a rental's use past its package and return what it costs (D11).

    Time runs from the start code to End trip; km come from the ride's GPS track in that window,
    priced on the rate card version the rider was quoted.
    """
    if ride.started_at is None or ride.rental_hours is None:
        raise ValueError(f"Rental {ride.id} has no start time or package")
    card = FareQuote.objects.select_related("rate_card").get(pk=ride.quote_id).rate_card
    points = RideTrackPoint.objects.filter(
        ride=ride, captured_at__gte=ride.started_at, captured_at__lte=ended_at
    ).order_by("captured_at", "id")
    ride.extra_km, ride.extra_minutes, ride.extras_paise = rental_extras(
        card,
        hours=ride.rental_hours,
        used_seconds=int((ended_at - ride.started_at).total_seconds()),
        used_metres=track_metres(points),
    )
    return ride.extras_paise


@transaction.atomic
def complete_trip(*, partner: PartnerProfile, ride_id: UUID) -> Ride:
    """End the trip. The rider pays the upfront fare plus waiting; GPS never re-prices it.

    A rental adds what was used past its package (D11), worked out here from the GPS track.
    """
    ride = _captain_ride(partner, ride_id)
    if ride.kind == RideKind.PARCEL:
        # A parcel ends only with `deliver_parcel`, which checks the PIN and the payment.
        raise InvalidTransitionError
    if ride.state == RideState.COMPLETED:
        return ride
    if ride.state != RideState.IN_TRIP:
        raise InvalidTransitionError
    now = timezone.now()
    ride.completed_at = now
    extras = _settle_rental_extras(ride, ended_at=now) if ride.kind == RideKind.RENTAL else 0
    ride.final_fare_paise = ride.fare_paise + ride.waiting_paise + extras
    ride.payment_status = Ride.PaymentStatus.DUE
    _transition(
        ride, RideState.COMPLETED, actor=partner.user, actor_kind=ActorKind.CAPTAIN, now=now
    )
    ride.save(
        update_fields=(
            "state",
            "completed_at",
            "extra_km",
            "extra_minutes",
            "extras_paise",
            "final_fare_paise",
            "payment_status",
            "updated_at",
        )
    )
    _end_pass_if_trip_limit_reached(partner, now)
    _log_step("ride_completed", ride)
    return ride


#: Round-trip steps the captain takes, with the time each one sets.
_ROUND_TRIP_STEPS: dict[str, str] = {
    RoundTripStage.REACHED: "destination_reached_at",
    RoundTripStage.WAITING: "return_wait_at",
    RoundTripStage.RETURNING: "return_started_at",
}
ROUND_TRIP_STEPS = tuple(str(stage) for stage in _ROUND_TRIP_STEPS)


@transaction.atomic
def set_round_trip_stage(*, partner: PartnerProfile, ride_id: UUID, stage: str) -> Ride:
    """Reached the destination, waiting for the rider, or heading back. Forwards only.

    Not a state change: the ride stays `IN_TRIP` and gets a timestamp, so the rider sees where the
    trip has got to. Repeating a step, or one already passed, changes nothing. The price is fixed,
    so none of these touch the money.
    """
    ride = _captain_ride(partner, ride_id)
    if not ride.round_trip or ride.state != RideState.IN_TRIP or stage not in _ROUND_TRIP_STEPS:
        raise InvalidTransitionError
    order = list(RoundTripStage.values)
    current = ride.round_trip_stage or RoundTripStage.OUTBOUND
    if order.index(stage) <= order.index(current):
        return ride
    if current == RoundTripStage.OUTBOUND and stage != RoundTripStage.REACHED:
        raise InvalidTransitionError
    field = _ROUND_TRIP_STEPS[stage]
    setattr(ride, field, timezone.now())
    ride.save(update_fields=(field, "updated_at"))
    _log_step(f"ride_round_trip_{stage.lower()}", ride)
    return ride


@transaction.atomic
def mark_arrived_at_drop(*, partner: PartnerProfile, ride_id: UUID) -> Ride:
    """The captain reached the drop: a fresh ping within 200 m of it. Repeating it is harmless.

    Not a state change: the parcel stays `IN_TRIP` and gets a timestamp, which starts the free
    waiting minutes for the receiver.
    """
    ride = _captain_ride(partner, ride_id)
    if ride.kind != RideKind.PARCEL or ride.state != RideState.IN_TRIP:
        raise InvalidTransitionError
    parcel = ride.parcel
    if parcel.arrived_at_drop_at is not None:
        return ride
    now = timezone.now()
    if not _is_near(_last_position(partner), *_drop_point(ride), now):
        raise NotAtDropError
    parcel.arrived_at_drop_at = now
    parcel.save(update_fields=("arrived_at_drop_at",))
    _log_step("parcel_arrived_at_drop", ride)
    return ride


@transaction.atomic
def deliver_parcel(
    *, partner: PartnerProfile, ride_id: UUID, pin: str | None
) -> tuple[Ride, str | None]:
    """Hand the parcel over. Returns (ride, refusal), like `start_trip`.

    The captain must be at the drop, and when the Receiver pays the money must be collected
    first. When PIN confirmation is on, the PIN is checked: a wrong one is counted and
    *returned* as `pin_invalid` (or `pin_locked` on the fifth), never raised, so the count is
    kept. When it is off, no PIN is needed.
    """
    ride = _captain_ride(partner, ride_id)
    if ride.kind != RideKind.PARCEL:
        raise InvalidTransitionError
    if ride.state == RideState.COMPLETED:
        return ride, None
    if ride.state != RideState.IN_TRIP:
        raise InvalidTransitionError
    parcel = ride.parcel
    if parcel.arrived_at_drop_at is None:
        raise NotAtDropError
    if parcel.payer == ParcelDetails.Payer.RECEIVER and (
        ride.payment_status != Ride.PaymentStatus.COLLECTED
    ):
        raise PaymentNotCollectedError
    if parcel.pin_required:
        if parcel.pin_attempts >= OTP_MAX_ATTEMPTS:
            return ride, PIN_LOCKED
        if pin is None:
            raise ValidationError({"pin": "Enter the delivery PIN."})
        if not hmac.compare_digest(pin, parcel_delivery_pin(ride.id)):
            parcel.pin_attempts += 1
            parcel.save(update_fields=("pin_attempts",))
            logger.info(
                "parcel_pin_wrong",
                extra={"ride_id": str(ride.id), "attempts": parcel.pin_attempts},
            )
            return ride, PIN_LOCKED if parcel.pin_attempts >= OTP_MAX_ATTEMPTS else PIN_INVALID

    now = timezone.now()
    parcel.delivered_at = now
    parcel.save(update_fields=("delivered_at",))
    ride.completed_at = now
    _transition(
        ride, RideState.COMPLETED, actor=partner.user, actor_kind=ActorKind.CAPTAIN, now=now
    )
    ride.save(update_fields=("state", "completed_at", "updated_at"))
    _end_pass_if_trip_limit_reached(partner, now)
    notify.parcel_delivered(ride)
    _log_step("parcel_delivered", ride)
    return ride, None


def receiver_unavailable_allowed_at(ride: Ride, parcel: ParcelDetails) -> datetime | None:
    """When "Receiver not available" opens: the card's free waiting minutes after arriving at
    the drop, or at once when the PIN is locked (D12). None before the captain arrives."""
    if parcel.arrived_at_drop_at is None:
        return None
    if parcel.pin_required and parcel.pin_attempts >= OTP_MAX_ATTEMPTS:
        return parcel.arrived_at_drop_at
    free = timedelta(minutes=ride.quote.rate_card.free_waiting_minutes)
    return parcel.arrived_at_drop_at + free


def _require_wait_over(ride: Ride) -> None:
    allowed_at = receiver_unavailable_allowed_at(ride, ride.parcel)
    if allowed_at is None or timezone.now() < allowed_at:
        raise WaitNotOverError


def _return_fare_paise(ride: Ride) -> int:
    """The return leg, drop back to pickup, on the quote's own rate card version (D13)."""
    try:
        route = get_route(
            pickup=_drop_point(ride),
            drop=(ride.pickup_latitude, ride.pickup_longitude),
            vehicle_type=ride.vehicle_type,
        )
    except RoutingUnavailableError as exc:
        raise RoutingUnavailableApiError from exc
    return trip_fare_paise(
        ride.quote.rate_card, distance_m=route.distance_m, duration_s=route.duration_s
    )


def mark_receiver_unavailable(*, partner: PartnerProfile, ride_id: UUID) -> Ride:
    """The receiver is not there after the wait: the parcel goes back to the pickup.

    The return route is priced *before* the ride is locked, so a slow routing call never holds
    the row. If it fails (503, retryable) nothing has changed. Repeating the step returns the ride.
    """
    ride = (
        Ride.objects.select_related("quote__rate_card", "parcel")
        .filter(id=ride_id, captain=partner)
        .first()
    )
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    if ride.kind != RideKind.PARCEL or ride.state not in (RideState.IN_TRIP, RideState.RETURNING):
        raise InvalidTransitionError
    if ride.state == RideState.RETURNING:
        return ride
    _require_wait_over(ride)
    return_fare = _return_fare_paise(ride)
    return _start_return(partner=partner, ride_id=ride_id, return_fare=return_fare)


@transaction.atomic
def _start_return(*, partner: PartnerProfile, ride_id: UUID, return_fare: int) -> Ride:
    ride = _captain_ride(partner, ride_id)
    if ride.state == RideState.RETURNING:
        return ride  # another tap got here first
    if ride.state != RideState.IN_TRIP:
        raise InvalidTransitionError
    parcel = ride.parcel
    _require_wait_over(ride)
    now = timezone.now()
    parcel.receiver_unavailable_at = now
    parcel.return_fare_paise = return_fare
    parcel.return_payment_status = Ride.PaymentStatus.DUE
    parcel.save(
        update_fields=("receiver_unavailable_at", "return_fare_paise", "return_payment_status")
    )
    # The total the captain is owed across the whole job grows by the return leg.
    ride.final_fare_paise = (ride.final_fare_paise or 0) + return_fare
    _transition(
        ride, RideState.RETURNING, actor=partner.user, actor_kind=ActorKind.CAPTAIN, now=now
    )
    ride.save(update_fields=("state", "final_fare_paise", "updated_at"))
    notify.parcel_returning(ride)
    _log_step("parcel_returning", ride)
    return ride


@transaction.atomic
def mark_returned(*, partner: PartnerProfile, ride_id: UUID, otp: str) -> tuple[Ride, str | None]:
    """The parcel is back at the pickup: the sender gives the pickup code again (D13).

    Like `start_trip`, a wrong code is counted on `otp_attempts` and *returned*, not raised.
    """
    ride = _captain_ride(partner, ride_id)
    if ride.kind != RideKind.PARCEL:
        raise InvalidTransitionError
    if ride.state == RideState.RETURNED:
        return ride, None
    if ride.state != RideState.RETURNING:
        raise InvalidTransitionError
    now = timezone.now()
    if not _is_near(_last_position(partner), ride.pickup_latitude, ride.pickup_longitude, now):
        raise NotAtPickupError
    if ride.otp_attempts >= OTP_MAX_ATTEMPTS:
        return ride, OTP_LOCKED
    if not hmac.compare_digest(otp, ride_otp(ride.id)):
        ride.otp_attempts += 1
        ride.save(update_fields=("otp_attempts", "updated_at"))
        logger.info(
            "ride_otp_wrong", extra={"ride_id": str(ride.id), "attempts": ride.otp_attempts}
        )
        return ride, OTP_LOCKED if ride.otp_attempts >= OTP_MAX_ATTEMPTS else OTP_INVALID

    parcel = ride.parcel
    parcel.returned_at = now
    parcel.save(update_fields=("returned_at",))
    _transition(ride, RideState.RETURNED, actor=partner.user, actor_kind=ActorKind.CAPTAIN, now=now)
    ride.save(update_fields=("state", "updated_at"))
    _end_pass_if_trip_limit_reached(partner, now)
    notify.parcel_returned(ride)
    _log_step("parcel_returned", ride)
    return ride, None


def _fare_collectable(ride: Ride, parcel: ParcelDetails) -> bool:
    """Whether the captain is at the moment where the fare may be collected (§3.3).

    The Sender pays from the pickup on. The Receiver pays only at the drop, so not before the
    captain arrives there. Nothing is collected while the parcel is on its way back; it is
    collected again at the pickup, once returned.
    """
    if ride.state in (RideState.COMPLETED, RideState.RETURNED):
        return True
    if ride.state == RideState.IN_TRIP:
        return parcel.payer == ParcelDetails.Payer.SENDER or parcel.arrived_at_drop_at is not None
    return False


def _collect_parcel_payment(ride: Ride) -> Ride:
    """Mark every amount that is due and collectable now as collected. Saying so twice is fine."""
    parcel = ride.parcel
    if not _fare_collectable(ride, parcel):
        raise InvalidTransitionError
    now = timezone.now()
    if ride.payment_status == Ride.PaymentStatus.DUE:
        ride.payment_status = Ride.PaymentStatus.COLLECTED
        ride.payment_collected_at = now
        ride.save(update_fields=("payment_status", "payment_collected_at", "updated_at"))
    # The return leg is collected from the sender at the pickup, so only once the parcel is back.
    if ride.state == RideState.RETURNED and parcel.return_payment_status == Ride.PaymentStatus.DUE:
        parcel.return_payment_status = Ride.PaymentStatus.COLLECTED
        parcel.save(update_fields=("return_payment_status",))
    _log_step("parcel_payment_collected", ride)
    return ride


@transaction.atomic
def mark_payment_received(*, partner: PartnerProfile, ride_id: UUID) -> Ride:
    """The captain got the cash or UPI. Saying so twice changes nothing."""
    ride = _captain_ride(partner, ride_id)
    if ride.kind == RideKind.PARCEL:
        return _collect_parcel_payment(ride)
    if ride.state != RideState.COMPLETED:
        raise InvalidTransitionError
    if ride.payment_status == Ride.PaymentStatus.COLLECTED:
        return ride
    ride.payment_status = Ride.PaymentStatus.COLLECTED
    ride.payment_collected_at = timezone.now()
    ride.save(update_fields=("payment_status", "payment_collected_at", "updated_at"))
    _log_step("ride_payment_collected", ride)
    return ride


@transaction.atomic
def mark_payment_not_received(*, partner: PartnerProfile, ride_id: UUID) -> Ride:
    """The sender would not pay when the parcel came back: what is still due becomes unpaid, for
    Operations to follow up (D14). Returned parcels only. Saying so twice changes nothing."""
    ride = _captain_ride(partner, ride_id)
    if ride.kind != RideKind.PARCEL or ride.state != RideState.RETURNED:
        raise InvalidTransitionError
    parcel = ride.parcel
    if ride.payment_status == Ride.PaymentStatus.DUE:
        ride.payment_status = Ride.PaymentStatus.UNPAID
        ride.save(update_fields=("payment_status", "updated_at"))
    if parcel.return_payment_status == Ride.PaymentStatus.DUE:
        parcel.return_payment_status = Ride.PaymentStatus.UNPAID
        parcel.save(update_fields=("return_payment_status",))
    _log_step("parcel_payment_not_received", ride)
    return ride


def captain_current_ride(partner: PartnerProfile) -> Ride | None:
    """The ride the captain's app should show: the open one, else a finished one still unpaid
    (so the Collect screen survives an app restart)."""
    rides = Ride.objects.select_related("quote__rate_card", "rider", "parcel").filter(
        captain=partner
    )
    due = Ride.PaymentStatus.DUE
    return (
        rides.filter(state__in=OPEN_RIDE_STATES).first()
        or rides.filter(state=RideState.COMPLETED, payment_status=due)
        .order_by("-completed_at")
        .first()
        # A parcel handed back stays on the screen until the sender has paid or not paid.
        or rides.filter(state=RideState.RETURNED)
        .filter(models.Q(payment_status=due) | models.Q(parcel__return_payment_status=due))
        .order_by("-parcel__returned_at")
        .first()
    )


# --- Cancellations (brief §5.4) ---------------------------------------------------------------

RIDER_CANCEL_REASONS = ("CHANGED_MIND", "CAPTAIN_DELAYED", "WRONG_PICKUP", "OTHER")
CAPTAIN_CANCEL_REASONS = (
    "RIDER_NOT_REACHABLE",
    "VEHICLE_ISSUE",
    "PICKUP_TOO_FAR",
    "OTHER",
    "ITEM_NOT_ALLOWED",
)
#: A parcel the captain refuses at the pickup (D16): it ends cancelled and is never re-dispatched.
ITEM_NOT_ALLOWED = "ITEM_NOT_ALLOWED"
#: The rider may cancel until the trip starts; after that only Operations can.
_RIDER_CANCELLABLE = (
    RideState.BOOKED,
    RideState.SEARCHING,
    RideState.CAPTAIN_ASSIGNED,
    RideState.CAPTAIN_ARRIVED,
)
_CAPTAIN_CANCELLABLE = (RideState.CAPTAIN_ASSIGNED, RideState.CAPTAIN_ARRIVED)


def _cancel(ride: Ride, *, actor: Any, actor_kind: str, reason: str, now: datetime) -> None:
    """Close the ride as cancelled and withdraw any offer still on a captain's screen."""
    ride.offers.filter(status=RideOffer.Status.PENDING).update(
        status=RideOffer.Status.WITHDRAWN, responded_at=now
    )
    ride.cancelled_at = now
    ride.cancelled_by = actor_kind
    ride.cancel_reason = reason
    _transition(
        ride, RideState.CANCELLED, actor=actor, actor_kind=actor_kind, now=now, reason=reason
    )
    ride.save(
        update_fields=("state", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at")
    )
    # A captain who cancels (a refused parcel) needs no notice about their own action.
    captain_user_id = (
        PartnerProfile.objects.filter(pk=ride.captain_id).values_list("user_id", flat=True).first()
        if ride.captain_id is not None and actor_kind != ActorKind.CAPTAIN
        else None
    )
    notify.ride_cancelled(ride, captain_user_id=captain_user_id)
    logger.info(
        "ride_cancelled",
        extra={"ride_id": str(ride.id), "cancelled_by": actor_kind, "reason": reason},
    )


@transaction.atomic
def rider_cancel(*, rider: Any, ride_id: UUID, reason: str) -> Ride:
    """The rider cancels, free in V1, until the trip starts. Cancelling twice changes nothing."""
    ride = Ride.objects.select_for_update().filter(id=ride_id, rider=rider).first()
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    if ride.state == RideState.CANCELLED:
        return ride
    if ride.state not in _RIDER_CANCELLABLE:
        raise InvalidTransitionError
    _cancel(ride, actor=rider, actor_kind=ActorKind.RIDER, reason=reason, now=timezone.now())
    return ride


@transaction.atomic
def captain_cancel(*, partner: PartnerProfile, ride_id: UUID, reason: str) -> None:
    """The captain gives the ride up before the trip. The ride searches again from round 1,
    never offering it back to this captain, and the cancel counts against them in Operations."""
    ride = _captain_ride(partner, ride_id)
    if reason == ITEM_NOT_ALLOWED:
        # Only a parcel, only at the pickup before the code: no charge, and no other captain.
        if ride.kind != RideKind.PARCEL or ride.state != RideState.CAPTAIN_ARRIVED:
            raise InvalidTransitionError
        _cancel(
            ride,
            actor=partner.user,
            actor_kind=ActorKind.CAPTAIN,
            reason=reason,
            now=timezone.now(),
        )
        notify.parcel_item_not_allowed(ride)
        return
    if ride.state not in _CAPTAIN_CANCELLABLE:
        raise InvalidTransitionError
    now = timezone.now()
    # Frees the ride's single ACCEPTED slot for whoever takes it next.
    ride.offers.filter(captain=partner, status=RideOffer.Status.ACCEPTED).update(
        status=RideOffer.Status.WITHDRAWN, responded_at=now
    )
    ride.captain = None
    ride.captain_assigned_at = None
    ride.captain_arrived_at = None
    # otp_attempts stays: the start code belongs to the ride, so a new captain must not get
    # five fresh guesses at the same code.
    ride.dispatch_round = 0
    _transition(
        ride,
        RideState.SEARCHING,
        actor=partner.user,
        actor_kind=ActorKind.CAPTAIN,
        now=now,
        reason=reason,
    )
    ride.save(
        update_fields=(
            "state",
            "captain",
            "captain_assigned_at",
            "captain_arrived_at",
            "dispatch_round",
            "updated_at",
        )
    )
    _schedule_round(ride.id, 1, countdown=0)
    notify.captain_cancelled(ride, now)
    logger.info(
        "ride_captain_cancelled",
        extra={"ride_id": str(ride.id), "partner_id": str(partner.id), "reason": reason},
    )


@transaction.atomic
def operations_cancel(*, operator: Any, ride_id: UUID, reason: str) -> Ride:
    """Operations closes any open or booked ride, including one in trip. Cancelling twice
    changes nothing."""
    ride = Ride.objects.select_for_update().filter(id=ride_id).first()
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    if ride.state == RideState.CANCELLED:
        return ride
    if ride.state not in (*OPEN_RIDE_STATES, RideState.BOOKED):
        raise InvalidTransitionError
    _cancel(
        ride, actor=operator, actor_kind=ActorKind.OPERATIONS, reason=reason, now=timezone.now()
    )
    return ride


def searching_again(ride: Ride) -> bool:
    """A captain cancelled and the ride is looking for another: the rider sees
    "Finding another captain" instead of "Finding your captain"."""
    return (
        ride.state == RideState.SEARCHING
        and RideTransition.objects.filter(
            ride=ride, actor_kind=ActorKind.CAPTAIN, to_state=RideState.SEARCHING
        ).exists()
    )


# --- After the ride: ratings and SOS (brief §5.9) ---------------------------------------------


@transaction.atomic
def rate_ride(*, ride_id: UUID, rides: Any, rater_kind: str, stars: int) -> RideRating:
    """One side rates the other, once, after a completed ride. `rides` is the caller's own rides,
    so anyone else's ride is a 404."""
    ride = rides.select_for_update().filter(id=ride_id).first()
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    if ride.state != RideState.COMPLETED:
        raise InvalidTransitionError
    try:
        with transaction.atomic():
            rating = RideRating.objects.create(ride=ride, rater_kind=rater_kind, stars=stars)
    except IntegrityError as exc:
        # One rating per side: the database refuses the second.
        raise InvalidTransitionError from exc
    logger.info("ride_rated", extra={"ride_id": str(ride.id), "rater": rater_kind, "stars": stars})
    return rating


@transaction.atomic
def raise_sos(
    *,
    ride_id: UUID,
    rides: Any,
    raised_by: Any,
    latitude: Any | None,
    longitude: Any | None,
) -> RideSosEvent:
    """An SOS on a live ride. Never refused for lack of a location. Pressing it again while one is
    open returns that one, so a panicked double tap is one alert, not two.

    Where the phone sent no position, the ride's captain's last ping is used if there is one:
    rider and captain are in the same place from pickup on.
    """
    ride = rides.select_for_update().filter(id=ride_id).first()
    if ride is None:
        raise NotFound("We couldn't find this ride.")
    if ride.state not in OPEN_RIDE_STATES:
        raise InvalidTransitionError
    open_sos = RideSosEvent.objects.filter(
        ride=ride, raised_by=raised_by, status=RideSosEvent.Status.OPEN
    ).first()
    if open_sos is not None:
        return open_sos

    if latitude is None and ride.captain_id is not None:
        try:
            ping = location.last_position(ride.captain_id)
        except location.LocationStoreError:
            ping = None
        if ping is not None:
            latitude = Decimal(ping["latitude"]).quantize(Decimal("0.000001"))
            longitude = Decimal(ping["longitude"]).quantize(Decimal("0.000001"))
    sos = RideSosEvent.objects.create(
        ride=ride, raised_by=raised_by, latitude=latitude, longitude=longitude
    )
    notify.sos_raised(sos, raised_by_kind="rider" if raised_by.pk == ride.rider_id else "captain")
    # No coordinates in the log: they are someone's exact whereabouts.
    logger.warning(
        "ride_sos_raised",
        extra={"ride_id": str(ride.id), "sos_id": str(sos.id), "raised_by": str(raised_by.pk)},
    )
    return sos


@transaction.atomic
def resolve_sos(*, operator: Any, sos_id: UUID, note: str) -> RideSosEvent:
    """Operations closes an SOS with what they did. Resolving it again changes nothing."""
    sos = RideSosEvent.objects.select_for_update().filter(id=sos_id).first()
    if sos is None:
        raise NotFound("We couldn't find this SOS.")
    if sos.status == RideSosEvent.Status.RESOLVED:
        return sos
    sos.status = RideSosEvent.Status.RESOLVED
    sos.resolved_by = operator
    sos.resolved_at = timezone.now()
    sos.resolution_note = note
    sos.save(update_fields=("status", "resolved_by", "resolved_at", "resolution_note"))
    logger.info("ride_sos_resolved", extra={"sos_id": str(sos.id), "actor_id": str(operator.pk)})
    return sos

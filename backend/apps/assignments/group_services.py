"""Autonomous, unit-scoped dispatch for multi-unit Booking Groups."""

import logging
import math
from datetime import datetime, timedelta
from uuid import UUID

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from psycopg.types.range import Range

from apps.assignments.exceptions import OfferReservationConflictApiError
from apps.assignments.models import AssignmentAttempt, PartnerOffer, Reservation
from apps.assignments.ranking import (
    ExclusionReason,
    evaluate_unit_candidates,
    is_same_day_unit,
    unit_variant_ids,
)
from apps.carts.exceptions import BookingGroupConflictApiError
from apps.carts.models import BookingGroup, CheckoutSession, FulfilmentUnit
from apps.commerce.models import Booking, PaymentAttempt
from apps.locations.pauses import is_area_paused
from apps.mobile import offer_cards
from apps.notifications.services import request_notification
from apps.partners.models import PartnerProfile
from apps.pricing.visit_price import commission_paise as visit_commission_paise
from apps.pricing.visit_price import earning_base_paise

logger = logging.getLogger(__name__)

GROUP_TERMINAL_STATUSES = (
    BookingGroup.Status.BOOKED,
    BookingGroup.Status.COMPLETED,
    BookingGroup.Status.REPLAN_REQUIRED,
    BookingGroup.Status.CANCELLED,
    BookingGroup.Status.EXPIRED,
    BookingGroup.Status.FAILED,
)


def _assert_offer_available(*, partner: PartnerProfile, unit: FulfilmentUnit) -> None:
    if not is_area_paused(unit.service_area):
        ranking = evaluate_unit_candidates(unit, accepting=partner.id)
        if ranking.ordered:
            return
        if any(ExclusionReason.ALREADY_BOOKED in row.exclusions for row in ranking.evaluations):
            raise OfferReservationConflictApiError
    raise ValueError("You are no longer available for this Fulfilment Unit.")


def _unit_awaits_booking_recovery(unit: FulfilmentUnit) -> bool:
    """Whether this unit's Booking is waiting for a replacement Partner.

    Read from the `Booking` rather than from `unit.status`, because the unit's status is a
    *projection* of the Booking's (`fulfilment.services.UNIT_STATUS_BY_BOOKING_STATUS`) and the
    dispatch path overwrites it directly on the way past — `HELD` when a candidate accepts,
    `MATCHING` when one declines. Reading the projection meant a recovery stopped looking like
    one as soon as the first candidate answered.
    """

    return Booking.objects.filter(
        fulfilment_unit=unit,
        status=Booking.Status.RECOVERY_REQUIRED,
    ).exists()


def _is_post_booking_recovery(group: BookingGroup, unit: FulfilmentUnit) -> bool:
    """A `BOOKED` group is terminal for the pre-payment dispatch sweep, but not for replacing a
    Partner who released after payment — the manual-offer / accept / commit path stays open for
    that one case, and `fulfilment.replacement` drives it automatically.

    The first offer of a recovery was never the problem: the unit still reads `RECOVERY_REQUIRED`
    when it is created. The *second* was. A declined candidate left the unit `MATCHING`, so the
    chain to the next candidate asked this question and was told no — and the search went silent
    after one refusal.
    """

    return group.status == BookingGroup.Status.BOOKED and _unit_awaits_booking_recovery(unit)


def _blocks_offer_action(group: BookingGroup, unit: FulfilmentUnit) -> bool:
    if group.status not in GROUP_TERMINAL_STATUSES:
        return False
    return not _is_post_booking_recovery(group, unit)


def _eligible_candidates(unit: FulfilmentUnit) -> list[PartnerProfile]:
    """The ordered, offerable candidates — the same evaluation Operations reads back."""

    return list(evaluate_unit_candidates(unit).ordered)


def _set_unit_status(unit: FulfilmentUnit, status: str) -> None:
    if unit.status == status:
        return
    if _unit_awaits_booking_recovery(unit):
        # While a Booking waits for a replacement, its unit reads `RECOVERY_REQUIRED` and
        # nothing on the dispatch path may say otherwise. `HELD` and `MATCHING` describe a
        # unit hunting its *first* Partner before anyone has paid; writing either here tells
        # the Customer's screen the visit is unbooked, and tells the next dispatch pass this
        # is not a recovery. The Booking's own transition sets the projection back through
        # `fulfilment.services.apply_transition` when the replacement lands.
        return
    unit.status = status
    unit.version += 1
    unit.save(update_fields=("status", "version", "updated_at"))


def _set_group_status(group: BookingGroup, status: str) -> None:
    if group.status == status:
        return
    group.status = status
    group.version += 1
    group.save(update_fields=("status", "version", "updated_at"))


#: Offer statuses that still bind a Partner to a unit, and so must not survive the
#: group being compensated. `COMMITTED` belongs here: compensation released its
#: reservation and failed its unit, so leaving the offer `COMMITTED` left the Partner
#: holding a job for a booking that no longer exists — and `COMMITTED` is not one of
#: the statuses the offer list filters out, so they could still see it.
LIVE_OFFER_STATUSES = (
    PartnerOffer.Status.OFFERED,
    PartnerOffer.Status.ACCEPTED_PENDING_UNDO,
    PartnerOffer.Status.COMMITTED,
)


def _notify_lost_commitments(group: BookingGroup, *, terminal_status: str) -> None:
    """Tell every Partner who was holding work in this group that it is gone.

    Keyed on live *reservations* rather than on offers, because that is the one set
    that covers both commitment mechanisms: the same-day offer path holds one from
    `accept_unit_offer`, and the advance path holds one from `directly_assign`, which
    creates no offer at all. A merely `OFFERED` Partner has no reservation and gets
    nothing — they never took the job, so "your job was cancelled" would be a lie.

    `partner.job_cancelled` has been declared transactional since notifications were
    built and was never fired by anything. `directly_assign` tells a Partner the job
    is theirs; nothing told them when it stopped being theirs.

    One query for the whole group, then one `request_notification` per lost unit.
    Compensation is terminal and runs once per group, so this is not a hot path.
    """

    held = Reservation.objects.filter(
        fulfilment_unit__booking_group=group,
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
    ).select_related("fulfilment_unit", "partner")
    for reservation in held:
        unit = reservation.fulfilment_unit
        if unit is None:
            # `Reservation.fulfilment_unit` is nullable for the legacy checkout-scoped
            # path; filtering on `fulfilment_unit__booking_group` already excludes
            # those rows, so this only narrows the type.
            continue
        request_notification(
            recipient_id=reservation.partner.user_id,
            purpose="partner.job_cancelled",
            channel="PUSH",
            audience="PARTNER",
            template_code="partner_job_cancelled",
            context={
                "fulfilment_unit_id": str(unit.id),
                "requested_start": unit.requested_start.isoformat(),
                "reason": terminal_status,
                # For its SMS copy (`channel_plan.PUSH_NOTICE_VALUES`): which job, and when.
                "service": _unit_service(unit),
                "when": _local_when(unit.requested_start),
            },
            idempotency_key=f"unit-cancelled:{unit.id}:{reservation.partner_id}",
        )


def _unit_service(unit: FulfilmentUnit) -> str:
    first = unit.lines.filter(kind="SERVICE").order_by("position").first()
    return first.label if first is not None and first.label else "your job"


_NOON = 12


def _local_when(at: datetime) -> str:
    """'Tue 2 Dec, 9:00 am', as every other booking message writes a time."""

    local = timezone.localtime(at)
    hour = local.hour % _NOON or _NOON
    meridiem = "am" if local.hour < _NOON else "pm"
    return f"{local:%a} {local.day} {local:%b}, {hour}:{local.minute:02d} {meridiem}"


def _compensate_group(group: BookingGroup, *, terminal_status: str) -> None:
    now = timezone.now()
    # Before anything is released, while the rows still say who held what.
    _notify_lost_commitments(group, terminal_status=terminal_status)
    Reservation.objects.select_for_update().filter(
        fulfilment_unit__booking_group=group,
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
    ).update(status=Reservation.Status.RELEASED, released_at=now)
    PartnerOffer.objects.select_for_update().filter(
        fulfilment_unit__booking_group=group,
        status__in=LIVE_OFFER_STATUSES,
    ).update(status=PartnerOffer.Status.REVOKED, responded_at=now)
    for unit in group.units.select_for_update().exclude(
        status__in=(FulfilmentUnit.Status.CANCELLED, FulfilmentUnit.Status.COMPLETED)
    ):
        _set_unit_status(
            unit,
            FulfilmentUnit.Status.CANCELLED
            if terminal_status == BookingGroup.Status.CANCELLED
            else FulfilmentUnit.Status.FAILED,
        )
    _set_group_status(group, terminal_status)
    if terminal_status == BookingGroup.Status.CANCELLED:
        checkout_status = CheckoutSession.Status.CANCELLED
    elif terminal_status == BookingGroup.Status.REPLAN_REQUIRED:
        checkout_status = CheckoutSession.Status.REPLAN_REQUIRED
    else:
        checkout_status = CheckoutSession.Status.EXPIRED
    CheckoutSession.objects.filter(booking_group=group).update(status=checkout_status)


def _reconcile_when_offer_lapses(group_id: UUID, deadline: datetime) -> None:
    """Move to the next candidate when this offer lapses, not up to one sweep later.

    The ten-second `reconcile-booking-group-dispatch` beat stays the safety net; this only makes
    a 30-second offer last 30 seconds. Reconciling is idempotent under the group lock, so an
    early, late or duplicate run changes nothing it should not.
    """
    countdown = max(1, math.ceil((deadline - timezone.now()).total_seconds()) + 1)

    def _schedule() -> None:
        from apps.assignments.tasks import reconcile_one_booking_group_dispatch  # noqa: PLC0415

        try:
            reconcile_one_booking_group_dispatch.apply_async(
                args=[str(group_id)], countdown=countdown
            )
        except Exception:
            logger.warning("offer_lapse_enqueue_failed", extra={"group_id": str(group_id)})

    transaction.on_commit(_schedule)


def _offer_deadline(
    *,
    group: BookingGroup,
    unit: FulfilmentUnit,
    post_booking_recovery: bool,
    offer_ttl_seconds: int | None,
) -> datetime:
    """30 seconds for an instant offer, never past the customer's search deadline.

    `offer_ttl_seconds` is the only thing a caller may shorten, and only a post-booking
    replacement search passes it (`fulfilment.replacement`). It moves the clock and nothing else.
    """
    default_ttl = (
        settings.M1_INSTANT_OFFER_TIMEOUT_SECONDS
        if not post_booking_recovery and is_same_day_unit(unit=unit)
        else settings.M1_PARTNER_OFFER_TIMEOUT_SECONDS
    )
    ttl_seconds = default_ttl if offer_ttl_seconds is None else offer_ttl_seconds
    offer_timeout = timezone.now() + timedelta(seconds=ttl_seconds)
    if post_booking_recovery:
        # A `BOOKED` group's own `expires_at` is its long-past checkout deadline, not a bound
        # that should ever cap a post-booking recovery offer.
        return offer_timeout
    deadline = min(group.expires_at, offer_timeout)
    _reconcile_when_offer_lapses(group.id, deadline)
    return deadline


def _create_offer(
    *,
    group: BookingGroup,
    unit: FulfilmentUnit,
    selected_candidate: PartnerProfile | None = None,
    offer_ttl_seconds: int | None = None,
) -> PartnerOffer | None:
    post_booking_recovery = _is_post_booking_recovery(group, unit)
    if _blocks_offer_action(group, unit):
        return None
    attempt_count = AssignmentAttempt.objects.filter(fulfilment_unit=unit).count()
    if is_area_paused(unit.service_area):
        if not post_booking_recovery:
            _compensate_group(group, terminal_status=BookingGroup.Status.REPLAN_REQUIRED)
        return None
    if not post_booking_recovery and group.expires_at <= timezone.now():
        _compensate_group(group, terminal_status=BookingGroup.Status.EXPIRED)
        return None
    if (
        post_booking_recovery or not is_same_day_unit(unit=unit)
    ) and attempt_count >= settings.M1_PARTNER_SEARCH_CANDIDATE_LIMIT:
        # A stuck post-booking recovery leaves this one unit for Operations to retry or cancel
        # by hand — the group's other, already-fulfilled units are never mass-compensated for it.
        if not post_booking_recovery:
            _compensate_group(group, terminal_status=BookingGroup.Status.REPLAN_REQUIRED)
        return None
    ranking = evaluate_unit_candidates(unit)
    candidates = list(ranking.ordered)
    if not candidates:
        if not post_booking_recovery:
            _compensate_group(group, terminal_status=BookingGroup.Status.REPLAN_REQUIRED)
        return None
    candidate = selected_candidate or candidates[0]
    if candidate not in candidates:
        raise ValueError("The selected Partner is not eligible for this Fulfilment Unit.")
    attempt = AssignmentAttempt.objects.create(
        fulfilment_unit=unit,
        candidate=candidate,
        rank=attempt_count + 1,
        eligibility_snapshot={
            "service_area_id": str(unit.service_area_id),
            "variant_ids": [str(value) for value in unit_variant_ids(unit)],
            "requested_start": unit.requested_start.isoformat(),
            "estimated_duration_minutes": unit.estimated_duration_minutes,
        },
        ranking_snapshot=ranking.provenance(unit=unit, selected=candidate),
    )
    deadline = _offer_deadline(
        group=group,
        unit=unit,
        post_booking_recovery=post_booking_recovery,
        offer_ttl_seconds=offer_ttl_seconds,
    )
    pricing = unit.quote_unit.quote.pricing_policy_snapshot
    # The Partner is offered, and commission is taken from, the job's value without any GST
    # inside it (none, when the GST was added on top): the same figure `apps.payouts.services`
    # settles at, from the same shared rule.
    gross_paise = earning_base_paise(
        work_paise=(
            unit.quote_unit.task_subtotal_paise + unit.quote_unit.minimum_visit_adjustment_paise
        ),
        policy=pricing,
    )
    commission_paise = visit_commission_paise(base_paise=gross_paise, policy=pricing)
    service_lines: list[dict[str, object]] = []
    requirements: set[str] = set()
    for line in unit.lines.filter(kind="SERVICE").order_by("position"):
        service_lines.append(
            {
                "line_id": str(line.id),
                "service_label": line.label,
                "quantity": line.quantity,
                "scope": line.snapshot.get("scope", {}),
            }
        )
        configuration = line.snapshot.get("configuration", {})
        if isinstance(configuration, dict):
            equipment = configuration.get("required_equipment", [])
            if isinstance(equipment, list):
                requirements.update(str(value) for value in equipment)
    offer = PartnerOffer.objects.create(
        fulfilment_unit=unit,
        partner=candidate,
        attempt=attempt,
        expires_at=deadline,
        partner_projection_snapshot={
            "approximate_area": unit.service_area.name,
            "service_lines": service_lines,
            "requirements": sorted(requirements),
            "estimated_gross": {
                "amount_paise": gross_paise,
                "currency": unit.currency,
            },
            "commission": {
                "amount_paise": commission_paise,
                "currency": unit.currency,
            },
            "estimated_net": {
                "amount_paise": gross_paise - commission_paise,
                "currency": unit.currency,
            },
        },
    )
    # The published `partner.offer_created` event contract. Documented in
    # `contracts/proposals/partner-offer-events.md`; the SSE stream in
    # `apps.notifications.streaming` serialises exactly this `context` dict as its
    # `offer_created` frame, and the Partner app reads these four keys. Adding a key
    # here is additive; renaming or removing one is a contract change.
    #
    #     {"offer_id": uuid, "fulfilment_unit_id": uuid,
    #      "requested_start": iso8601, "expires_at": iso8601,
    #      "service_label": str, "area": str, "net_paise": int}
    #
    # The last three (additive) are what the phone's job alert shows, so a Partner
    # can decide from the lock screen: the same facts the offer card shows, never the
    # Customer's name or address.
    #
    # Keyed on the offer, not the unit: a redispatched unit gets a genuinely new
    # offer with a new deadline, and that is a new thing to be told about.
    first_label = str(service_lines[0]["service_label"]) if service_lines else ""
    service_label = (
        f"{first_label} +{len(service_lines) - 1} more" if len(service_lines) > 1 else first_label
    )
    context: dict[str, object] = {
        "offer_id": str(offer.id),
        "fulfilment_unit_id": str(unit.id),
        "requested_start": unit.requested_start.isoformat(),
        "expires_at": offer.expires_at.isoformat(),
        "service_label": service_label,
        "area": unit.service_area.name,
        "net_paise": gross_paise - commission_paise,
    }
    # The card the phone draws for this offer (partner app 1.5.3): the same facts as the offer
    # card in the app. An Instant booking gets the Instant card.
    offer_cards.attach_card(
        context,
        offer_cards.job_card(
            instant=group.booking_mode == BookingGroup.BookingMode.INSTANT,
            lines=[
                (str(line["service_label"]), int(str(line["quantity"]))) for line in service_lines
            ],
            area=unit.service_area.name,
            starts_at=unit.requested_start,
            duration_minutes=unit.estimated_duration_minutes,
            gross_paise=gross_paise,
            fee_paise=commission_paise,
            now=timezone.now(),
        ),
    )
    request_notification(
        recipient_id=candidate.user_id,
        purpose="partner.offer_created",
        channel="PUSH",
        audience="PARTNER",
        template_code="partner_offer_created",
        context=context,
        idempotency_key=f"offer-created:{offer.id}",
    )
    return offer


@transaction.atomic
def create_manual_unit_offer(*, unit_id: UUID, partner_id: UUID) -> PartnerOffer:
    group_id = FulfilmentUnit.objects.values_list("booking_group_id", flat=True).get(id=unit_id)
    group = BookingGroup.objects.select_for_update().get(id=group_id)
    unit = (
        FulfilmentUnit.objects.select_for_update()
        .select_related("service_area", "quote_unit__quote")
        .get(id=unit_id)
    )
    if _blocks_offer_action(group, unit) or unit.status not in (
        FulfilmentUnit.Status.MATCHING,
        FulfilmentUnit.Status.RECOVERY_REQUIRED,
    ):
        raise ValueError("This Fulfilment Unit is not searching for a Partner.")
    if PartnerOffer.objects.filter(
        fulfilment_unit=unit,
        status__in=(PartnerOffer.Status.OFFERED, PartnerOffer.Status.ACCEPTED_PENDING_UNDO),
    ).exists():
        raise ValueError("Resolve the current Fulfilment Unit offer before creating another.")
    partner = PartnerProfile.objects.get(id=partner_id)
    offer = _create_offer(group=group, unit=unit, selected_candidate=partner)
    if offer is None:
        raise ValueError("No offer could be created for this Fulfilment Unit.")
    return offer


def _unit_is_partner_committed(unit: FulfilmentUnit) -> bool:
    """Whether a unit has a Partner locked in for payment — offer-commit or direct assign.

    Same-day path: a `COMMITTED` offer. Advance path: a live reservation with no offer
    round-trip in flight. An accepted-but-not-committed offer still has a live offer
    status, so it is not treated as committed here.
    """

    if PartnerOffer.objects.filter(
        fulfilment_unit=unit,
        status=PartnerOffer.Status.COMMITTED,
    ).exists():
        return True
    has_live_offer = PartnerOffer.objects.filter(
        fulfilment_unit=unit,
        status__in=(
            PartnerOffer.Status.OFFERED,
            PartnerOffer.Status.ACCEPTED_PENDING_UNDO,
        ),
    ).exists()
    if has_live_offer:
        return False
    return Reservation.objects.filter(
        fulfilment_unit=unit,
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
    ).exists()


def _sync_group_state(group: BookingGroup) -> None:
    units = list(group.units.all())
    if not units or group.status in GROUP_TERMINAL_STATUSES:
        return
    committed_units = {unit.id for unit in units if _unit_is_partner_committed(unit)}
    if len(committed_units) == len(units):
        for unit in units:
            _set_unit_status(unit, FulfilmentUnit.Status.PAYMENT_PENDING)
        _set_group_status(group, BookingGroup.Status.PAYMENT_PENDING)
        checkout = CheckoutSession.objects.select_for_update().get(booking_group=group)
        reservation_expiries = Reservation.objects.filter(
            fulfilment_unit__booking_group=group,
            status=Reservation.Status.TENTATIVE,
        ).values_list("expires_at", flat=True)
        checkout.status = CheckoutSession.Status.PARTNER_COMMITTED
        checkout.expires_at = min(reservation_expiries)
        checkout.version += 1
        checkout.save(update_fields=("status", "expires_at", "version"))
        return
    held = sum(unit.status == FulfilmentUnit.Status.HELD for unit in units)
    if held == len(units):
        _set_group_status(group, BookingGroup.Status.ALL_UNITS_HELD)
    elif held:
        _set_group_status(group, BookingGroup.Status.PARTIALLY_HELD)
    else:
        _set_group_status(group, BookingGroup.Status.MATCHING)


def dispatch_unit(
    *,
    group: BookingGroup,
    unit: FulfilmentUnit,
    offer_ttl_seconds: int | None = None,
) -> PartnerOffer | Reservation | None:
    """Offer instant units and reserve scheduled units directly, including replacements."""
    if is_same_day_unit(unit=unit):
        return _create_offer(group=group, unit=unit, offer_ttl_seconds=offer_ttl_seconds)
    return directly_assign(unit=unit)


def directly_assign(*, unit: FulfilmentUnit) -> Reservation | None:
    """Lock the best-ranked eligible Partner onto an advance unit without an offer round-trip.

    Writes a `TENTATIVE` reservation with the payment-window expiry — the same hold the
    offer-commit path leaves before payment. `CONFIRMED` is reserved for post-payment
    capacity confirmation in `commerce.services`; writing it here would break initiate-payment.
    """

    group = unit.booking_group
    if _blocks_offer_action(group, unit):
        return None
    post_booking_recovery = _is_post_booking_recovery(group, unit)
    if is_area_paused(unit.service_area):
        if not post_booking_recovery:
            _compensate_group(group, terminal_status=BookingGroup.Status.REPLAN_REQUIRED)
        return None
    ranking = evaluate_unit_candidates(unit)
    candidates = list(ranking.ordered)
    if not candidates:
        if not post_booking_recovery:
            _compensate_group(group, terminal_status=BookingGroup.Status.REPLAN_REQUIRED)
        return None
    now = timezone.now()
    occupied = Range(
        unit.requested_start,
        unit.requested_start
        + timedelta(minutes=unit.estimated_duration_minutes + settings.M1_TURNAROUND_MINUTES),
        "[)",
    )
    for candidate in candidates:
        attempt_count = AssignmentAttempt.objects.filter(fulfilment_unit=unit).count()
        if attempt_count >= settings.M1_PARTNER_SEARCH_CANDIDATE_LIMIT:
            break
        AssignmentAttempt.objects.create(
            fulfilment_unit=unit,
            candidate=candidate,
            rank=attempt_count + 1,
            eligibility_snapshot={
                "service_area_id": str(unit.service_area_id),
                "variant_ids": [str(value) for value in unit_variant_ids(unit)],
                "requested_start": unit.requested_start.isoformat(),
                "estimated_duration_minutes": unit.estimated_duration_minutes,
                "commitment": "direct_assignment",
            },
            ranking_snapshot=ranking.provenance(unit=unit, selected=candidate),
        )
        # A savepoint, not a bare try: the caller's transaction is still open, and an
        # `IntegrityError` from the exclusion constraint aborts it outright unless the insert
        # ran in its own savepoint. Without one, falling through to the next candidate raised
        # `TransactionManagementError` on its first query and rolled the whole dispatch back.
        # Ranking already skips Partners holding the slot; this covers the race where one
        # takes it between ranking and insert.
        try:
            with transaction.atomic():
                reservation = Reservation.objects.create(
                    fulfilment_unit=unit,
                    partner=candidate,
                    occupied_range=occupied,
                    expires_at=now + timedelta(seconds=settings.M1_BOOKING_HOLD_SECONDS),
                    status=Reservation.Status.TENTATIVE,
                )
        except IntegrityError:
            continue
        _set_unit_status(unit, FulfilmentUnit.Status.HELD)
        _sync_group_state(group)
        if not post_booking_recovery:
            # Before payment: "a customer is booking you, we will confirm once they pay". A
            # replacement on a paid booking is told "the customer has paid" instead, when the
            # booking adopts this hold (`recovery_services.adopt_replacement_reservation`).
            request_notification(
                recipient_id=candidate.user_id,
                purpose="partner.job_assigned",
                channel="PUSH",
                audience="PARTNER",
                template_code="partner_job_assigned",
                context={
                    "fulfilment_unit_id": str(unit.id),
                    "requested_start": unit.requested_start.isoformat(),
                },
                idempotency_key=f"direct-assign:{unit.id}:{candidate.id}",
            )
        return reservation
    if not post_booking_recovery:
        _compensate_group(group, terminal_status=BookingGroup.Status.REPLAN_REQUIRED)
    return None


@transaction.atomic
def start_group_dispatch(*, group_id: UUID) -> BookingGroup:
    group = BookingGroup.objects.select_for_update().get(id=group_id)
    if group.status != BookingGroup.Status.CONFIRMED:
        return group
    if group.expires_at <= timezone.now():
        _compensate_group(group, terminal_status=BookingGroup.Status.EXPIRED)
        return group
    _set_group_status(group, BookingGroup.Status.MATCHING)
    CheckoutSession.objects.filter(booking_group=group).update(
        status=CheckoutSession.Status.FINDING_PARTNER
    )
    units = list(
        group.units.select_for_update().select_related("service_area", "quote_unit__quote")
    )
    for unit in units:
        _set_unit_status(unit, FulfilmentUnit.Status.MATCHING)
        if dispatch_unit(group=group, unit=unit) is None:
            break
    group.refresh_from_db()
    return group


def _locked_offer_context(offer_id: UUID) -> tuple[BookingGroup, FulfilmentUnit, PartnerOffer]:
    group_id = PartnerOffer.objects.values_list("fulfilment_unit__booking_group_id", flat=True).get(
        id=offer_id
    )
    if group_id is None:
        raise ValueError("This is not a Fulfilment Unit offer.")
    group = BookingGroup.objects.select_for_update().get(id=group_id)
    unit = (
        FulfilmentUnit.objects.select_for_update()
        .select_related("service_area", "quote_unit__quote")
        .get(offers__id=offer_id)
    )
    offer = PartnerOffer.objects.select_for_update().get(id=offer_id)
    return group, unit, offer


@transaction.atomic
def accept_unit_offer(*, offer_id: UUID, partner: PartnerProfile) -> PartnerOffer:
    group, unit, offer = _locked_offer_context(offer_id)
    if offer.partner_id != partner.id:
        raise PermissionError("This offer belongs to another Partner.")
    now = timezone.now()
    if (
        _blocks_offer_action(group, unit)
        or offer.status != PartnerOffer.Status.OFFERED
        or offer.expires_at <= now
    ):
        raise ValueError("This offer is no longer available to accept.")
    _assert_offer_available(partner=partner, unit=unit)
    occupied = Range(
        unit.requested_start,
        unit.requested_start
        + timedelta(minutes=unit.estimated_duration_minutes + settings.M1_TURNAROUND_MINUTES),
        "[)",
    )
    try:
        reservation = Reservation.objects.create(
            fulfilment_unit=unit,
            partner=partner,
            occupied_range=occupied,
            expires_at=now + timedelta(seconds=settings.M1_PARTNER_UNDO_TIMEOUT_SECONDS),
        )
    except IntegrityError as exc:
        # A distinct refusal: the capacity was taken, the offer did not expire.
        raise OfferReservationConflictApiError from exc
    # Accepting is final (owner decision, 5 November 2026). The two-minute undo window cost the
    # Partner a second tap and kept the Customer waiting for no one; a Partner who cannot make
    # it hands the job back from the job screen instead. The offer passes through
    # `ACCEPTED_PENDING_UNDO` only inside this transaction, so the commit path stays the one
    # place that turns an accepted offer into a held job.
    offer.status = PartnerOffer.Status.ACCEPTED_PENDING_UNDO
    offer.reservation = reservation
    offer.undo_deadline = now
    offer.responded_at = now
    offer.save(update_fields=("status", "reservation", "undo_deadline", "responded_at"))
    return _commit_locked_unit_offer(group, unit, offer)


def _commit_locked_unit_offer(
    group: BookingGroup,
    unit: FulfilmentUnit,
    offer: PartnerOffer,
) -> PartnerOffer:
    if offer.status != PartnerOffer.Status.ACCEPTED_PENDING_UNDO or offer.reservation_id is None:
        raise ValueError("This Fulfilment Unit offer cannot be committed.")
    offer.status = PartnerOffer.Status.COMMITTED
    offer.save(update_fields=("status",))
    if _is_post_booking_recovery(group, unit):
        # Committing *is* the recovery. There is no payment window to extend the hold through —
        # the money was captured at the original checkout — and no operator waiting to press a
        # second button, which is what the manual flow relied on. Imported here rather than at
        # module scope: `fulfilment.recovery_services` imports this module.
        from apps.fulfilment.recovery_services import adopt_replacement_reservation  # noqa: PLC0415

        booking_id = Booking.objects.values_list("id", flat=True).get(
            fulfilment_unit=unit,
            status=Booking.Status.RECOVERY_REQUIRED,
        )
        adopt_replacement_reservation(
            booking_id=booking_id,
            reservation_id=offer.reservation_id,
            context={"offer_id": str(offer.id)},
        )
        return offer
    reservation = Reservation.objects.select_for_update().get(id=offer.reservation_id)
    reservation.expires_at = timezone.now() + timedelta(seconds=settings.M1_BOOKING_HOLD_SECONDS)
    reservation.save(update_fields=("expires_at",))
    _set_unit_status(unit, FulfilmentUnit.Status.HELD)
    _sync_group_state(group)
    return offer


@transaction.atomic
def commit_unit_offer(*, offer_id: UUID, partner: PartnerProfile | None = None) -> PartnerOffer:
    """Locks in an accepted offer.

    ## Why a Partner may commit inside their own undo window

    The undo window exists to protect **the Partner**: it is their grace period,
    and nobody else's. A Partner pressing "Commit now" is waiving their own
    remaining protection, which is exactly what the control is for — and the only
    time anyone would ever press it is while the window is still open. Refusing it
    then made the button unusable for its whole lifetime.

    The waiver is personal, so it is gated on `partner`. An **unattributed**
    commit — the system deciding on the Partner's behalf — still has to wait the
    window out, because closing someone else's grace period early is precisely
    what the deadline is there to prevent. The reconciler never reaches this
    function anyway: it enforces `undo_deadline <= now` at its own call site and
    goes straight to `_commit_locked_unit_offer`.
    """
    group, unit, offer = _locked_offer_context(offer_id)
    if partner is not None and offer.partner_id != partner.id:
        raise PermissionError("This offer belongs to another Partner.")
    # Accepting commits, so an app version that still sends "Commit now" after accepting is
    # asking for what already happened. Answer with the committed offer instead of a refusal.
    if offer.status == PartnerOffer.Status.COMMITTED:
        return offer
    if offer.undo_deadline is None:
        raise ValueError("This Fulfilment Unit offer cannot be committed.")
    if partner is None and offer.undo_deadline > timezone.now():
        raise ValueError("The Partner undo window is still open.")
    return _commit_locked_unit_offer(group, unit, offer)


@transaction.atomic
def decline_or_undo_unit_offer(
    *, offer_id: UUID, partner: PartnerProfile, undo: bool
) -> PartnerOffer | None:
    group, unit, offer = _locked_offer_context(offer_id)
    if offer.partner_id != partner.id:
        raise PermissionError("This offer belongs to another Partner.")
    expected = PartnerOffer.Status.ACCEPTED_PENDING_UNDO if undo else PartnerOffer.Status.OFFERED
    if offer.status != expected:
        raise ValueError("This Fulfilment Unit offer cannot be changed.")
    offer.status = PartnerOffer.Status.UNDONE if undo else PartnerOffer.Status.DECLINED
    offer.responded_at = timezone.now()
    offer.save(update_fields=("status", "responded_at"))
    if offer.reservation_id is not None:
        Reservation.objects.select_for_update().get(id=offer.reservation_id).release()
    _set_unit_status(unit, FulfilmentUnit.Status.MATCHING)
    _sync_group_state(group)
    return _create_offer(group=group, unit=unit)


@transaction.atomic
def reconcile_group_dispatch(*, group_id: UUID) -> BookingGroup:
    group = BookingGroup.objects.select_for_update().get(id=group_id)
    if group.status in GROUP_TERMINAL_STATUSES:
        return group
    now = timezone.now()
    if group.status == BookingGroup.Status.PAYMENT_PENDING:
        if Reservation.objects.filter(
            fulfilment_unit__booking_group=group,
            status=Reservation.Status.TENTATIVE,
            expires_at__lte=now,
        ).exists():
            _compensate_group(group, terminal_status=BookingGroup.Status.EXPIRED)
        return group
    if group.expires_at <= now:
        _compensate_group(group, terminal_status=BookingGroup.Status.EXPIRED)
        return group
    units = list(
        group.units.select_for_update().select_related("service_area", "quote_unit__quote")
    )
    for unit in units:
        offer = (
            PartnerOffer.objects.select_for_update()
            .filter(
                fulfilment_unit=unit,
                status__in=(
                    PartnerOffer.Status.OFFERED,
                    PartnerOffer.Status.ACCEPTED_PENDING_UNDO,
                ),
            )
            .first()
        )
        if offer is None and unit.status == FulfilmentUnit.Status.MATCHING:
            dispatch_unit(group=group, unit=unit)
        elif offer is not None and (
            offer.status == PartnerOffer.Status.OFFERED and offer.expires_at <= now
        ):
            # An offer in an area Operations paused could not be accepted (`_assert_offer_available`
            # refuses it): the platform took it back, so it is not the partner's miss.
            paused = is_area_paused(unit.service_area)
            offer.status = PartnerOffer.Status.REVOKED if paused else PartnerOffer.Status.EXPIRED
            offer.responded_at = now
            offer.save(update_fields=("status", "responded_at"))
            if not paused:
                # A Partner online in the background who lets offers lapse stops being offered
                # work, before the next candidate is chosen.
                from apps.partners.services.presence import (  # noqa: PLC0415
                    end_presence_after_missed_offers,
                )

                end_presence_after_missed_offers(partner_id=offer.partner_id)
            _create_offer(group=group, unit=unit)
        elif (
            offer is not None
            and offer.status == PartnerOffer.Status.ACCEPTED_PENDING_UNDO
            and offer.undo_deadline is not None
            and offer.undo_deadline <= now
        ):
            _commit_locked_unit_offer(group, unit, offer)
        if group.status in GROUP_TERMINAL_STATUSES:
            break
    group.refresh_from_db()
    return group


#: A payment attempt the Customer may still complete at the gateway.
_OPEN_PAYMENT_STATUSES = (
    PaymentAttempt.Status.PROVIDER_PENDING,
    PaymentAttempt.Status.CREATED,
    PaymentAttempt.Status.AUTHORIZED,
)


def _void_open_payment_attempts(
    *, group: BookingGroup, already_locked: list[PaymentAttempt]
) -> None:
    """Expire every payment attempt still open on a group being cancelled, releasing its funding.

    The gateway cannot be told to stop a Customer who already has Checkout open, so this does not
    pretend to. What it guarantees is the local side: the attempt stops being payable, the wallet
    and coins it reserved go back, and a capture that still lands is refunded by
    `commerce.services.capture._refund_capture_after_terminal` rather than booking the visit.
    """

    from apps.commerce.services.loyalty_funding import (  # noqa: PLC0415 - import cycle
        release_payment_funding,
    )

    locked_ids = {attempt.id for attempt in already_locked}
    # Anything created between the first read and the group lock: `initiate_payment_attempt`
    # holds the group lock while it inserts, so by now such a row is committed and visible.
    late = list(
        PaymentAttempt.objects.select_for_update()
        .filter(booking_group=group, status__in=_OPEN_PAYMENT_STATUSES)
        .exclude(id__in=locked_ids)
    )
    for attempt in [*already_locked, *late]:
        if attempt.status not in _OPEN_PAYMENT_STATUSES:
            continue
        release_payment_funding(attempt=attempt)
        attempt.status = PaymentAttempt.Status.EXPIRED
        attempt.failure_code = "booking_group_cancelled"
        attempt.version += 1
        attempt.save(update_fields=("status", "failure_code", "version", "updated_at"))


@transaction.atomic
def cancel_booking_group(
    *,
    customer_id: UUID,
    group_id: UUID,
    expected_version: int,
    reason: str = "",
    feedback: str = "",
) -> BookingGroup:
    # Payment attempts first, then the group — the order capture takes them in
    # (`apply_provider_payment` locks the attempt, then `_materialize_captured_group` the group),
    # so a cancel racing a capture waits instead of deadlocking. Filtered on the group id alone,
    # with no join, so this locks attempt rows only.
    open_attempts = list(
        PaymentAttempt.objects.select_for_update()
        .filter(booking_group_id=group_id, status__in=_OPEN_PAYMENT_STATUSES)
        .order_by("id")
    )
    group = BookingGroup.objects.select_for_update().get(id=group_id, customer_id=customer_id)
    if group.version != expected_version:
        raise BookingGroupConflictApiError(reason="version_changed", current_version=group.version)
    if group.status in (
        BookingGroup.Status.BOOKED,
        BookingGroup.Status.CANCELLED,
        BookingGroup.Status.EXPIRED,
        BookingGroup.Status.FAILED,
    ):
        raise BookingGroupConflictApiError(
            reason="status_not_cancellable", current_version=group.version
        )
    _void_open_payment_attempts(group=group, already_locked=open_attempts)
    _compensate_group(group, terminal_status=BookingGroup.Status.CANCELLED)
    # Why the customer cancelled, kept with the booking. A plain column write: it is not a
    # state change, so it does not move the version the customer just cancelled against.
    BookingGroup.objects.filter(id=group.id).update(
        cancellation_reason=reason, cancellation_feedback=feedback.strip()
    )
    group.refresh_from_db()
    return group

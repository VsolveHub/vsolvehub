"""Periodic fulfilment watchdogs. Every step is idempotent and re-runnable after a worker dies."""

from datetime import timedelta
from uuid import UUID

from celery import shared_task
from django.conf import settings
from django.db.models import Exists, OuterRef
from django.utils import timezone

from apps.assignments.models import PartnerOffer, Reservation
from apps.cases.models import OperationsCase
from apps.cases.services import open_case
from apps.commerce.models import Booking
from apps.fulfilment.completion import auto_finalize_completion
from apps.fulfilment.replacement import attempt_booking_replacement
from apps.fulfilment.services import declare_booking_late, is_partner_late
from apps.fulfilment.visit_clock import (
    ask_partners_to_confirm_tomorrow as ask_partners_to_confirm_tomorrow_now,
)
from apps.fulfilment.visit_clock import (
    flag_stuck_visits,
    no_show_due_bookings,
    settle_partner_no_show,
)


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    retry_kwargs={"max_retries": 8},
)
def declare_one_booking_late(_self: object, booking_id: str) -> None:
    declare_booking_late(booking_id=UUID(booking_id))


@shared_task
def sweep_late_bookings() -> int:
    """Flag every overdue, not-yet-declared-late Booking. Never cancels or reschedules.

    The overdue check is delegated to `is_partner_late` — the single source of truth for the
    grace deadline — rather than re-derived here, so the sweep and the on-demand check can
    never silently drift apart.
    """

    candidates = Booking.objects.filter(
        status__in=(Booking.Status.CONFIRMED, Booking.Status.EN_ROUTE),
        late_declared_at__isnull=True,
    ).select_related("fulfilment_unit")
    swept = 0
    for booking in candidates.iterator(chunk_size=100):
        unit = booking.fulfilment_unit
        if unit is None or not is_partner_late(booking=booking, unit=unit):
            continue
        declare_one_booking_late.delay(str(booking.id))
        swept += 1
    return swept


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    retry_kwargs={"max_retries": 8},
)
def attempt_one_booking_replacement(_self: object, booking_id: str) -> None:
    attempt_booking_replacement(booking_id=UUID(booking_id))


@shared_task
def sweep_bookings_awaiting_replacement() -> int:
    """Retry every Booking still waiting for a replacement Partner.

    This covers exactly the two outcomes nothing else covers: an offer that ran out its clock,
    and a Partner who never answered at all. An explicit decline already chains straight to the
    next candidate inside `decline_or_undo_unit_offer`, and a release starts the first search
    through the outbox — so this is a watchdog, not the mechanism.

    A Booking with a live offer or a live reservation is deliberately skipped: the first is a
    question still out with somebody, the second is a Partner already held. Re-dispatching
    either would put two candidates on one visit.

    There is no retry counter here, and there does not need to be. Because
    `evaluate_unit_candidates` excludes Partners who already hold an `AssignmentAttempt` on the
    unit, successive passes walk down the ranking on their own, and the pass that finds nobody
    left settles the Booking through `attempt_booking_replacement`.
    """

    live_offer = PartnerOffer.objects.filter(
        fulfilment_unit_id=OuterRef("fulfilment_unit_id"),
        status__in=(
            PartnerOffer.Status.OFFERED,
            PartnerOffer.Status.ACCEPTED_PENDING_UNDO,
        ),
    )
    live_reservation = Reservation.objects.filter(
        fulfilment_unit_id=OuterRef("fulfilment_unit_id"),
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
    )
    candidates = (
        Booking.objects.filter(
            status=Booking.Status.RECOVERY_REQUIRED,
            fulfilment_unit__isnull=False,
        )
        .annotate(has_offer=Exists(live_offer), has_reservation=Exists(live_reservation))
        .filter(has_offer=False, has_reservation=False)
    )
    swept = 0
    for booking_id in candidates.values_list("id", flat=True).iterator(chunk_size=100):
        attempt_one_booking_replacement.delay(str(booking_id))
        swept += 1
    return swept


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    retry_kwargs={"max_retries": 8},
)
def auto_finalize_one_completion(_self: object, booking_id: str) -> None:
    auto_finalize_completion(booking_id=UUID(booking_id))


@shared_task
def sweep_completion_auto_finalize() -> int:
    """Flag every silent-Customer completion past its response window. Evidence-gated inside
    `auto_finalize_completion` itself — the sweep only decides *when* to check, never whether
    the report is trustworthy enough to finalize."""

    deadline_cutoff = timezone.now() - timedelta(hours=settings.M1_COMPLETION_RESPONSE_HOURS)
    candidates = Booking.objects.filter(
        status=Booking.Status.COMPLETION_SUBMITTED,
        completion_submission__submitted_at__lte=deadline_cutoff,
        completion_submission__response__isnull=True,
    )
    swept = 0
    for booking in candidates.iterator(chunk_size=100):
        auto_finalize_one_completion.delay(str(booking.id))
        swept += 1
    return swept


@shared_task
def sweep_visit_time_to_leave_reminders() -> int:
    """Tell Partners of visits booked well ahead that it is time to set off."""

    from apps.fulfilment.visit_notices import send_time_to_leave_reminders  # noqa: PLC0415

    return send_time_to_leave_reminders()


@shared_task
def sweep_unacknowledged_assignments() -> int:
    """Send Operations to call the partner of any visit still unconfirmed a few hours before it.

    The partner was asked the evening before (`ask_partners_to_confirm_tomorrow`) and has neither
    confirmed nor released the job. `needs_redispatch` lights the visit up in the Operations
    booking list and a `LATE_NO_SHOW` case says what to do; nothing is reassigned automatically,
    because a partner who simply did not tap may still be on their way (spec §11.3).

    Only visits booked well ahead: a visit booked for later today was taken by its partner moments
    ago and was never asked about.
    """

    now = timezone.now()
    horizon = now + timedelta(hours=settings.M1_UNCONFIRMED_VISIT_FLAG_HOURS)
    candidates = Booking.objects.filter(
        status=Booking.Status.CONFIRMED,
        assignment_acknowledged_at__isnull=True,
        needs_redispatch=False,
        scheduled_start__gt=now,
        scheduled_start__lte=horizon,
        fulfilment_unit__isnull=False,
    )
    flagged = 0
    for booking in candidates.iterator(chunk_size=100):
        if booking.scheduled_start - booking.created_at < timedelta(hours=12):
            continue
        open_case(
            kind=OperationsCase.Kind.LATE_NO_SHOW,
            summary="The professional has not confirmed today's visit. Call them.",
            detail=(
                "They were asked the evening before to confirm or release it and did neither. "
                "If they cannot go, release the visit so a replacement is searched for."
            ),
            booking_id=booking.id,
            idempotency_key=f"unconfirmed-visit:{booking.id}",
        )
        Booking.objects.filter(id=booking.id).update(needs_redispatch=True)
        flagged += 1
    return flagged


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    retry_kwargs={"max_retries": 8},
)
def settle_one_partner_no_show(_self: object, booking_id: str) -> None:
    settle_partner_no_show(booking_id=UUID(booking_id))


@shared_task
def sweep_partner_no_shows() -> int:
    """Settle every visit nobody started by the end of its day (`visit_clock`)."""

    due = no_show_due_bookings()
    for booking_id in due:
        settle_one_partner_no_show.delay(str(booking_id))
    return len(due)


@shared_task
def sweep_stuck_visits() -> int:
    """Send visits started long ago and never reported to Operations (`visit_clock`)."""

    return flag_stuck_visits()


@shared_task
def ask_partners_to_confirm_tomorrow() -> int:
    """From the evening before, ask partners to confirm tomorrow's visits (`visit_clock`)."""

    return ask_partners_to_confirm_tomorrow_now()


@shared_task
def expire_more_time_requests() -> int:
    """Close "will you wait?" questions the Customer did not answer in time (`more_time`)."""

    from apps.fulfilment.more_time import expire_more_time_requests as expire_now  # noqa: PLC0415

    return expire_now()


@shared_task
def nudge_partners_not_on_the_way() -> int:
    """Remind partners not on the way shortly before a visit; at its start, Operations calls."""

    from apps.fulfilment.more_time import nudge_partners_not_on_the_way as nudge  # noqa: PLC0415

    return nudge()

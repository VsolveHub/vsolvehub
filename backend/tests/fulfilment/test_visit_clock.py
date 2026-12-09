"""The visit clock (`fulfilment.visit_clock`): no booked visit stays "Booked" forever.

Owner-approved on 30 November 2026, after a smoke test showed visits from 5 and 6 November still
listed as booked: late visits tell both sides, a visit nobody started is cancelled and refunded in
full at the end of its day, missed visits hit the partner's standing by the owner's rule, partners
confirm tomorrow's visits, and visits started and never reported go to Operations.
"""

import uuid
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.db.models import Sum
from django.utils import timezone

from apps.assignments.ranking import ExclusionReason, _exclusions_for
from apps.cases.models import OperationsCase
from apps.commerce.models import Booking, Refund
from apps.fulfilment.cancellation.cancel import cancel_booking
from apps.fulfilment.tasks import (
    sweep_late_bookings,
    sweep_partner_no_shows,
    sweep_unacknowledged_assignments,
)
from apps.fulfilment.visit_clock import (
    PARTNER_NO_SHOW,
    ask_partners_to_confirm_tomorrow,
    confirm_attendance,
    flag_stuck_visits,
    no_show_due_at,
    settle_partner_no_show,
)
from apps.notifications.models import NotificationIntent
from apps.partners.models import PartnerProfile, PartnerStandingEvent
from apps.partners.standing import record_event, visit_no_show_consequence
from tests.fulfilment.conftest import BookedGroup, create_booked_group

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

#: Long enough ago that the visit's local day and the wait after lateness are both over.
WELL_PAST_HOURS = 30
STUCK_HOURS = 7
CONFIRM_HOUR = 20
EARLY_HOUR = 10


def _move_start(booked: BookedGroup, start: datetime) -> None:
    unit = booked.unit
    unit.requested_start = start
    unit.save(update_fields=("requested_start",))
    Booking.objects.filter(id=booked.booking.id).update(scheduled_start=start)


def _notices(template_code: str) -> list[NotificationIntent]:
    return list(
        NotificationIntent.objects.filter(
            template_code=template_code, channel=NotificationIntent.Channel.IN_APP
        )
    )


def _zone(booked: BookedGroup) -> ZoneInfo:
    return ZoneInfo(booked.unit.service_area.timezone)


# --- When a no-show is due -----------------------------------------------------------------------


def test_a_daytime_visit_is_due_at_the_end_of_its_local_day() -> None:
    booked = create_booked_group(key_prefix="clock-due-day")
    zone = _zone(booked)
    unit = booked.unit
    unit.requested_start = datetime.combine(
        timezone.now().astimezone(zone).date(), time(10), tzinfo=zone
    )

    due = no_show_due_at(unit=unit)

    assert due == datetime.combine(
        unit.requested_start.date() + timedelta(days=1), time.min, tzinfo=zone
    )


def test_a_late_evening_visit_still_gets_its_wait_after_lateness() -> None:
    booked = create_booked_group(key_prefix="clock-due-night")
    zone = _zone(booked)
    unit = booked.unit
    unit.requested_start = datetime.combine(
        timezone.now().astimezone(zone).date(), time(23), tzinfo=zone
    )

    due = no_show_due_at(unit=unit)

    assert due > datetime.combine(
        unit.requested_start.date() + timedelta(days=1), time.min, tzinfo=zone
    )


# --- Late ----------------------------------------------------------------------------------------


def test_a_late_visit_tells_both_sides_and_is_recorded_against_the_partner() -> None:
    booked = create_booked_group(key_prefix="clock-late")
    _move_start(booked, timezone.now() - timedelta(hours=3))

    assert sweep_late_bookings() == 1

    [customer_notice] = _notices("customer_visit_late")
    assert customer_notice.recipient_id == booked.customer.id
    assert customer_notice.context["target_kind"] == "BOOKING_GROUP"
    [partner_notice] = _notices("partner_visit_late")
    assert partner_notice.recipient_id == booked.partner.user_id
    assert PartnerStandingEvent.objects.filter(
        partner=booked.partner,
        kind=PartnerStandingEvent.Kind.VISIT_LATE,
        source_id=booked.booking.id,
    ).exists()


# --- No-show -------------------------------------------------------------------------------------


def test_a_visit_nobody_started_is_cancelled_and_refunded_in_full_at_the_end_of_its_day() -> None:
    booked = create_booked_group(key_prefix="clock-no-show")
    _move_start(booked, timezone.now() - timedelta(hours=WELL_PAST_HOURS))

    assert sweep_partner_no_shows() == 1

    booking = Booking.objects.get(id=booked.booking.id)
    assert booking.status == Booking.Status.CANCELLED
    assert "did not come" in booking.cancellation_reason
    refunded = Refund.objects.filter(order=booked.order, reason_code=PARTNER_NO_SHOW).aggregate(
        total=Sum("amount_paise")
    )["total"]
    assert refunded == booked.unit.total_paise
    assert PartnerStandingEvent.objects.filter(
        partner=booked.partner,
        kind=PartnerStandingEvent.Kind.VISIT_NO_SHOW,
        source_id=booking.id,
    ).exists()
    assert OperationsCase.objects.filter(
        kind=OperationsCase.Kind.LATE_NO_SHOW, booking_id=booking.id
    ).exists()
    [customer_notice] = _notices("customer_visit_no_show")
    assert customer_notice.context["refund_amount"]
    [partner_notice] = _notices("partner_job_missed")
    assert "Missed jobs in a row: 1 of 5" in partner_notice.context["standing"]


def test_settling_twice_refunds_once() -> None:
    booked = create_booked_group(key_prefix="clock-no-show-twice")
    _move_start(booked, timezone.now() - timedelta(hours=WELL_PAST_HOURS))

    settle_partner_no_show(booking_id=booked.booking.id)
    _booking, refunds = settle_partner_no_show(booking_id=booked.booking.id)

    assert refunds == []
    assert Refund.objects.filter(order=booked.order, reason_code=PARTNER_NO_SHOW).count() >= 1
    assert len(_notices("customer_visit_no_show")) == 1


def test_a_visit_whose_day_is_not_over_is_left_alone() -> None:
    booked = create_booked_group(key_prefix="clock-not-due")
    _move_start(booked, timezone.now() - timedelta(hours=1))

    assert sweep_partner_no_shows() == 0
    _booking, refunds = settle_partner_no_show(booking_id=booked.booking.id)

    assert refunds == []
    assert Booking.objects.get(id=booked.booking.id).status == Booking.Status.CONFIRMED


def test_an_arrived_visit_is_never_a_no_show_but_goes_to_operations_when_stuck() -> None:
    booked = create_booked_group(key_prefix="clock-stuck")
    _move_start(booked, timezone.now() - timedelta(hours=WELL_PAST_HOURS))
    booking = booked.booking
    # Set straight onto the row: the commands that get here are gated on the visit's own clock,
    # and the case under test is a visit that reached ARRIVED and then went silent for hours.
    Booking.objects.filter(id=booking.id).update(
        status=Booking.Status.ARRIVED,
        en_route_at=timezone.now() - timedelta(hours=STUCK_HOURS + 1),
        arrived_at=timezone.now() - timedelta(hours=STUCK_HOURS),
    )

    assert sweep_partner_no_shows() == 0
    assert flag_stuck_visits() == 1
    assert flag_stuck_visits() == 1  # the case and the reminder are not repeated…

    assert Booking.objects.get(id=booking.id).status == Booking.Status.ARRIVED
    assert (
        OperationsCase.objects.filter(
            kind=OperationsCase.Kind.PARTIAL_WORK, booking_id=booking.id
        ).count()
        == 1
    )
    assert len(_notices("partner_visit_report_due")) == 1  # …because both are idempotent


# --- The owner's consequence ---------------------------------------------------------------------


def _prior_no_shows(partner: PartnerProfile, count: int, *, days_ago: int = 3) -> None:
    for _ in range(count):
        record_event(
            partner=partner,
            kind=PartnerStandingEvent.Kind.VISIT_NO_SHOW,
            source_kind="booking",
            source_id=uuid.uuid4(),
            occurred_at=timezone.now() - timedelta(days=days_ago),
        )


def test_four_misses_in_a_row_warn_and_the_fifth_pauses_for_two_days() -> None:
    """Owner, 9 December 2026: 5 missed visits in a row, then no instant jobs for 2 days."""

    partner = create_booked_group(key_prefix="clock-policy").partner

    _prior_no_shows(partner, 4)
    fourth = visit_no_show_consequence(partner=partner)
    _prior_no_shows(partner, 1)
    fifth = visit_no_show_consequence(partner=partner)

    assert (fourth.missed_in_a_row, fourth.pause_until, fourth.needs_review) == (4, None, False)
    assert fifth.missed_in_a_row == 5
    assert fifth.pause_until is not None
    assert (
        timezone.now() + timedelta(days=1) < fifth.pause_until <= timezone.now() + timedelta(days=2)
    )
    assert fifth.needs_review


def test_showing_up_to_a_visit_starts_the_count_again() -> None:
    booked = create_booked_group(key_prefix="clock-reset")
    partner = booked.partner
    _prior_no_shows(partner, 4, days_ago=3)
    # The partner then came to a visit due after those misses.
    Booking.objects.filter(id=booked.booking.id).update(
        scheduled_start=timezone.now() - timedelta(days=2),
        arrived_at=timezone.now() - timedelta(days=2),
    )

    assert visit_no_show_consequence(partner=partner).missed_in_a_row == 0
    _prior_no_shows(partner, 1, days_ago=0)
    assert visit_no_show_consequence(partner=partner).missed_in_a_row == 1


def test_misses_outside_the_window_do_not_count() -> None:
    booked = create_booked_group(key_prefix="clock-window")
    _prior_no_shows(booked.partner, 4, days_ago=45)

    assert visit_no_show_consequence(partner=booked.partner).missed_in_a_row == 0


def test_a_second_miss_no_longer_pauses_instant_jobs() -> None:
    """The old rule paused for 7 days from the second miss in 30 days; that is gone."""

    booked = create_booked_group(key_prefix="clock-second")
    _prior_no_shows(booked.partner, 1)
    _move_start(booked, timezone.now() - timedelta(hours=WELL_PAST_HOURS))

    settle_partner_no_show(booking_id=booked.booking.id)

    assert PartnerProfile.objects.get(id=booked.partner.id).instant_paused_until is None
    [partner_notice] = _notices("partner_job_missed")
    assert "Missed jobs in a row: 2 of 5" in partner_notice.context["standing"]


def test_a_fifth_miss_in_a_row_pauses_the_partner_and_opens_a_review() -> None:
    booked = create_booked_group(key_prefix="clock-fifth")
    _prior_no_shows(booked.partner, 4)
    _move_start(booked, timezone.now() - timedelta(hours=WELL_PAST_HOURS))

    settle_partner_no_show(booking_id=booked.booking.id)

    partner = PartnerProfile.objects.get(id=booked.partner.id)
    assert partner.instant_paused_until is not None
    assert timezone.now() + timedelta(days=1) < partner.instant_paused_until
    assert partner.instant_paused_until <= timezone.now() + timedelta(days=2)
    assert OperationsCase.objects.filter(
        kind=OperationsCase.Kind.LATE_NO_SHOW,
        partner_id=partner.id,
        severity=OperationsCase.Severity.HIGH,
    ).exists()
    [partner_notice] = _notices("partner_job_missed")
    assert "5 booked jobs in a row" in partner_notice.context["standing"]
    assert "review your account" in partner_notice.context["standing"]


def test_a_paused_partner_is_offered_no_instant_or_same_day_work() -> None:
    booked = create_booked_group(key_prefix="clock-paused")
    partner = (
        PartnerProfile.objects.select_related("application")
        .prefetch_related("service_links")
        .get(id=booked.partner.id)
    )
    required = frozenset(str(link.variant_id) for link in partner.service_links.all())

    def exclusions() -> tuple[str, ...]:
        return _exclusions_for(
            candidate=partner,
            required=required,
            attempted=frozenset(),
            online_partner_ids=frozenset({partner.id}),
            require_online=True,
            feature_push_gated=False,
            active_shift_ids=frozenset(),
            push_capable_ids=frozenset(),
            fresh_location_ids=frozenset(),
            schedule_available_ids=frozenset({partner.id}),
            booked_ids=frozenset(),
        )

    assert ExclusionReason.INSTANT_PAUSED not in exclusions()
    partner.instant_paused_until = timezone.now() + timedelta(days=7)
    assert ExclusionReason.INSTANT_PAUSED in exclusions()
    partner.instant_paused_until = timezone.now() - timedelta(minutes=1)
    assert ExclusionReason.INSTANT_PAUSED not in exclusions()


# --- Tomorrow's visits ---------------------------------------------------------------------------


def _tomorrow_at_ten(booked: BookedGroup) -> datetime:
    zone = _zone(booked)
    tomorrow = timezone.now().astimezone(zone).date() + timedelta(days=1)
    return datetime.combine(tomorrow, time(10), tzinfo=zone)


def _today_at(booked: BookedGroup, hour: int) -> datetime:
    zone = _zone(booked)
    return datetime.combine(timezone.now().astimezone(zone).date(), time(hour), tzinfo=zone)


def test_partners_are_asked_the_evening_before_once() -> None:
    booked = create_booked_group(key_prefix="clock-ask")
    _move_start(booked, _tomorrow_at_ten(booked))

    assert ask_partners_to_confirm_tomorrow(now=_today_at(booked, EARLY_HOUR)) == 0
    assert ask_partners_to_confirm_tomorrow(now=_today_at(booked, CONFIRM_HOUR)) == 1
    ask_partners_to_confirm_tomorrow(now=_today_at(booked, CONFIRM_HOUR + 1))

    [notice] = _notices("partner_visit_confirm_tomorrow")
    assert notice.recipient_id == booked.partner.user_id
    assert notice.context["target_id"] == str(booked.booking.id)


def test_a_confirmed_visit_is_not_asked_about_or_chased() -> None:
    booked = create_booked_group(key_prefix="clock-confirmed")
    _move_start(booked, _tomorrow_at_ten(booked))
    booking = Booking.objects.get(id=booked.booking.id)

    confirmed = confirm_attendance(
        booking_id=booking.id, partner_id=booked.partner.id, expected_version=booking.version
    )
    again = confirm_attendance(
        booking_id=booking.id, partner_id=booked.partner.id, expected_version=confirmed.version
    )

    assert confirmed.assignment_acknowledged_at is not None
    assert again.assignment_acknowledged_at == confirmed.assignment_acknowledged_at
    assert ask_partners_to_confirm_tomorrow(now=_today_at(booked, CONFIRM_HOUR)) == 0


def test_only_the_visits_own_partner_can_confirm_it() -> None:
    booked = create_booked_group(key_prefix="clock-confirm-other")
    other = create_booked_group(key_prefix="clock-confirm-other-2")

    with pytest.raises(PermissionError):
        confirm_attendance(
            booking_id=booked.booking.id,
            partner_id=other.partner.id,
            expected_version=booked.booking.version,
        )


def test_an_unconfirmed_visit_goes_to_operations_hours_before() -> None:
    booked = create_booked_group(key_prefix="clock-unconfirmed")
    _move_start(booked, timezone.now() + timedelta(hours=2))
    Booking.objects.filter(id=booked.booking.id).update(
        created_at=timezone.now() - timedelta(days=2)
    )

    assert sweep_unacknowledged_assignments() == 1
    assert sweep_unacknowledged_assignments() == 0

    assert Booking.objects.get(id=booked.booking.id).needs_redispatch is True
    assert OperationsCase.objects.filter(
        kind=OperationsCase.Kind.LATE_NO_SHOW, booking_id=booked.booking.id
    ).exists()


# --- Cancellations tell the Customer what comes back ---------------------------------------------


def test_a_customer_cancellation_tells_the_customer_the_refund() -> None:
    booked = create_booked_group(key_prefix="clock-cancel")
    booking = booked.booking

    cancel_booking(
        booking_id=booking.id,
        customer_id=booked.customer.id,
        expected_version=booking.version,
        reason="Plans changed",
        idempotency_key="clock-cancel",
    )

    [notice] = _notices("customer_booking_cancelled")
    assert notice.recipient_id == booked.customer.id
    assert notice.context["refund_amount"]
    assert notice.context["target_kind"] == "BOOKING_GROUP"

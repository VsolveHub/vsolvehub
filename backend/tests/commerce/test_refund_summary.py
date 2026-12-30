"""What a Customer is told about a scheduled booking's refund, for every way it can go."""

from datetime import UTC, datetime, timedelta
from http import HTTPStatus

import pytest
from django.conf import settings
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.carts.models import BookingGroup, FulfilmentUnit
from apps.commerce.models import Booking, PaymentAllocation, PaymentAttempt, Refund
from apps.commerce.services import request_unit_refund, submit_refund
from apps.commerce.services.refund_summary import (
    KeptReason,
    RefundDetail,
    RefundState,
    refund_summary,
)
from apps.commerce.services.refunds import _apply_refund_provider_result
from apps.fulfilment.cancellation import cancel_booking, operations_cancel_booking
from apps.fulfilment.recovery_services import release_booking_partner
from apps.fulfilment.replacement import settle_unstaffable_booking
from apps.fulfilment.visit_clock import settle_partner_no_show
from apps.identity.models import User
from tests.commerce.refund_support import answer_for, hold_refunds
from tests.commerce.test_payment_capture import _create_attempt, _payment_ready_group
from tests.fulfilment.conftest import BookedGroup, create_booked_group
from tests.fulfilment.test_group_cancellation import _two_unit_group
from tests.fulfilment.test_operations_cancellation import _operator
from tests.fulfilment.test_refund_attempt_integrity import (
    _in_progress_booking,
    _pay_for_an_amendment,
    _settle_nothing_done,
)
from tests.fulfilment.test_visit_clock import WELL_PAST_HOURS, _move_start

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

SHORT_NOTICE_FEE_PAISE = 9900
S = Refund.Status


@pytest.fixture(autouse=True)
def _refunds_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    hold_refunds(monkeypatch)


def _url(group: BookingGroup) -> str:
    return f"/api/v1/booking-groups/{group.id}/refund-summary/"


def _paid(unit: FulfilmentUnit) -> int:
    allocations = PaymentAllocation.objects.filter(fulfilment_unit=unit)
    return sum(allocations.values_list("amount_paise", flat=True))


def _cancel(
    booked: BookedGroup, unit: FulfilmentUnit | None = None, *, short_notice: bool = False
) -> list[Refund]:
    unit = unit or booked.unit
    # Three days out is free to cancel; the fixture's own "tomorrow" may already carry a fee.
    notice = timedelta(minutes=30) if short_notice else timedelta(days=3)
    unit.requested_start = timezone.now() + notice
    unit.save(update_fields=("requested_start",))
    _booking, refunds = cancel_booking(
        booking_id=unit.booking.id,
        customer_id=booked.customer.id,
        expected_version=unit.booking.version,
        reason="change of plans",
        idempotency_key=f"cancel-{unit.id}",
    )
    return refunds


def _visit(booked: BookedGroup, *, now: datetime | None = None) -> RefundDetail:
    [visit] = refund_summary(group=booked.group, now=now).visits
    return visit


# --- how a visit can end --------------------------------------------------------------------------


def test_a_paid_booking_has_nothing_to_say() -> None:
    booked = create_booked_group(key_prefix="summary-paid")

    summary = refund_summary(group=booked.group)

    assert summary.status == RefundState.NONE
    assert [visit.status for visit in summary.visits] == [RefundState.NONE]
    assert summary.unassigned is None


def test_a_free_cancellation_is_in_progress_then_processed() -> None:
    booked = create_booked_group(key_prefix="summary-free")
    [refund] = _cancel(booked)

    before = _visit(booked)
    submit_refund(refund_id=refund.id)
    after = _visit(booked)

    assert before.status == RefundState.IN_PROGRESS
    assert before.refund_paise == before.original_paise == _paid(booked.unit)
    assert (before.kept_paise, before.processed_paise) == (0, 0)
    assert before.initiated_at == refund.created_at
    assert before.references == ()
    assert after.status == RefundState.PROCESSED
    assert after.processed_paise == after.refund_paise == before.refund_paise
    assert after.processed_at is not None
    [reference] = after.references
    assert reference.refund_id == f"VSH-RF-{str(refund.id)[-8:].upper()}"


def test_a_short_notice_cancellation_shows_the_fee_that_was_kept() -> None:
    booked = create_booked_group(key_prefix="summary-fee")
    _cancel(booked, short_notice=True)

    visit = _visit(booked)

    assert visit.refund_paise == _paid(booked.unit) - SHORT_NOTICE_FEE_PAISE
    assert visit.kept_paise == SHORT_NOTICE_FEE_PAISE
    assert visit.kept_reason == KeptReason.CANCELLATION_FEE


def test_a_fee_of_the_whole_amount_is_no_refund(monkeypatch: pytest.MonkeyPatch) -> None:
    booked = create_booked_group(key_prefix="summary-no-refund")
    monkeypatch.setattr(
        "apps.fulfilment.cancellation.cancel.select_cancellation_band",
        lambda **_kwargs: {
            "code": settings.M1_CANCELLATION_BAND_LESS_THAN_2H,
            "fee_paise": _paid(booked.unit) + 1,
        },
    )

    assert _cancel(booked, short_notice=True) == []

    visit = _visit(booked)
    assert visit.status == RefundState.NO_REFUND
    # What was kept, not the larger fee on the price list.
    assert visit.kept_paise == _paid(booked.unit)
    assert visit.kept_reason == KeptReason.CANCELLATION_FEE


@pytest.mark.parametrize(("full_refund", "kept"), [(True, 0), (False, SHORT_NOTICE_FEE_PAISE)])
def test_an_operations_cancellation(*, full_refund: bool, kept: int) -> None:
    booked = create_booked_group(key_prefix=f"summary-ops-{kept}")
    unit = booked.unit
    unit.requested_start = timezone.now() + timedelta(minutes=30)
    unit.save(update_fields=("requested_start",))
    operations_cancel_booking(
        booking_id=booked.booking.id,
        operator=_operator(),
        expected_version=booked.booking.version,
        reason="Agreed with the customer",
        full_refund=full_refund,
        idempotency_key="summary-ops",
    )

    visit = _visit(booked)

    assert visit.status == RefundState.IN_PROGRESS
    assert (visit.kept_paise, visit.refund_paise) == (kept, _paid(unit) - kept)


def test_a_no_show_is_refunded_in_full() -> None:
    booked = create_booked_group(key_prefix="summary-no-show")
    _move_start(booked, timezone.now() - timedelta(hours=WELL_PAST_HOURS))
    settle_partner_no_show(booking_id=booked.booking.id)

    visit = _visit(booked)

    assert visit.status == RefundState.IN_PROGRESS
    assert (visit.refund_paise, visit.kept_paise) == (_paid(booked.unit), 0)


def test_a_visit_nobody_could_be_found_for_is_refunded_in_full() -> None:
    booked = create_booked_group(key_prefix="summary-unstaffed")
    release_booking_partner(
        booking_id=booked.booking.id,
        partner_id=booked.partner.id,
        reason="van broke down",
        expected_version=booked.booking.version,
    )
    # Does nothing if the release already found that nobody was left.
    settle_unstaffable_booking(booking_id=booked.booking.id)

    visit = _visit(booked)

    assert visit.status == RefundState.IN_PROGRESS
    assert (visit.refund_paise, visit.kept_paise) == (_paid(booked.unit), 0)


def test_unfinished_work_is_refunded_without_calling_the_rest_a_fee() -> None:
    booked = _in_progress_booking("summary-partial")
    _settle_nothing_done(booked, key="summary-partial")

    visit = _visit(booked)

    assert visit.status == RefundState.IN_PROGRESS
    assert visit.kept_paise == _paid(booked.unit) - visit.refund_paise
    assert visit.kept_reason in (None, KeptReason.WORK_DONE)
    assert (visit.kept_reason is None) == (visit.kept_paise == 0)


# --- several visits and several payments ----------------------------------------------------------


def test_only_the_cancelled_visit_shows_a_refund() -> None:
    booked, first, second = _two_unit_group("summary-two")
    _cancel(booked, first)

    summary = refund_summary(group=booked.group)

    states = {visit.fulfilment_unit_id: visit.status for visit in summary.visits}
    assert states == {first.id: RefundState.IN_PROGRESS, second.id: RefundState.NONE}
    assert summary.status == RefundState.IN_PROGRESS


def test_a_refund_covering_two_visits_adds_up_to_the_paisa() -> None:
    booked, first, second = _two_unit_group("summary-shared")
    refund = request_unit_refund(
        order_id=booked.order.id,
        unit_ids=[first.id, second.id],
        reason_code="operations_refund",
        idempotency_key="summary-shared",
        requested_by_id=booked.customer.id,
    )
    # Odd paise in every part, so nothing divides evenly.
    parts = {"wallet_credit_paise": 1_001, "coupon_share_paise": 333, "coin_share_paise": 77}
    Refund.objects.filter(id=refund.id).update(
        **parts, gateway_refund_paise=refund.amount_paise - sum(parts.values())
    )

    visits = refund_summary(group=booked.group).visits

    assert sum(visit.wallet_paise for visit in visits) == parts["wallet_credit_paise"]
    assert sum(visit.coupon_paise for visit in visits) == parts["coupon_share_paise"]
    assert sum(visit.coins_paise for visit in visits) == parts["coin_share_paise"]
    for visit, unit in zip(visits, (first, second), strict=True):
        shares = visit.refund_paise + visit.coupon_paise + visit.coins_paise
        assert shares == _paid(unit)


def test_extra_work_is_added_and_the_visit_is_not_processed_until_both_are() -> None:
    booked = _in_progress_booking("summary-extra")
    extra = _pay_for_an_amendment(booked, key="summary-extra")
    first = request_unit_refund(
        order_id=booked.order.id,
        unit_ids=[booked.unit.id],
        reason_code="operations_refund",
        idempotency_key="summary-extra",
        requested_by_id=booked.customer.id,
    )
    allocation = PaymentAllocation.objects.get(payment_attempt=extra)
    second = Refund.objects.create(
        order=booked.order,
        payment_attempt=extra,
        amount_paise=allocation.amount_paise,
        gateway_refund_paise=allocation.amount_paise,
        reason_code="operations_refund",
        idempotency_key="summary-extra-2",
    )
    second.allocations.create(payment_allocation=allocation, amount_paise=allocation.amount_paise)

    submit_refund(refund_id=first.id)
    halfway = _visit(booked)
    submit_refund(refund_id=second.id)
    done = _visit(booked)

    assert halfway.status == RefundState.IN_PROGRESS
    assert halfway.refund_paise == first.amount_paise + second.amount_paise
    assert halfway.processed_paise == first.amount_paise
    assert done.status == RefundState.PROCESSED
    assert done.processed_paise == done.refund_paise == _paid(booked.unit)


# --- where the money goes -------------------------------------------------------------------------


def test_wallet_coins_and_coupon_are_shown_apart_and_a_coupon_is_never_cash() -> None:
    booked = create_booked_group(key_prefix="summary-split")
    PaymentAttempt.objects.filter(checkout=booked.checkout).update(
        wallet_reserved_paise=2_000,
        coupon_discount_paise=1_000,
        coin_discount_paise=500,
        coins_burned=50,
    )
    _cancel(booked)

    visit = _visit(booked)

    assert (visit.wallet_paise, visit.coupon_paise, visit.coins_paise) == (2_000, 1_000, 500)
    assert visit.original_paise == _paid(booked.unit) - 3_500
    assert visit.refund_paise == visit.original_paise + visit.wallet_paise


def test_our_own_wallet_reference_is_never_shown() -> None:
    booked = create_booked_group(key_prefix="summary-wallet-only")
    [refund] = _cancel(booked)
    Refund.objects.filter(id=refund.id).update(
        gateway_refund_paise=0,
        wallet_credit_paise=refund.amount_paise,
        status=S.SUCCEEDED,
        completed_at=timezone.now(),
        provider_refund_id=f"wallet:{refund.id}",
    )

    body = booked.client.get(_url(booked.group))
    refund_body = booked.client.get(f"/api/v1/refunds/{refund.id}/")

    assert body.json()["visits"][0]["references"] == []
    assert "wallet:" not in body.content.decode()
    assert refund_body.json()["provider_refund_id"] == ""


# --- late, failed and replaced --------------------------------------------------------------------


def test_a_refund_is_late_after_seven_working_days_and_never_once_processed() -> None:
    booked = create_booked_group(key_prefix="summary-late")
    [refund] = _cancel(booked)
    # A Thursday. Seven working days later is the Monday after next.
    started = datetime(2026, 12, 3, 6, 0, tzinfo=UTC)
    Refund.objects.filter(id=refund.id).update(created_at=started)
    last_day = datetime(2026, 12, 14, 6, 0, tzinfo=UTC)
    next_day = last_day + timedelta(days=1)

    assert _visit(booked, now=last_day).status == RefundState.IN_PROGRESS
    assert _visit(booked, now=next_day).status == RefundState.DELAYED

    submit_refund(refund_id=refund.id)
    assert _visit(booked, now=next_day + timedelta(days=60)).status == RefundState.PROCESSED


@pytest.mark.parametrize("status", [S.FAILED, S.UNDER_REVIEW])
def test_a_problem_is_shown_as_delayed_without_our_codes(status: str) -> None:
    booked = create_booked_group(key_prefix=f"summary-problem-{status}")
    [refund] = _cancel(booked)
    Refund.objects.filter(id=refund.id).update(
        status=status, failure_code="provider_refund_rejected"
    )

    response = booked.client.get(_url(booked.group))
    refund_body = booked.client.get(f"/api/v1/refunds/{refund.id}/")

    assert response.json()["status"] == RefundState.DELAYED
    assert "provider_refund_rejected" not in response.content.decode()
    assert refund_body.json()["failure_code"] == ""


def test_a_failed_refund_that_was_replaced_is_counted_once() -> None:
    booked = create_booked_group(key_prefix="summary-replaced")
    [failed] = _cancel(booked, short_notice=True)
    _apply_refund_provider_result(answer_for(failed, status="failed"), refund_id=failed.id)
    replacement = request_unit_refund(
        order_id=booked.order.id,
        unit_ids=[booked.unit.id],
        reason_code="operations_retry",
        idempotency_key="summary-replaced",
        requested_by_id=booked.customer.id,
    )
    assert _visit(booked).status == RefundState.IN_PROGRESS

    submit_refund(refund_id=replacement.id)

    visit = _visit(booked)
    assert visit.status == RefundState.PROCESSED
    assert visit.refund_paise == failed.amount_paise
    assert visit.kept_paise == SHORT_NOTICE_FEE_PAISE
    assert visit.initiated_at == replacement.created_at


# --- old and unusual records ----------------------------------------------------------------------


def test_a_refund_from_before_the_split_was_stored_is_all_to_the_original_payment() -> None:
    booked = create_booked_group(key_prefix="summary-old")
    [refund] = _cancel(booked)
    Refund.objects.filter(id=refund.id).update(gateway_refund_paise=None)

    visit = _visit(booked)

    assert visit.original_paise == visit.refund_paise == refund.amount_paise


def test_missing_records_are_never_read_as_no_refund() -> None:
    booked = create_booked_group(key_prefix="summary-unknown")
    Booking.objects.filter(id=booked.booking.id).update(status=Booking.Status.CANCELLED)

    visit = _visit(booked)

    assert visit.status == RefundState.UNAVAILABLE
    assert visit.refund_paise == 0
    assert visit.kept_reason is None


def test_a_payment_that_never_became_a_booking_is_shown_as_unassigned() -> None:
    client, _customer, checkout, group = _payment_ready_group()
    attempt = _create_attempt(client, checkout, key="summary-loose")
    PaymentAttempt.objects.filter(id=attempt.id).update(
        status=PaymentAttempt.Status.CAPTURED, booking_group=group
    )
    Refund.objects.create(
        payment_attempt=attempt, amount_paise=attempt.amount_paise, reason_code="late_capture"
    )

    body = client.get(_url(group)).json()

    assert body["unassigned"]["status"] == RefundState.IN_PROGRESS
    assert body["unassigned"]["fulfilment_unit_id"] is None
    assert body["unassigned"]["refund"]["amount_paise"] == attempt.amount_paise
    assert {visit["status"] for visit in body["visits"]} == {RefundState.NONE}


def test_an_instant_booking_tracks_its_refund_too() -> None:
    booked = create_booked_group(key_prefix="summary-instant")
    _cancel(booked)
    BookingGroup.objects.filter(id=booked.group.id).update(
        booking_mode=BookingGroup.BookingMode.INSTANT
    )

    body = booked.client.get(_url(booked.group)).json()

    assert body["status"] == RefundState.IN_PROGRESS
    refund = Refund.objects.get()
    [visit] = body["visits"]
    assert visit["status"] == RefundState.IN_PROGRESS
    assert visit["refund"]["amount_paise"] == refund.gateway_refund_paise > 0
    assert [visit["fulfilment_unit_id"] for visit in body["visits"]] == [str(booked.unit.id)]


# --- who may see it, and what it costs ------------------------------------------------------------


def test_only_the_customer_who_booked_can_read_it() -> None:
    booked = create_booked_group(key_prefix="summary-owner")
    stranger = APIClient()
    stranger.force_authenticate(User.objects.create_user(phone_number="+919812300099"))

    assert booked.client.get(_url(booked.group)).status_code == HTTPStatus.OK
    assert stranger.get(_url(booked.group)).status_code == HTTPStatus.NOT_FOUND
    assert APIClient().get(_url(booked.group)).status_code in (
        HTTPStatus.UNAUTHORIZED,
        HTTPStatus.FORBIDDEN,
    )


def test_two_visits_cost_no_more_queries_than_one() -> None:
    one = create_booked_group(key_prefix="summary-queries-one")
    _cancel(one)
    two, first, second = _two_unit_group("summary-queries-two")
    _cancel(two, first)
    _cancel(two, second)

    counts = []
    for booked in (one, two):
        with CaptureQueriesContext(connection) as queries:
            refund_summary(group=booked.group)
        counts.append(len(queries))

    assert counts[0] == counts[1]


def test_the_receipt_says_what_the_coupon_paid() -> None:
    booked = create_booked_group(key_prefix="summary-coupon")
    PaymentAttempt.objects.filter(checkout=booked.checkout).update(coupon_discount_paise=1_000)

    paid = booked.client.get(f"/api/v1/orders/{booked.order.id}/").json()["payment_summary"]

    assert paid["bill_paise"] == booked.order.total_paise
    assert paid["coupon_discount_paise"] == 1_000
    assert paid["customer_paid_paise"] == booked.order.total_paise - 1_000

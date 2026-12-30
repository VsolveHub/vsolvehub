"""The "refund processed" notice: once per outcome, in-app and push, never for an old refund."""

import pytest
from django.db import transaction

from apps.carts.models import BookingGroup
from apps.commerce.models import Refund
from apps.commerce.services import request_unit_refund, submit_refund
from apps.commerce.services.refunds import _apply_refund_provider_result
from apps.fulfilment.cancellation import cancel_booked_group, cancel_booking
from apps.fulfilment.refunds import create_partial_refunds, refundable_unit_allocations
from apps.fulfilment.visit_notices import notify_customer_refund_processed
from apps.notifications.models import NotificationIntent
from tests.commerce.refund_support import answer_for, hold_refunds
from tests.fulfilment.conftest import BookedGroup, create_booked_group
from tests.fulfilment.test_group_cancellation import _two_unit_group
from tests.fulfilment.test_refund_attempt_integrity import (
    _in_progress_booking,
    _pay_for_an_amendment,
)

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

TWO_VISITS = 2


@pytest.fixture(autouse=True)
def _refunds_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    hold_refunds(monkeypatch)


def _notices() -> list[NotificationIntent]:
    return list(
        NotificationIntent.objects.filter(
            template_code="customer_refund_processed", channel=NotificationIntent.Channel.IN_APP
        )
    )


def _cancelled(key: str) -> tuple[BookedGroup, Refund]:
    booked = create_booked_group(key_prefix=key)
    _booking, [refund] = cancel_booking(
        booking_id=booked.booking.id,
        customer_id=booked.customer.id,
        expected_version=booked.booking.version,
        reason="change of plans",
        idempotency_key=key,
    )
    return booked, refund


def test_the_customer_is_told_once_when_the_refund_is_processed() -> None:
    booked, refund = _cancelled("refund-notice")
    assert _notices() == []

    submit_refund(refund_id=refund.id)
    # The provider's webhook, and the outbox delivering its event again.
    _apply_refund_provider_result(
        answer_for(refund, provider_refund_id=Refund.objects.get(id=refund.id).provider_refund_id)
    )
    notify_customer_refund_processed(refund_id=refund.id)

    [notice] = _notices()
    assert notice.recipient_id == booked.customer.id
    assert notice.audience == NotificationIntent.Audience.CUSTOMER
    assert notice.context["target_kind"] == "BOOKING_GROUP"
    assert notice.context["target_id"] == str(booked.group.id)
    assert "original payment method" in notice.context["refund_details"]
    assert "Your bank may take a few more days" in notice.context["refund_details"]


def test_whatsapp_and_sms_are_not_used() -> None:
    _booked, refund = _cancelled("refund-notice-channels")

    submit_refund(refund_id=refund.id)

    channels = set(
        NotificationIntent.objects.filter(template_code="customer_refund_processed").values_list(
            "channel", flat=True
        )
    )
    assert channels <= {NotificationIntent.Channel.IN_APP, NotificationIntent.Channel.PUSH}


def test_two_payments_of_one_visit_are_one_notice_when_both_are_done() -> None:
    booked = _in_progress_booking("refund-notice-two")
    _pay_for_an_amendment(booked, key="refund-notice-two-pay")
    with transaction.atomic():
        parts = refundable_unit_allocations(unit=booked.unit)
        first, second = create_partial_refunds(
            booking=booked.booking,
            unit=booked.unit,
            refund_amount_paise=sum(amount for _allocation, amount in parts),
            reason_code="test",
            requested_by_id=booked.customer.id,
            idempotency_key="refund-notice-two",
        )

    submit_refund(refund_id=first.id)
    assert _notices() == []
    submit_refund(refund_id=second.id)

    assert len(_notices()) == 1


def test_a_replaced_refund_is_one_notice() -> None:
    booked, failed = _cancelled("refund-notice-replaced")
    _apply_refund_provider_result(answer_for(failed, status="failed"), refund_id=failed.id)
    assert _notices() == []

    replacement = request_unit_refund(
        order_id=booked.order.id,
        unit_ids=[booked.unit.id],
        reason_code="operations_retry",
        idempotency_key="refund-notice-replacement",
        requested_by_id=booked.customer.id,
    )
    submit_refund(refund_id=replacement.id)

    [notice] = _notices()
    # Named after the refund that failed, so the two can never be told about separately.
    assert notice.idempotency_key == f"refund-processed:{failed.id}"


def test_each_cancelled_visit_is_its_own_outcome() -> None:
    booked, _first, _second = _two_unit_group("refund-notice-visits")
    cancel_booked_group(
        group_id=booked.group.id,
        customer_id=booked.customer.id,
        expected_version=booked.group.version,
        reason="moving house",
        idempotency_key="refund-notice-visits",
    )

    for refund in Refund.objects.filter(order=booked.order):
        submit_refund(refund_id=refund.id)

    assert len(_notices()) == TWO_VISITS


def test_a_refund_from_before_the_notice_existed_stays_silent() -> None:
    _booked, refund = _cancelled("refund-notice-old")
    Refund.objects.filter(id=refund.id).update(notifies_on_completion=False)

    submit_refund(refund_id=refund.id)
    notify_customer_refund_processed(refund_id=refund.id)

    assert Refund.objects.get(id=refund.id).status == Refund.Status.SUCCEEDED
    assert _notices() == []


def test_an_instant_booking_is_told_too() -> None:
    booked, refund = _cancelled("refund-notice-instant")
    BookingGroup.objects.filter(id=booked.group.id).update(
        booking_mode=BookingGroup.BookingMode.INSTANT
    )

    submit_refund(refund_id=refund.id)

    [notice] = _notices()
    assert notice.idempotency_key == f"refund-processed:{refund.id}"

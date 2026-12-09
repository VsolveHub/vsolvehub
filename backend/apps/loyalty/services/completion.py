"""Customer completion recording service (Wave C2, ADR-0010)."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.foundation.models import OutboxEvent
from apps.identity.models import User
from apps.loyalty.models import CoinGrantRule, CustomerCompletion
from apps.loyalty.services.coins import (
    get_loyalty_settings,
    grant_coins,
    unlock_coins_for_customer,
)
from apps.loyalty.working_days import add_working_days


@dataclass(frozen=True, slots=True)
class RecordCompletionResult:
    created: bool


@transaction.atomic
def record_completion_for_customer(
    event: OutboxEvent | None = None,
    *,
    customer_id: UUID | None = None,
    source_type: str = "BOOKING",
    source_id: UUID | None = None,
    completed_at: datetime | None = None,
    outbox_event_id: UUID | None = None,
) -> RecordCompletionResult:
    cid = customer_id
    if cid is None and event is not None:
        cid = UUID(str(event.payload.get("customer_id")))

    stype = source_type
    if event is not None and "source_type" in event.payload:
        stype = event.payload["source_type"]

    sid = source_id
    if sid is None and event is not None:
        sid = UUID(
            str(
                event.payload.get("booking_id")
                or event.payload.get("engagement_id")
                or event.payload.get("source_id")
            )
        )

    raw_completed_at = completed_at
    if raw_completed_at is None and event is not None:
        raw_completed_at = parse_datetime(str(event.payload.get("completed_at")))
    if raw_completed_at is None:
        raw_completed_at = timezone.now()

    eid = outbox_event_id
    if eid is None and event is not None:
        eid = event.id

    if cid is None or sid is None:
        raise ValueError("customer_id and source_id must be provided or derivable from event")

    customer = User.objects.get(id=cid)

    _completion, created = CustomerCompletion.objects.get_or_create(
        customer=customer,
        source_type=stype,
        source_id=sid,
        defaults={
            "completed_at": raw_completed_at,
            "outbox_event_id": eid,
        },
    )

    if created:
        count = CustomerCompletion.objects.filter(customer=customer).count()
        unlock_coins_for_customer(customer=customer, completion_count=count)
        hold = get_loyalty_settings().booking_coins_hold_working_days
        grant_coins(
            customer=customer,
            trigger=CoinGrantRule.GrantTrigger.BOOKING_COMPLETED,
            order_payable_paise=_visit_bill_paise(stype, sid),
            sequence_n=count,
            source_type=stype,
            source_id=sid,
            hold_until=add_working_days(raw_completed_at, hold),
        )

    return RecordCompletionResult(created=created)


def _visit_bill_paise(source_type: str, source_id: UUID) -> int | None:
    """The bill that sizes booking coins: that one home-service visit's own price, before coins.

    Each visit of an order completes, and earns, on its own, so it is sized by its own
    `FulfilmentUnit.total_paise`, never the order's total (a 3-visit order used to earn on the
    whole bill three times). Only home-service visits earn booking coins (`grant_coins`).
    A booking from before fulfilment units is sized by its order only when it is the order's
    one booking, where the two are the same; otherwise the bill is unknown and nothing is given.
    """
    if source_type != "BOOKING":
        return None
    from apps.commerce.models import Booking  # noqa: PLC0415 - commerce imports loyalty

    booking = (
        Booking.objects.filter(id=source_id).select_related("fulfilment_unit", "order").first()
    )
    if booking is None:
        return None
    if booking.fulfilment_unit is not None:
        return int(booking.fulfilment_unit.total_paise)
    if booking.order.bookings.count() == 1:
        return int(booking.order.total_paise)
    return None

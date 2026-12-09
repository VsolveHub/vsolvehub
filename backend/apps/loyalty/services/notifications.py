"""Customer fulfilment completion notification service."""

from uuid import UUID

from apps.foundation.models import OutboxEvent
from apps.notifications.models import NotificationIntent
from apps.notifications.services import request_notification


def notify_booking_completed(event: OutboxEvent) -> NotificationIntent | None:
    """Dispatch booking.completed notification for completed fulfilment."""
    customer_id = event.payload.get("customer_id")
    booking_id = event.payload.get("booking_id")

    source_type = event.payload.get("source_type", "BOOKING")
    if source_type != "BOOKING" and not booking_id:
        # Ignore notifications for rentals and stays for now
        return None

    if not customer_id or not booking_id:
        raise ValueError("Payload missing customer_id or booking_id.")

    return request_notification(
        recipient_id=UUID(str(customer_id)),
        purpose="booking.completed",
        channel=NotificationIntent.Channel.IN_APP,
        audience=NotificationIntent.Audience.CUSTOMER,
        template_code="booking_completed",
        context={"booking_id": str(booking_id)},
        idempotency_key=f"notify-booking-completed:{booking_id}",
    )


def notify_coins_ready(event: OutboxEvent) -> NotificationIntent:
    """Tell the Customer their coins can now be spent (`loyalty.coins_ready`, see
    `queue_coins_ready_notice`).

    In-app, which also reaches their phone as a push; one notice per grant, however often the
    event is delivered. The notice opens their coins (`target_kind` COINS, the grant's id).
    """

    grant_id = event.payload["grant_id"]
    return request_notification(
        recipient_id=UUID(str(event.payload["customer_id"])),
        purpose="loyalty.coins_ready",
        channel=NotificationIntent.Channel.IN_APP,
        audience=NotificationIntent.Audience.CUSTOMER,
        template_code="customer_coins_ready",
        context={
            "coins": event.payload["coins"],
            "target_kind": "COINS",
            "target_id": str(grant_id),
        },
        idempotency_key=f"coins-ready:{grant_id}",
    )

from celery import shared_task

from apps.stay.services import expire_stale_enquiries, expire_stay_subscriptions
from apps.stay.visits import expire_stale_visits


@shared_task
def expire_stale_stay_enquiries() -> int:
    return expire_stale_enquiries()


@shared_task
def expire_stale_stay_visits() -> int:
    """Visit requests the host never answered, once their time is over."""
    return expire_stale_visits()


@shared_task
def process_stay_monetisation() -> int:
    """Hourly: plans into grace and expiry, passes and featured slots past their date, and the
    7/3/1-day plan reminders (each sent once)."""
    from apps.stay.monetisation import (  # noqa: PLC0415
        expire_monetisation,
        notify_expiring_contact_credits,
        notify_expiring_subscriptions,
    )

    return (
        expire_stay_subscriptions()
        + expire_monetisation()
        + notify_expiring_subscriptions()
        + notify_expiring_contact_credits()
    )


@shared_task
def process_stay_bookings() -> int:
    """Hourly: complete stays whose move-out has come, remind hosts 3 days before a move-out,
    ask guests for a review once per stay, and refresh the rooms-free-today counts."""
    from apps.stay.bookings import (  # noqa: PLC0415
        complete_past_bookings,
        remind_ending_bookings,
        request_reviews,
    )
    from apps.stay.models import Unit  # noqa: PLC0415
    from apps.stay.services import sync_unit_rooms  # noqa: PLC0415

    done = complete_past_bookings() + remind_ending_bookings() + request_reviews()
    for unit in Unit.objects.filter(rooms__isnull=False).distinct():
        sync_unit_rooms(unit)
    return done


@shared_task
def process_stay_subscription_expiries() -> int:
    """Move ACTIVE -> GRACE, and GRACE -> EXPIRED (pausing live properties)."""
    return expire_stay_subscriptions()

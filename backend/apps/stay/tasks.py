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
        notify_expiring_subscriptions,
    )

    return expire_stay_subscriptions() + expire_monetisation() + notify_expiring_subscriptions()


@shared_task
def process_stay_subscription_expiries() -> int:
    """Move ACTIVE -> GRACE, and GRACE -> EXPIRED (pausing live properties)."""
    return expire_stay_subscriptions()

import logging
from collections.abc import Callable
from datetime import timedelta
from typing import Any

from celery import shared_task
from django.conf import settings
from django.utils import timezone

from apps.shared_trips.models import MOVING_RIDE_STATUSES, RideStatus, SharedRide

logger = logging.getLogger(__name__)


@shared_task
def close_due_bookings() -> int:
    """Requests nobody answered and holds nobody paid for."""
    from apps.shared_trips.bookings import lapse_due  # noqa: PLC0415

    return lapse_due()


def _each(rides: Any, close: Callable[[Any], bool]) -> int:
    done = 0
    for ride_id in list(rides.values_list("pk", flat=True)):
        try:
            done += close(ride_id)
        except Exception:
            logger.exception("shared_ride_close_failed", extra={"ride_id": str(ride_id)})
    return done


@shared_task
def close_old_rides() -> int:
    """Rides that never started, and trips the driver forgot to finish."""
    from apps.shared_trips.posting import close_unstarted  # noqa: PLC0415
    from apps.shared_trips.trip import close_stale  # noqa: PLC0415

    now = timezone.now()
    grace = timedelta(minutes=settings.SHARED_TRIPS_NOT_STARTED_MINUTES)
    stale = timedelta(hours=settings.SHARED_TRIPS_STALE_HOURS)
    return _each(
        SharedRide.objects.filter(status=RideStatus.OPEN, departs_at__lte=now - grace),
        lambda ride_id: close_unstarted(ride_id, grace=grace),
    ) + _each(
        SharedRide.objects.filter(status__in=MOVING_RIDE_STATUSES, arrives_at__lte=now - stale),
        lambda ride_id: close_stale(ride_id, after=stale),
    )


@shared_task
def delete_id_photos() -> int:
    from apps.shared_trips.ids import delete_unwanted_photos  # noqa: PLC0415

    return delete_unwanted_photos()

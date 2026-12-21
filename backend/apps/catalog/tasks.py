"""Housekeeping for the catalogue."""

from datetime import datetime, timedelta

from celery import shared_task
from django.utils import timezone

from apps.catalog.models import SearchQueryLog

#: How long a search log row is kept. The log holds no user, phone number or IP, but it is still
#: only useful while it is fresh: Operations read it weekly to add synonyms.
SEARCH_LOG_RETENTION_DAYS = 90


def delete_old_search_logs(*, now: datetime | None = None) -> int:
    """Delete rows older than the retention period, and only those. Returns how many went."""

    cutoff = (now or timezone.now()) - timedelta(days=SEARCH_LOG_RETENTION_DAYS)
    deleted, _per_model = SearchQueryLog.objects.filter(created_at__lt=cutoff).delete()
    return deleted


@shared_task(name="apps.catalog.tasks.purge_old_search_logs")
def purge_old_search_logs() -> int:
    return delete_old_search_logs()

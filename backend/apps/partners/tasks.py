"""Celery maintenance tasks for Partner presence and private uploads."""

from celery import shared_task

from apps.partners.coverage import locate_postal_codes
from apps.partners.services import (
    cleanup_stale_partner_document_uploads,
    expire_expired_shifts,
    expire_missing_presence_sessions,
    remind_partners_to_refresh_location,
)
from apps.partners.storage import DocumentStorageError


@shared_task(ignore_result=True)
def refresh_postal_codes(codes: list[str]) -> None:
    locate_postal_codes(codes)


@shared_task(
    autoretry_for=(RuntimeError,),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=3,
)
def reconcile_partner_presence_sessions() -> int:
    return expire_missing_presence_sessions()


@shared_task(name="apps.partners.tasks.remind_partners_to_refresh_location", ignore_result=True)
def remind_partners_to_refresh_location_task() -> int:
    """Beat sweep: one "Refresh your location" notice when a background phone goes quiet."""
    return remind_partners_to_refresh_location()


@shared_task(
    autoretry_for=(DocumentStorageError,),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=5,
)
def cleanup_partner_document_uploads() -> int:
    return cleanup_stale_partner_document_uploads()


@shared_task(
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=3,
)
def reconcile_partner_shifts() -> int:
    """Periodic Celery Beat sweep: expire finished shifts and handle missed offer thresholds."""

    return expire_expired_shifts()


@shared_task
def snapshot_partner_coverage() -> int:
    """Record this week's approved-partner counts per area (idempotent within the week)."""
    from apps.partners.services.supply import take_coverage_snapshot  # noqa: PLC0415

    return take_coverage_snapshot()

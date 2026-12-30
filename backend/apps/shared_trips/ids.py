"""The ID photos customers sent before shared trips stopped asking for them.

Nothing new is collected. What is already stored is still deleted: with the account, and when it
was never sent for a check or was refused.
"""

from datetime import timedelta
from typing import Any

from django.conf import settings
from django.db.models import QuerySet
from django.utils import timezone

from apps.foundation.storage import DocumentStorage, DocumentStorageError, get_document_storage
from apps.shared_trips.models import RiderIdCheck, RiderIdPhoto

__all__ = ["delete_unwanted_photos", "erase_id_checks"]

_Check = RiderIdCheck.Status
_Photo = RiderIdPhoto.Status


def _storage() -> DocumentStorage:
    return get_document_storage(bucket=settings.RIDER_ID_BUCKET)


# Deleting -------------------------------------------------------------------------------------


def _discard(photos: QuerySet[RiderIdPhoto]) -> None:
    """Queue the files for `delete_unwanted_photos`, which retries until storage has let go."""
    photos.filter(object_deleted_at__isnull=True).update(
        status=_Photo.FAILED, upload_expires_at=timezone.now() - timedelta(days=365)
    )


def erase_id_checks(user: Any) -> None:
    """The customer deleted their account."""
    _discard(RiderIdPhoto.objects.filter(user=user))
    RiderIdCheck.objects.filter(user=user).update(status=_Check.ERASED, review_reason="")


def delete_unwanted_photos(*, storage: DocumentStorage | None = None, batch_size: int = 100) -> int:
    """Delete photos never sent for a check, and those of checks already decided."""
    cutoff = timezone.now() - timedelta(hours=settings.PARTNER_DOCUMENT_ORPHAN_RETENTION_HOURS)
    unwanted = RiderIdPhoto.objects.filter(
        object_deleted_at__isnull=True, upload_expires_at__lte=cutoff
    )
    photos = (
        unwanted.filter(check_row__isnull=True) | unwanted.filter(status=_Photo.FAILED)
    ).order_by("upload_expires_at")[:batch_size]
    provider = storage or _storage()
    deleted = 0
    for photo in photos:
        try:
            provider.delete_object(object_key=photo.object_key)
        except DocumentStorageError:
            continue  # Left for the next run; the row must not claim a file is gone that isn't.
        deleted += RiderIdPhoto.objects.filter(pk=photo.pk).update(
            status=_Photo.FAILED, object_deleted_at=timezone.now()
        )
    return deleted

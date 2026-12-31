"""Photos of a vehicle's condition: private upload, a check of what arrived, links and deleting.

The two-step upload a licence photo uses. The photos show somebody's vehicle, number plate and
all, so they are never public: each side reaches them through a short signed link.
"""

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import timedelta
from typing import Final

from django.conf import settings
from django.utils import timezone

from apps.foundation.storage import (
    DocumentStorage,
    DocumentStorageError,
    SignedUpload,
    get_document_storage,
)
from apps.partners.services.base import SHA256_PATTERN
from apps.rental.services import RentalStateError
from apps.rental.vehicles.licences import PHOTO_SUFFIXES
from apps.rental.vehicles.models import ConditionPhoto, ConditionRecord, VehicleBooking
from apps.rental.vehicles.papers import REVIEW_URL_SECONDS, UPLOAD_LIFETIME

_Status = ConditionPhoto.Status
TOO_LARGE: Final = "The photo must be 10 MB or smaller."


def condition_storage() -> DocumentStorage:
    return get_document_storage(bucket=settings.VEHICLE_CONDITION_BUCKET)


@dataclass(frozen=True, slots=True)
class ConditionUpload:
    photo: ConditionPhoto
    signed: SignedUpload


def start_upload(
    *,
    rental: VehicleBooking,
    taken_by: str,
    angle: str,
    content_type: str,
    size_bytes: int,
    sha256: str,
) -> ConditionUpload:
    """Declare a photo and get a private address to send it to."""
    normalized = content_type.strip().lower()
    suffix = PHOTO_SUFFIXES.get(normalized)
    if suffix is None:
        raise RentalStateError("Upload a JPEG or PNG photo.", code="condition_photo_type_invalid")
    if not 0 < size_bytes <= settings.MAX_VEHICLE_CONDITION_PHOTO_BYTES:
        raise RentalStateError(TOO_LARGE, code="condition_photo_size_invalid")
    if not SHA256_PATTERN.fullmatch(sha256):
        raise RentalStateError("The photo checksum is invalid.", code="condition_photo_invalid")
    photo = ConditionPhoto.objects.create(
        rental=rental,
        taken_by=taken_by,
        angle=angle,
        object_key=f"conditions/{rental.pk}/{uuid.uuid4().hex}{suffix}",
        content_type=normalized,
        size_bytes=size_bytes,
        sha256=sha256,
        upload_expires_at=timezone.now() + UPLOAD_LIFETIME,
    )
    try:
        signed = condition_storage().create_signed_upload(object_key=photo.object_key)
    except DocumentStorageError as exc:
        ConditionPhoto.objects.filter(pk=photo.pk).update(status=_Status.FAILED)
        raise RentalStateError(
            "Uploads are not available right now. Try again.", code="condition_photo_unavailable"
        ) from exc
    return ConditionUpload(photo=photo, signed=signed)


def _check_arrival(photo: ConditionPhoto, storage: DocumentStorage) -> None:
    """Compare what storage holds with what was declared, and keep it."""
    if photo.upload_expires_at <= timezone.now():
        raise RentalStateError(
            "The upload took too long. Take the photo again.", code="condition_photo_expired"
        )
    try:
        stored = storage.verify_object(
            object_key=photo.object_key,
            maximum_size_bytes=settings.MAX_VEHICLE_CONDITION_PHOTO_BYTES,
        )
    except DocumentStorageError as exc:
        raise RentalStateError(
            "A photo could not be checked. Try again.", code="condition_photo_unavailable"
        ) from exc
    if (stored.size_bytes, stored.content_type, stored.sha256) != (
        photo.size_bytes,
        photo.content_type,
        photo.sha256,
    ):
        ConditionPhoto.objects.filter(pk=photo.pk).update(status=_Status.FAILED)
        raise RentalStateError(
            "A photo did not arrive correctly. Take it again.", code="condition_photo_mismatch"
        )
    ConditionPhoto.objects.filter(pk=photo.pk).update(status=_Status.STORED)


def arrived_photos(
    *, rental: VehicleBooking, taken_by: str, photo_ids: Sequence[uuid.UUID]
) -> list[ConditionPhoto]:
    """These photos, each of this rental, taken by this side and safely in storage.

    Reads storage, so call it before taking a lock.
    """
    photos = list(
        ConditionPhoto.objects.filter(
            pk__in=photo_ids, rental=rental, taken_by=taken_by, object_deleted_at__isnull=True
        ).exclude(status=_Status.FAILED)
    )
    if len(photos) != len(set(photo_ids)):
        raise RentalStateError(
            "A photo is missing. Take it again.", code="condition_photo_not_found"
        )
    waiting = [photo for photo in photos if photo.status == _Status.AWAITING_UPLOAD]
    if waiting:
        storage = condition_storage()
        for photo in waiting:
            _check_arrival(photo, storage)
    return photos


def photo_links(record: ConditionRecord) -> list[dict[str, object]]:
    """Every photo of a record with a 10-minute link. None when storage is down."""
    return links_for(record.photos.all())


def links_for(shown: Iterable[ConditionPhoto]) -> list[dict[str, object]]:
    order = ConditionPhoto.Angle.values
    storage = condition_storage()
    photos: Iterable[ConditionPhoto] = sorted(
        shown, key=lambda photo: (order.index(photo.angle), photo.created_at)
    )
    return [
        {
            "id": photo.pk,
            "angle": photo.angle,
            "taken_by": photo.taken_by,
            "url": _link(photo, storage),
        }
        for photo in photos
    ]


def _link(photo: ConditionPhoto, storage: DocumentStorage) -> str | None:
    if photo.object_deleted_at is not None:
        return None
    try:
        return storage.create_signed_review(
            object_key=photo.object_key, expires_in_seconds=REVIEW_URL_SECONDS
        ).review_url
    except DocumentStorageError:
        return None


def delete_unsent_photos(*, batch_size: int = 100) -> int:
    """Delete the files of photos that never became part of a record."""
    cutoff = timezone.now() - timedelta(hours=settings.PARTNER_DOCUMENT_ORPHAN_RETENTION_HOURS)
    unsent = ConditionPhoto.objects.filter(
        records__isnull=True,
        charges__isnull=True,
        incidents__isnull=True,
        fines__isnull=True,
        object_deleted_at__isnull=True,
        upload_expires_at__lte=cutoff,
    ).order_by("upload_expires_at")[:batch_size]
    storage = condition_storage()
    deleted = 0
    for photo in unsent:
        try:
            storage.delete_object(object_key=photo.object_key)
        except DocumentStorageError:
            continue  # Left for the next run; the row must not claim a file is gone that isn't.
        deleted += ConditionPhoto.objects.filter(pk=photo.pk).update(
            status=_Status.FAILED, object_deleted_at=timezone.now()
        )
    return deleted

"""The four papers every vehicle needs: private upload, expiry dates and what state each is in.

The upload is the crew-document flow (`apps.partners.crew_documents`): declare the file, PUT it to
a signed address, then the stored object is read back and compared before it counts.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.foundation.storage import (
    DocumentStorage,
    DocumentStorageError,
    SignedUpload,
    get_document_storage,
)
from apps.partners.services.base import DOCUMENT_CONTENT_TYPE_SUFFIXES, SHA256_PATTERN
from apps.rental.services import RentalStateError
from apps.rental.vehicles.models import RentalVehicle, VehiclePaper

#: A reviewer's link to the file. Signed each time the screen loads; never stored.
REVIEW_URL_SECONDS = 10 * 60
UPLOAD_LIFETIME = timedelta(hours=2)
#: The partner is warned, and the paper shows "Expires in 15 days", from this many days before.
EXPIRY_WARNING_DAYS = 15

LIVE_STATUSES = (
    VehiclePaper.Status.PENDING,
    VehiclePaper.Status.APPROVED,
    VehiclePaper.Status.REJECTED,
)

MISSING: Final = "MISSING"
CHECKING: Final = "CHECKING"
APPROVED: Final = "APPROVED"
REJECTED: Final = "REJECTED"
EXPIRES_SOON: Final = "EXPIRES_SOON"
EXPIRED: Final = "EXPIRED"
PAPER_STATES: Final = (MISSING, CHECKING, APPROVED, REJECTED, EXPIRES_SOON, EXPIRED)


@dataclass(frozen=True, slots=True)
class PaperUpload:
    paper: VehiclePaper
    signed: SignedUpload


def paper_storage() -> DocumentStorage:
    return get_document_storage(bucket=settings.VEHICLE_PAPER_BUCKET)


def current_papers(vehicle: RentalVehicle) -> dict[str, VehiclePaper]:
    """The latest version of each kind that finished uploading. Reads `papers`, so prefetch it."""
    latest: dict[str, VehiclePaper] = {}
    for paper in vehicle.papers.all():
        if paper.status not in LIVE_STATUSES:
            continue
        known = latest.get(paper.kind)
        if known is None or paper.version > known.version:
            latest[paper.kind] = paper
    return latest


def is_expired(paper: VehiclePaper, today: date) -> bool:
    return paper.expires_on is not None and paper.expires_on < today


def paper_state(paper: VehiclePaper | None, today: date) -> str:
    if paper is None:
        return MISSING
    if paper.status == VehiclePaper.Status.REJECTED:
        return REJECTED
    if is_expired(paper, today):
        return EXPIRED
    if paper.status == VehiclePaper.Status.PENDING:
        return CHECKING
    if paper.expires_on is not None and paper.expires_on <= today + timedelta(
        days=EXPIRY_WARNING_DAYS
    ):
        return EXPIRES_SOON
    return APPROVED


def papers_are_valid(papers: Iterable[VehiclePaper], today: date) -> bool:
    """Every kind has an approved paper that has not expired."""
    valid = {
        paper.kind
        for paper in papers
        if paper.status == VehiclePaper.Status.APPROVED and not is_expired(paper, today)
    }
    return valid == set(VehiclePaper.Kind.values)


def start_paper_upload(
    *,
    vehicle: RentalVehicle,
    kind: str,
    content_type: str,
    size_bytes: int,
    sha256: str,
    storage: DocumentStorage | None = None,
) -> PaperUpload:
    """Declare a file and get somewhere to put it. Nothing is reviewed yet."""
    normalized = content_type.strip().lower()
    suffix = DOCUMENT_CONTENT_TYPE_SUFFIXES.get(normalized)
    if suffix is None:
        raise RentalStateError("Upload a PDF, JPEG or PNG.", code="vehicle_paper_type_invalid")
    if size_bytes <= 0 or size_bytes > settings.MAX_VEHICLE_PAPER_SIZE_BYTES:
        raise RentalStateError(
            "The file must be 10 MB or smaller.", code="vehicle_paper_size_invalid"
        )
    if not SHA256_PATTERN.fullmatch(sha256):
        raise RentalStateError("The file checksum is invalid.", code="vehicle_paper_invalid")

    with transaction.atomic():
        # Locks the vehicle, so two uploads of one paper cannot take the same version number.
        RentalVehicle.objects.select_for_update().get(pk=vehicle.pk)
        previous = (
            VehiclePaper.objects.filter(vehicle=vehicle, kind=kind).order_by("-version").first()
        )
        paper = VehiclePaper.objects.create(
            vehicle=vehicle,
            kind=kind,
            version=(previous.version if previous else 0) + 1,
            object_key=(
                f"vehicles/{vehicle.asset.partner_id}/{vehicle.pk}/{kind.lower()}/"
                f"{uuid.uuid4().hex}{suffix}"
            ),
            content_type=normalized,
            size_bytes=size_bytes,
            sha256=sha256,
            upload_expires_at=timezone.now() + UPLOAD_LIFETIME,
        )
    # Outside the transaction: a network call must not hold the lock.
    try:
        signed = (storage or paper_storage()).create_signed_upload(object_key=paper.object_key)
    except DocumentStorageError as exc:
        VehiclePaper.objects.filter(pk=paper.pk).update(status=VehiclePaper.Status.FAILED)
        raise RentalStateError(
            "Uploads are not available right now. Try again.", code="vehicle_paper_unavailable"
        ) from exc
    return PaperUpload(paper=paper, signed=signed)


def verify_paper_upload(
    *, vehicle: RentalVehicle, paper_id: uuid.UUID, storage: DocumentStorage | None = None
) -> VehiclePaper:
    """The file has been sent. Check it is the one that was declared, then keep it for review."""
    paper = VehiclePaper.objects.filter(
        pk=paper_id, vehicle=vehicle, status=VehiclePaper.Status.AWAITING_UPLOAD
    ).first()
    if paper is None:
        raise RentalStateError(
            "This upload was not found. Choose the file again.", code="vehicle_paper_not_found"
        )
    if paper.upload_expires_at <= timezone.now():
        VehiclePaper.objects.filter(pk=paper.pk).update(status=VehiclePaper.Status.FAILED)
        raise RentalStateError(
            "The upload took too long. Choose the file again.", code="vehicle_paper_expired"
        )
    try:
        stored = (storage or paper_storage()).verify_object(
            object_key=paper.object_key,
            maximum_size_bytes=settings.MAX_VEHICLE_PAPER_SIZE_BYTES,
        )
    except DocumentStorageError as exc:
        raise RentalStateError(
            "The file could not be checked. Try again.", code="vehicle_paper_unavailable"
        ) from exc
    if (stored.size_bytes, stored.content_type, stored.sha256) != (
        paper.size_bytes,
        paper.content_type,
        paper.sha256,
    ):
        VehiclePaper.objects.filter(pk=paper.pk).update(status=VehiclePaper.Status.FAILED)
        raise RentalStateError(
            "The file did not arrive correctly. Choose it again.", code="vehicle_paper_mismatch"
        )
    return paper


def paper_url(paper: VehiclePaper, storage: DocumentStorage | None = None) -> str | None:
    """A short-lived link for a reviewer. None when storage is down, so the queue still opens."""
    if not paper.object_key or paper.object_deleted_at is not None:
        return None
    try:
        return (
            (storage or paper_storage())
            .create_signed_review(
                object_key=paper.object_key, expires_in_seconds=REVIEW_URL_SECONDS
            )
            .review_url
        )
    except DocumentStorageError:
        return None


def delete_abandoned_uploads(
    *, storage: DocumentStorage | None = None, batch_size: int = 100
) -> int:
    """Delete the files behind uploads that were never finished or failed the check."""
    cutoff = timezone.now() - timedelta(hours=settings.PARTNER_DOCUMENT_ORPHAN_RETENTION_HOURS)
    papers = VehiclePaper.objects.filter(
        object_deleted_at__isnull=True,
        status__in=(VehiclePaper.Status.AWAITING_UPLOAD, VehiclePaper.Status.FAILED),
        upload_expires_at__lte=cutoff,
    ).order_by("upload_expires_at")[:batch_size]
    provider = storage or paper_storage()
    deleted = 0
    for paper in papers:
        try:
            provider.delete_object(object_key=paper.object_key)
        except DocumentStorageError:
            continue  # Left for the next run; the row must not claim a file is gone that isn't.
        deleted += VehiclePaper.objects.filter(pk=paper.pk).update(
            status=VehiclePaper.Status.FAILED, object_deleted_at=timezone.now()
        )
    return deleted

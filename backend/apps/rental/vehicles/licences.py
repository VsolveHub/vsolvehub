"""Driving licences: adding one, and whether it covers a rental.

`require_licence` is the gate. Nothing may take a customer's money for a vehicle without it. It
looks at the whole rental, not only today: the licence must still be valid on the return day.

There is no approval to wait for. The checks here use what the customer typed, and the partner
compares the original with it before handing the vehicle over (`handover.check_licence`).

A licence number, a date of birth or a file link never goes into a log, a notice or an audit row.
"""

import re
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Final

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import QuerySet
from django.utils import timezone

from apps.foundation.storage import (
    DocumentStorage,
    DocumentStorageError,
    SignedUpload,
    get_document_storage,
)
from apps.identity.services import record_access_event
from apps.partners.services.base import SHA256_PATTERN
from apps.rental.models import RentalBooking
from apps.rental.services import RentalStateError
from apps.rental.vehicles.browse import minimum_age
from apps.rental.vehicles.kinds import VehicleKind
from apps.rental.vehicles.models import (
    DrivingLicence,
    LicenceClass,
    LicencePhoto,
    RentalVehicle,
    VehicleBooking,
)
from apps.rental.vehicles.papers import REVIEW_URL_SECONDS, UPLOAD_LIFETIME
from apps.rental.vehicles.rules import MINIMUM_AGE, rules_in_force
from common.observability.context import get_request_id

#: Photos only: at handover the partner compares the picture with the person.
PHOTO_SUFFIXES: Final = {"image/jpeg": ".jpg", "image/png": ".png"}
#: State code first, then the office, year and serial. Older licences are shorter.
NUMBER_PATTERN: Final = re.compile(r"[A-Z]{2}[A-Z0-9]{7,18}")
OLDEST_AGE: Final = 100

REVEAL_ACTION: Final = "operations.driving_licence.reveal"

EXPIRED: Final = "licence_expired"
ENDS_TOO_SOON: Final = "licence_expires_before_return"
UNDER_AGE: Final = "licence_under_age"
WRONG_CLASS: Final = "licence_wrong_class"
#: A partner said it does not match the original, and Operations has not cleared that.
MISMATCH: Final = "licence_mismatch"
PROBLEMS: Final[dict[str, str]] = {
    EXPIRED: "Your licence has expired. Upload a valid one.",
    ENDS_TOO_SOON: "Your licence expires before the return date. Upload a valid one.",
    UNDER_AGE: "You're below the minimum rental age.",
    WRONG_CLASS: "Your licence does not cover this vehicle class.",
    MISMATCH: "This licence did not match at the handover. Add your own valid licence.",
}

MISSING: Final = "MISSING"
ADDED: Final = "ADDED"
#: There is a licence, but it does not cover this rental.
NOT_VALID: Final = "NOT_VALID"
LICENCE_STATES: Final = (MISSING, ADDED, NOT_VALID)

_Status = DrivingLicence.Status


# Does a licence cover a rental? ---------------------------------------------------------------


def class_needed(vehicle: RentalVehicle) -> str:
    if vehicle.kind == VehicleKind.CAR:
        return LicenceClass.LMV
    if vehicle.gearbox == RentalVehicle.Gearbox.GEARLESS:
        return LicenceClass.MCWOG
    return LicenceClass.MCWG


def covers(held: str, needed: str) -> bool:
    # Somebody licensed to ride with gears may ride without them. Not the other way round.
    return held == needed or (held, needed) == (LicenceClass.MCWG, LicenceClass.MCWOG)


def age_on(born: date, day: date) -> int:
    return day.year - born.year - ((day.month, day.day) < (born.month, born.day))


def age_needed(licence_class: str) -> int:
    kind = VehicleKind.CAR if licence_class == LicenceClass.LMV else VehicleKind.BIKE
    return minimum_age(kind, rules_in_force()) or MINIMUM_AGE


@dataclass(frozen=True, slots=True)
class Need:
    """What one rental asks of a licence."""

    licence_class: str
    starts_on: date
    ends_on: date

    @classmethod
    def of(cls, licence_class: str, starts_at: datetime | None, days: int | None) -> "Need":
        """Days that have passed count as today: a licence kept for later must work from now on."""
        today = timezone.localdate()
        if starts_at is None:
            return cls(licence_class, today, today)
        ends_at = starts_at + timedelta(days=days or 0)
        return cls(
            licence_class,
            max(timezone.localdate(starts_at), today),
            max(timezone.localdate(ends_at), today),
        )


def licence_problem(
    *, expires_on: date, born: date | None, licence_class: str, need: Need
) -> str | None:
    """Why a licence does not cover this rental, or None when it does."""
    if expires_on < timezone.localdate():
        return EXPIRED
    if expires_on < need.ends_on:
        return ENDS_TOO_SOON
    if born is None or age_on(born, need.starts_on) < age_needed(need.licence_class):
        return UNDER_AGE
    if not covers(licence_class, need.licence_class):
        return WRONG_CLASS
    return None


def problem_with(licence: DrivingLicence, need: Need) -> str | None:
    return licence_problem(
        expires_on=licence.expires_on,
        born=licence.date_of_birth,
        licence_class=licence.licence_class,
        need=need,
    )


def _licences_in_use(customer: Any) -> QuerySet[DrivingLicence]:
    """Newest first."""
    return (
        DrivingLicence.objects.filter(customer=customer, status=_Status.ACTIVE)
        .select_related("vehicle__asset")
        .order_by("-created_at")
    )


def _is_reported(licence: DrivingLicence) -> bool:
    """A partner said it does not match, and Operations has not cleared that."""
    return licence.rentals.filter(licence_mismatch_at__isnull=False).exists()


def usable_licence(customer: Any, need: Need) -> DrivingLicence | None:
    """A licence that covers this rental from its first day to its last."""
    for licence in _licences_in_use(customer):
        if problem_with(licence, need) is None and not _is_reported(licence):
            return licence
    return None


def require_licence(
    *, customer: Any, vehicle: RentalVehicle, starts_at: datetime, days: int
) -> DrivingLicence:
    """The licence for this rental. Refuses, with a reason to show, when there is none.

    Every path to paying for a vehicle must call this on the server first.
    """
    need = Need.of(class_needed(vehicle), starts_at, days)
    licence = usable_licence(customer, need)
    if licence is not None:
        return licence
    status = licence_status(customer=customer, vehicle=vehicle, starts_at=starts_at, days=days)
    if status.problem:
        raise RentalStateError(PROBLEMS[status.problem], code=status.problem)
    raise RentalStateError("Add your driving licence.", code="licence_required")


# What the customer sees -----------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class LicenceStatus:
    state: str
    needed_class: str | None
    minimum_age: int | None
    #: A `PROBLEMS` code, while the state is NOT_VALID.
    problem: str | None = None
    #: What to do about it, for NOT_VALID. Else empty.
    message: str = ""
    expires_on: date | None = None
    vehicle: RentalVehicle | None = None
    starts_at: datetime | None = None
    days: int | None = None


def licence_status(
    *,
    customer: Any,
    vehicle: RentalVehicle | None = None,
    starts_at: datetime | None = None,
    days: int | None = None,
) -> LicenceStatus:
    """Where the customer stands for one rental, or for the one they last added a licence for."""
    newest = _licences_in_use(customer).first()
    if vehicle is not None:
        needed = class_needed(vehicle)
    elif newest is not None:
        needed = newest.licence_class
        vehicle, starts_at, days = newest.vehicle, newest.starts_at, newest.days
    else:
        return LicenceStatus(state=MISSING, needed_class=None, minimum_age=None)

    need = Need.of(needed, starts_at, days)

    def answer(state: str, **more: Any) -> LicenceStatus:
        return LicenceStatus(
            state=state,
            needed_class=needed,
            minimum_age=age_needed(needed),
            vehicle=vehicle,
            starts_at=starts_at,
            days=days,
            **more,
        )

    usable = usable_licence(customer, need)
    if usable is not None:
        return answer(ADDED, expires_on=usable.expires_on)
    if newest is None:
        return answer(MISSING)
    problem = MISMATCH if _is_reported(newest) else problem_with(newest, need) or WRONG_CLASS
    return answer(
        NOT_VALID, problem=problem, message=PROBLEMS[problem], expires_on=newest.expires_on
    )


# Adding a licence -----------------------------------------------------------------------------


def licence_storage() -> DocumentStorage:
    return get_document_storage(bucket=settings.DRIVING_LICENCE_BUCKET)


@dataclass(frozen=True, slots=True)
class PhotoUpload:
    photo: LicencePhoto
    signed: SignedUpload


def start_photo_upload(
    *,
    customer: Any,
    side: str,
    content_type: str,
    size_bytes: int,
    sha256: str,
    storage: DocumentStorage | None = None,
) -> PhotoUpload:
    """Declare a photo and get a private address to send it to."""
    normalized = content_type.strip().lower()
    suffix = PHOTO_SUFFIXES.get(normalized)
    if suffix is None:
        raise RentalStateError("Upload a JPEG or PNG photo.", code="licence_photo_type_invalid")
    if not 0 < size_bytes <= settings.MAX_DRIVING_LICENCE_PHOTO_BYTES:
        raise RentalStateError(
            "The photo must be 10 MB or smaller.", code="licence_photo_size_invalid"
        )
    if not SHA256_PATTERN.fullmatch(sha256):
        raise RentalStateError("The photo checksum is invalid.", code="licence_photo_invalid")
    photo = LicencePhoto.objects.create(
        customer=customer,
        side=side,
        object_key=f"licences/{customer.pk}/{uuid.uuid4().hex}{suffix}",
        content_type=normalized,
        size_bytes=size_bytes,
        sha256=sha256,
        upload_expires_at=timezone.now() + UPLOAD_LIFETIME,
    )
    try:
        signed = (storage or licence_storage()).create_signed_upload(object_key=photo.object_key)
    except DocumentStorageError as exc:
        LicencePhoto.objects.filter(pk=photo.pk).update(status=LicencePhoto.Status.FAILED)
        raise RentalStateError(
            "Uploads are not available right now. Try again.", code="licence_photo_unavailable"
        ) from exc
    return PhotoUpload(photo=photo, signed=signed)


def _arrived_photo(
    customer: Any, side: str, photo_id: uuid.UUID, storage: DocumentStorage
) -> LicencePhoto:
    """The photo as it was declared, checked against what storage really holds."""
    photo = LicencePhoto.objects.filter(
        pk=photo_id, customer=customer, side=side, licence__isnull=True
    ).first()
    if photo is None or photo.status == LicencePhoto.Status.FAILED:
        raise RentalStateError("Upload the photo again.", code="licence_photo_not_found")
    if photo.status == LicencePhoto.Status.STORED:
        return photo
    if photo.upload_expires_at <= timezone.now():
        raise RentalStateError(
            "The upload took too long. Choose the photo again.", code="licence_photo_expired"
        )
    try:
        stored = storage.verify_object(
            object_key=photo.object_key,
            maximum_size_bytes=settings.MAX_DRIVING_LICENCE_PHOTO_BYTES,
        )
    except DocumentStorageError as exc:
        raise RentalStateError(
            "The photo could not be checked. Try again.", code="licence_photo_unavailable"
        ) from exc
    if (stored.size_bytes, stored.content_type, stored.sha256) != (
        photo.size_bytes,
        photo.content_type,
        photo.sha256,
    ):
        LicencePhoto.objects.filter(pk=photo.pk).update(status=LicencePhoto.Status.FAILED)
        raise RentalStateError(
            "The photo did not arrive correctly. Choose it again.", code="licence_photo_mismatch"
        )
    LicencePhoto.objects.filter(pk=photo.pk).update(status=LicencePhoto.Status.STORED)
    return photo


def normalized_number(raw: str) -> str:
    number = re.sub(r"[\s/-]", "", raw).upper()
    if not NUMBER_PATTERN.fullmatch(number):
        raise RentalStateError(
            "Check the licence number. It starts with two letters, like TS.",
            code="licence_number_invalid",
        )
    return number


def submit_licence(
    *,
    customer: Any,
    vehicle: RentalVehicle,
    starts_at: datetime,
    days: int,
    licence_number: str,
    expires_on: date,
    date_of_birth: date,
    front_id: uuid.UUID,
    back_id: uuid.UUID,
    storage: DocumentStorage | None = None,
) -> DrivingLicence:
    """Add a licence. One that could not be used for this rental is refused."""
    added = DrivingLicence.objects.filter(
        customer=customer, status=_Status.ACTIVE, photos=front_id
    ).first()
    if added is not None:
        return added  # A double tap, or a retry after the answer was lost.
    number = normalized_number(licence_number)
    today = timezone.localdate()
    if date_of_birth >= today or age_on(date_of_birth, today) > OLDEST_AGE:
        raise RentalStateError("Check the date of birth.", code="licence_birth_date_invalid")
    needed = class_needed(vehicle)
    problem = licence_problem(
        expires_on=expires_on,
        born=date_of_birth,
        licence_class=needed,  # Only the partner can see at the handover which it really has.
        need=Need.of(needed, starts_at, days),
    )
    if problem:
        raise RentalStateError(PROBLEMS[problem], code=problem)

    # Outside the transaction: a network call must not hold the lock.
    provider = storage or licence_storage()
    photos = [
        _arrived_photo(customer, LicencePhoto.Side.FRONT, front_id, provider),
        _arrived_photo(customer, LicencePhoto.Side.BACK, back_id, provider),
    ]
    with transaction.atomic():
        # Locks the person, so two submits at once cannot both be in use for one class.
        get_user_model().objects.select_for_update().get(pk=customer.pk)
        # The newest is the correction, even when an older one claimed a later expiry.
        replaced = [
            licence.pk
            for licence in DrivingLicence.objects.filter(customer=customer, status=_Status.ACTIVE)
            if covers(needed, licence.licence_class)
        ]
        # A paid booking still needs the photos of the licence it was paid with. No others do.
        _discard_photos(LicencePhoto.objects.filter(licence__in=replaced, licence__rentals=None))
        DrivingLicence.objects.filter(pk__in=replaced).update(
            status=_Status.SUPERSEDED, updated_at=timezone.now()
        )
        licence = DrivingLicence.objects.create(
            customer=customer,
            vehicle=vehicle,
            starts_at=starts_at,
            days=days,
            licence_class=needed,
            licence_number=number,
            expires_on=expires_on,
            date_of_birth=date_of_birth,
        )
        attached = LicencePhoto.objects.filter(
            pk__in=[photo.pk for photo in photos],
            licence__isnull=True,
            status=LicencePhoto.Status.STORED,
        ).update(licence=licence)
        if attached != len(photos):
            raise RentalStateError("Upload the photos again.", code="licence_photo_not_found")
    return licence


# Showing it -----------------------------------------------------------------------------------


def open_licence(*, booking_id: uuid.UUID, actor: Any) -> DrivingLicence:
    """The licence a partner reported, for Operations. Who opened it is recorded first."""
    rental = (
        VehicleBooking.objects.filter(
            pk=booking_id,
            booking__status=RentalBooking.Status.CONFIRMED,
            licence_mismatch_at__isnull=False,
        )
        .select_related("licence__customer")
        .first()
    )
    if rental is None or rental.licence is None or rental.licence.status == _Status.ERASED:
        raise RentalStateError(
            "There is no licence problem waiting on this booking.", code="licence_mismatch_missing"
        )
    record_access_event(
        actor=actor,
        subject_user=rental.licence.customer,
        action=REVEAL_ACTION,
        object_type="driving_licence",
        object_id=rental.licence.pk,
        request_id=get_request_id() or "",
        metadata={"booking_id": str(booking_id)},
    )
    return rental.licence


def photo_urls(
    licence: DrivingLicence, storage: DocumentStorage | None = None
) -> dict[str, str | None]:
    """A 10-minute link for each side. None when storage is down, so the page still opens."""
    links: dict[str, str | None] = dict.fromkeys(LicencePhoto.Side.values)
    provider = storage or licence_storage()
    for photo in licence.photos.filter(object_deleted_at__isnull=True):
        try:
            signed = provider.create_signed_review(
                object_key=photo.object_key, expires_in_seconds=REVIEW_URL_SECONDS
            )
        except DocumentStorageError:
            continue
        links[photo.side] = signed.review_url
    return links


# Deleting -------------------------------------------------------------------------------------


def _discard_photos(photos: QuerySet[LicencePhoto]) -> None:
    """Queue the files for `delete_unwanted_photos`, which retries until storage has let go."""
    photos.filter(object_deleted_at__isnull=True).update(
        status=LicencePhoto.Status.FAILED, upload_expires_at=timezone.now() - timedelta(days=365)
    )


def erase_customer_licences(customer: Any) -> None:
    """The customer deleted their account: blank the details and queue every photo."""
    _discard_photos(LicencePhoto.objects.filter(customer=customer))
    DrivingLicence.objects.filter(customer=customer).update(
        status=_Status.ERASED,
        licence_number="",
        date_of_birth=None,
        updated_at=timezone.now(),
    )


def delete_unwanted_photos(*, storage: DocumentStorage | None = None, batch_size: int = 100) -> int:
    """Delete the files of uploads never added to a licence, and of licences no longer needed."""
    cutoff = timezone.now() - timedelta(hours=settings.PARTNER_DOCUMENT_ORPHAN_RETENTION_HOURS)
    unwanted = LicencePhoto.objects.filter(
        object_deleted_at__isnull=True, upload_expires_at__lte=cutoff
    )
    photos = (
        unwanted.filter(licence__isnull=True) | unwanted.filter(status=LicencePhoto.Status.FAILED)
    ).order_by("upload_expires_at")[:batch_size]
    provider = storage or licence_storage()
    deleted = 0
    for photo in photos:
        try:
            provider.delete_object(object_key=photo.object_key)
        except DocumentStorageError:
            continue  # Left for the next run; the row must not claim a file is gone that isn't.
        deleted += LicencePhoto.objects.filter(pk=photo.pk).update(
            status=LicencePhoto.Status.FAILED, object_deleted_at=timezone.now()
        )
    return deleted

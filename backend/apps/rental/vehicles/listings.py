"""Listing a vehicle: draft, papers, approval by Operations, then on sale.

A tool goes on sale the moment it is saved (`services.auto_publish_asset`). A vehicle never does.
The listing status is kept on the asset, as for tools, so its meaning does not change:

- ``DRAFT`` until the partner sends it, then ``PENDING`` while Operations checks it;
- ``APPROVED`` (on sale) or ``PAUSED`` after approval, ``REJECTED`` when something must be fixed;
- changing the photos, the details Operations checked, or a paper sends it back to ``PENDING``.
  Changing the price does not.

A vehicle whose papers have run out is hidden by the expiry date itself (`listing_state`,
`live_vehicles`), so it is off sale from midnight even if the daily job is late.
"""

import re
from collections.abc import Iterable
from datetime import date, timedelta
from typing import Any, Final
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import Count, Q, QuerySet
from django.utils import timezone

from apps.identity.account_status import pending_deletion_user_ids
from apps.locations.pins import KeepPin, apply_pin
from apps.partners.models import PartnerApplication, PartnerProfile
from apps.rental.models import (
    RentalAsset,
    RentalAssetMedia,
    RentalBooking,
    RentalModerationEvent,
)
from apps.rental.pickup_address import missing_parts
from apps.rental.pickup_hours import (
    DEFAULT_CLOSES_AT,
    DEFAULT_OPENS_AT,
    DayHours,
    hours_are_set,
    save_pickup_hours,
)
from apps.rental.services import (
    RentalStateError,
    _apply_pickup_address,
    _require_rental_capability,
    partner_owns_rental_photo,
)
from apps.rental.vehicles.kinds import VehicleKind, variant_for
from apps.rental.vehicles.models import RentalVehicle, VehiclePaper
from apps.rental.vehicles.notices import notify_partner
from apps.rental.vehicles.papers import current_papers, is_expired, papers_are_valid
from apps.rental.vehicles.rules import rules_in_force

DRAFT: Final = "DRAFT"
IN_REVIEW: Final = "IN_REVIEW"
LIVE: Final = "LIVE"
PAUSED: Final = "PAUSED"
CHANGES_NEEDED: Final = "CHANGES_NEEDED"
PAPERS_EXPIRED: Final = "PAPERS_EXPIRED"
LISTING_STATES: Final = (DRAFT, IN_REVIEW, LIVE, PAUSED, CHANGES_NEEDED, PAPERS_EXPIRED)

CAR_FEATURES: Final = ("AIR_CONDITIONING", "BLUETOOTH", "AIRBAGS")

#: The label is kept as the photo's caption. The first four are required.
PHOTO_ANGLES: Final[dict[str, str]] = {
    "FRONT": "Front",
    "REAR": "Rear",
    "LEFT": "Left",
    "RIGHT": "Right",
    "INTERIOR": "Interior",
    "DASHBOARD": "Dashboard",
    "OTHER": "Other",
}
ANGLES: Final = tuple(PHOTO_ANGLES)
REQUIRED_ANGLES: Final = ("FRONT", "REAR", "LEFT", "RIGHT")
MAX_PHOTOS = 8

MINIMUM_YEAR = 1990
#: "TS09AB1234", or a Bharat series number, "22BH1234AA".
_NUMBER = re.compile(r"[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2}")
_NUMBER_PARTS = re.compile(r"([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})")

#: Details Operations compares with the papers and photos.
REVIEWED_FIELDS: Final = frozenset(
    {
        "kind",
        "make",
        "model",
        "year",
        "registration_number",
        "colour",
        "fuel",
        "gearbox",
        "body_type",
        "seats",
        "engine_cc",
    }
)
_ASSET_FIELDS: Final = frozenset(
    {"daily_rate_paise", "deposit_paise", "description", "delivery_available"}
)
_ADDRESS_FIELDS: Final = ("pickup_address_line", "pickup_area", "pickup_city", "pickup_pincode")

#: A booking that still needs the vehicle, or whose money is not settled.
OPEN_BOOKING_STATUSES = (
    RentalBooking.Status.AWAITING_TRANSPORT_QUOTE,
    RentalBooking.Status.PENDING_PAYMENT,
    RentalBooking.Status.CONFIRMED,
    RentalBooking.Status.HANDOVER,
    RentalBooking.Status.DISPUTED,
)

_Moderation = RentalAsset.ModerationStatus


def clean_number(raw: str) -> str:
    """ "ts 09 ab-1234" -> "TS09AB1234". Refused when it is not an Indian vehicle number."""
    number = re.sub(r"[^A-Z0-9]", "", raw.upper())
    if not _NUMBER.fullmatch(number):
        raise RentalStateError(
            "Enter the vehicle number as on the number plate, like TS 09 AB 1234.",
            code="vehicle_number_invalid",
        )
    return number


def display_number(number: str) -> str:
    parts = _NUMBER_PARTS.fullmatch(number)
    return " ".join(part for part in parts.groups() if part) if parts else number


def vehicles_of(partner: PartnerProfile) -> QuerySet[RentalVehicle]:
    return (
        RentalVehicle.objects.filter(asset__partner=partner, retired_at__isnull=True)
        .select_related("asset")
        .prefetch_related("papers", "asset__media")
        .annotate(
            open_bookings=Count(
                "asset__bookings", filter=Q(asset__bookings__status__in=OPEN_BOOKING_STATUSES)
            )
        )
    )


def listing_state(vehicle: RentalVehicle, today: date) -> str:
    status = vehicle.asset.moderation_status
    if status == _Moderation.DRAFT:
        return DRAFT
    if status == _Moderation.PENDING:
        return IN_REVIEW
    if status in (_Moderation.APPROVED, _Moderation.PAUSED):
        if not papers_are_valid(vehicle.papers.all(), today):
            return PAPERS_EXPIRED
        return LIVE if status == _Moderation.APPROVED else PAUSED
    return CHANGES_NEEDED


def live_vehicles(today: date) -> QuerySet[RentalVehicle]:
    """Vehicles a customer may find: approved, on sale, papers valid today, owner active."""
    vehicles = RentalVehicle.objects.filter(
        retired_at__isnull=True,
        asset__moderation_status=_Moderation.APPROVED,
        asset__current_status=RentalAsset.Status.ACTIVE,
        asset__partner__application__status=PartnerApplication.Status.APPROVED,
    ).exclude(asset__partner__user_id__in=pending_deletion_user_ids())
    for kind in VehiclePaper.Kind.values:
        # One filter per kind, so every kind must have a valid paper.
        vehicles = vehicles.filter(
            pk__in=VehiclePaper.objects.filter(
                kind=kind, status=VehiclePaper.Status.APPROVED, expires_on__gte=today
            ).values("vehicle_id")
        )
    return vehicles.select_related("asset", "asset__partner").prefetch_related("asset__media")


def missing_for_review(vehicle: RentalVehicle, today: date) -> list[str]:
    """What still stops the partner sending this vehicle to Operations, in screen order."""
    asset = vehicle.asset
    todo: list[str] = []
    angles = {media.caption for media in asset.media.all()}
    missing_angles = [
        PHOTO_ANGLES[angle].lower()
        for angle in REQUIRED_ANGLES
        if PHOTO_ANGLES[angle] not in angles
    ]
    if missing_angles:
        todo.append(f"Add photos: {', '.join(missing_angles)}.")
    papers = current_papers(vehicle)
    for kind in VehiclePaper.Kind:
        paper = papers.get(kind.value)
        if paper is None:
            todo.append(f"Upload the {kind.label.lower()}.")
        elif paper.status == VehiclePaper.Status.REJECTED:
            todo.append(f"Replace the {kind.label.lower()}.")
        elif paper.expires_on is None:
            todo.append(f"Add the expiry date of the {kind.label.lower()}.")
        elif is_expired(paper, today):
            todo.append(f"The {kind.label.lower()} has expired. Upload a new one.")
    if asset.daily_rate_paise <= 0:
        todo.append("Set the daily price.")
    if missing := missing_parts(asset):
        todo.append(f"Add the pickup {', '.join(missing)}.")
    if asset.pickup_latitude is None:
        # Customers search by distance: without a pin the vehicle would never be found.
        todo.append("Set the pickup place on the map.")
    return todo


def _check_details(vehicle: RentalVehicle) -> None:
    this_year = timezone.localdate().year
    if not MINIMUM_YEAR <= vehicle.year <= this_year + 1:
        raise RentalStateError(
            f"Enter a year from {MINIMUM_YEAR} to {this_year + 1}.", code="vehicle_year_invalid"
        )
    car = vehicle.kind == VehicleKind.CAR
    gearboxes = (
        (RentalVehicle.Gearbox.MANUAL, RentalVehicle.Gearbox.AUTOMATIC)
        if car
        else (RentalVehicle.Gearbox.GEARED, RentalVehicle.Gearbox.GEARLESS)
    )
    if vehicle.gearbox not in gearboxes:
        raise RentalStateError("Choose the gearbox.", code="vehicle_gearbox_invalid")
    if car:
        if vehicle.seats is None:
            raise RentalStateError("Choose the number of seats.", code="vehicle_seats_required")
        if not vehicle.body_type:
            raise RentalStateError("Choose the body type.", code="vehicle_body_type_required")
        vehicle.engine_cc, vehicle.helmet_count, vehicle.helmet_sizes = None, 0, ""
        return
    if vehicle.fuel == RentalVehicle.Fuel.ELECTRIC:
        vehicle.engine_cc = None
    elif not vehicle.engine_cc:
        raise RentalStateError("Enter the engine size.", code="vehicle_engine_required")
    vehicle.seats, vehicle.features, vehicle.body_type = None, [], ""


def _set_photos(asset: RentalAsset, partner: PartnerProfile, photos: list[dict[str, str]]) -> bool:
    """Replace the photos, first one the cover. Returns whether anything changed."""
    wanted = [(photo["url"], PHOTO_ANGLES[photo["angle"]]) for photo in photos]
    if len({url for url, _ in wanted}) != len(wanted):
        raise RentalStateError("Each photo can be used once.", code="vehicle_photo_repeated")
    current = [(media.url, media.caption) for media in asset.media.all()]
    if wanted == current:
        return False
    known = {url for url, _ in current}
    if not all(
        url in known or partner_owns_rental_photo(partner=partner, url=url) for url, _ in wanted
    ):
        raise RentalStateError(
            "Upload photos from this form instead of pasting links.", code="vehicle_photo_invalid"
        )
    asset.media.all().delete()
    RentalAssetMedia.objects.bulk_create(
        RentalAssetMedia(asset=asset, url=url, caption=caption, display_order=order)
        for order, (url, caption) in enumerate(wanted)
    )
    # Only the pictures or their angles need a new check, not a new cover.
    return set(wanted) != set(current)


def _save_asset(
    asset: RentalAsset, partner: PartnerProfile, changes: dict[str, Any], *, new: bool
) -> None:
    for field in _ASSET_FIELDS & changes.keys():
        setattr(asset, field, changes[field])
    _apply_pickup_address(
        asset, {field: changes.get(field) for field in _ADDRESS_FIELDS}, keep_location_text=False
    )
    apply_pin(
        asset,
        changes.get("pickup_pin", KeepPin.KEEP),
        latitude="pickup_latitude",
        longitude="pickup_longitude",
    )
    if new and not asset.pickup_address_line:
        # Most partners keep every vehicle at one place: start from the last one they used.
        last = RentalAsset.objects.filter(partner=partner).order_by("-created_at").first()
        if last is not None:
            for field in (*_ADDRESS_FIELDS, "location_text", "pickup_latitude", "pickup_longitude"):
                setattr(asset, field, getattr(last, field))
    asset.save()


def _duplicate() -> RentalStateError:
    return RentalStateError("This number is already listed.", code="vehicle_already_listed")


def _save_vehicle(vehicle: RentalVehicle) -> None:
    taken = RentalVehicle.objects.filter(
        registration_number=vehicle.registration_number, retired_at__isnull=True
    ).exclude(pk=vehicle.pk)
    if taken.exists():
        raise _duplicate()
    try:
        # A savepoint: two partners adding one number at once meet at the unique constraint.
        with transaction.atomic():
            vehicle.save()
    except IntegrityError as exc:
        raise _duplicate() from exc


@transaction.atomic
def create_vehicle(*, partner: PartnerProfile, details: dict[str, Any]) -> RentalVehicle:
    """Save a new vehicle as a draft. Nothing is sent to Operations yet."""
    _require_rental_capability(partner)
    changes = dict(details)
    photos = changes.pop("photos", [])
    vehicle = RentalVehicle(
        **{
            key: value
            for key, value in changes.items()
            if key not in _ASSET_FIELDS and key not in _ADDRESS_FIELDS and key != "pickup_pin"
        }
    )
    vehicle.registration_number = clean_number(vehicle.registration_number)
    _check_details(vehicle)
    if "late_fee_per_hour_paise" not in changes:
        rules = rules_in_force()
        vehicle.late_fee_per_hour_paise = rules.late_fee_per_hour_paise if rules else 0
    asset = RentalAsset(
        partner=partner,
        variant=variant_for(vehicle.kind),
        title=f"{vehicle.make} {vehicle.model}",
        daily_rate_paise=0,
        quantity_available=1,
        moderation_status=_Moderation.DRAFT,
    )
    _save_asset(asset, partner, changes, new=True)
    vehicle.asset = asset
    _save_vehicle(vehicle)
    _set_photos(asset, partner, photos)
    return vehicle


def _locked(vehicle_id: UUID) -> RentalVehicle:
    # The asset is the row every booking locks too, so listing changes and bookings take turns.
    RentalAsset.objects.select_for_update().get(pk=vehicle_id)
    return RentalVehicle.objects.select_related("asset__partner").get(pk=vehicle_id)


def own_vehicle_locked(partner: PartnerProfile, vehicle_id: UUID) -> RentalVehicle:
    """The partner's vehicle, locked for the rest of the transaction."""
    vehicle = _locked(vehicle_id)
    if vehicle.asset.partner_id != partner.id or vehicle.retired_at is not None:
        raise PermissionError("This vehicle isn't yours to change.")
    return vehicle


def _back_to_review(vehicle: RentalVehicle) -> None:
    """Something Operations checked has changed."""
    vehicle.revision += 1
    fields = ["revision", "updated_at"]
    asset = vehicle.asset
    if asset.moderation_status in (_Moderation.APPROVED, _Moderation.PAUSED):
        vehicle.go_live_when_approved = asset.moderation_status == _Moderation.APPROVED
        vehicle.submitted_at = timezone.now()
        fields += ["go_live_when_approved", "submitted_at"]
        _set_status(vehicle, _Moderation.PENDING, "")
        _record(vehicle, RentalModerationEvent.Action.SUBMITTED, asset.partner.user, "Changed")
    vehicle.save(update_fields=fields)


def _set_status(vehicle: RentalVehicle, status: str, reason: str) -> None:
    vehicle.asset.moderation_status = status
    vehicle.asset.moderation_reason = reason[:480]
    vehicle.asset.save(update_fields=("moderation_status", "moderation_reason", "updated_at"))


def _record(vehicle: RentalVehicle, action: str, actor: Any, reason: str) -> None:
    RentalModerationEvent.objects.create(
        asset=vehicle.asset, action=action, actor=actor, reason=reason[:480]
    )


@transaction.atomic
def update_vehicle(
    *, partner: PartnerProfile, vehicle_id: UUID, changes: dict[str, Any]
) -> RentalVehicle:
    """Save edits. Only a change to something Operations checked sends it back for review."""
    _require_rental_capability(partner)
    vehicle = own_vehicle_locked(partner, vehicle_id)
    changes = dict(changes)
    photos = changes.pop("photos", None)
    if "registration_number" in changes:
        changes["registration_number"] = clean_number(changes["registration_number"])
    before = {field: getattr(vehicle, field) for field in REVIEWED_FIELDS}
    for key, value in changes.items():
        if key in _ASSET_FIELDS or key in _ADDRESS_FIELDS or key == "pickup_pin":
            continue
        setattr(vehicle, key, value)
    _check_details(vehicle)
    asset = vehicle.asset
    if vehicle.kind != before["kind"]:
        asset.variant = variant_for(vehicle.kind)
    asset.title = f"{vehicle.make} {vehicle.model}"
    _save_asset(asset, partner, changes, new=False)
    _save_vehicle(vehicle)
    review = any(getattr(vehicle, field) != value for field, value in before.items())
    if photos is not None and _set_photos(asset, partner, photos):
        review = True
    if review:
        _back_to_review(vehicle)
    return vehicle


@transaction.atomic
def paper_uploaded(*, vehicle_id: UUID, paper: VehiclePaper, expires_on: date | None) -> None:
    """A checked file joins the review. An approved earlier version stays until this is approved."""
    vehicle = _locked(vehicle_id)
    VehiclePaper.objects.filter(
        vehicle=vehicle, kind=paper.kind, status=VehiclePaper.Status.PENDING
    ).update(status=VehiclePaper.Status.SUPERSEDED)
    changed = VehiclePaper.objects.filter(
        pk=paper.pk, status=VehiclePaper.Status.AWAITING_UPLOAD
    ).update(status=VehiclePaper.Status.PENDING, expires_on=expires_on, updated_at=timezone.now())
    if changed:
        _back_to_review(vehicle)


@transaction.atomic
def set_paper_expiry(*, vehicle_id: UUID, paper_id: UUID, expires_on: date) -> None:
    """Correct the date typed for a paper nobody has checked yet."""
    vehicle = _locked(vehicle_id)
    paper = VehiclePaper.objects.filter(pk=paper_id, vehicle=vehicle).first()
    if paper is None or paper.status not in (
        VehiclePaper.Status.PENDING,
        VehiclePaper.Status.APPROVED,
    ):
        raise RentalStateError("Upload the paper first.", code="vehicle_paper_not_found")
    if paper.expires_on == expires_on:
        return
    if paper.status == VehiclePaper.Status.APPROVED:
        raise RentalStateError(
            "This paper is already approved. Upload the new one to change its date.",
            code="vehicle_paper_approved",
        )
    paper.expires_on = expires_on
    paper.save(update_fields=("expires_on", "updated_at"))
    _back_to_review(vehicle)


@transaction.atomic
def submit_vehicle(*, partner: PartnerProfile, vehicle_id: UUID) -> RentalVehicle:
    """Send the vehicle to Operations. It never goes on sale from here."""
    _require_rental_capability(partner)
    vehicle = own_vehicle_locked(partner, vehicle_id)
    if vehicle.asset.moderation_status == _Moderation.PENDING:
        return vehicle  # A double tap.
    if vehicle.asset.moderation_status not in (_Moderation.DRAFT, _Moderation.REJECTED):
        raise RentalStateError("This vehicle is already approved.", code="vehicle_already_approved")
    if todo := missing_for_review(vehicle, timezone.localdate()):
        raise RentalStateError(" ".join(todo), code="vehicle_incomplete")
    if not hours_are_set(partner.id):
        save_pickup_hours(
            partner=partner,
            days=[
                DayHours(weekday=day, opens_at=DEFAULT_OPENS_AT, closes_at=DEFAULT_CLOSES_AT)
                for day in range(7)
            ],
        )
    vehicle.submitted_at = timezone.now()
    vehicle.save(update_fields=("submitted_at", "updated_at"))
    _set_status(vehicle, _Moderation.PENDING, "")
    _record(vehicle, RentalModerationEvent.Action.SUBMITTED, partner.user, "")
    return vehicle


@transaction.atomic
def set_live(*, partner: PartnerProfile, vehicle_id: UUID, live: bool) -> RentalVehicle:
    """The partner's Live switch. Bookings already made carry on either way."""
    _require_rental_capability(partner)
    vehicle = own_vehicle_locked(partner, vehicle_id)
    if vehicle.asset.moderation_status not in (_Moderation.APPROVED, _Moderation.PAUSED):
        raise RentalStateError("This vehicle isn't approved yet.", code="vehicle_not_approved")
    if live and not papers_are_valid(vehicle.papers.all(), timezone.localdate()):
        raise RentalStateError(
            "A paper has expired. Upload a new one to go live.", code="vehicle_papers_expired"
        )
    _set_status(vehicle, _Moderation.APPROVED if live else _Moderation.PAUSED, "")
    return vehicle


@transaction.atomic
def delete_vehicle(*, partner: PartnerProfile, vehicle_id: UUID) -> None:
    """Take the vehicle off for good. Refused while a booking still needs it."""
    vehicle = own_vehicle_locked(partner, vehicle_id)
    if vehicle.asset.bookings.filter(status__in=OPEN_BOOKING_STATUSES).exists():
        raise RentalStateError(
            "This vehicle has an active booking and cannot be deleted.", code="vehicle_has_booking"
        )
    vehicle.retired_at = timezone.now()
    vehicle.save(update_fields=("retired_at", "updated_at"))
    vehicle.asset.current_status = RentalAsset.Status.RETIRED
    vehicle.asset.save(update_fields=("current_status", "updated_at"))


# Operations ---------------------------------------------------------------------------------


def review_queue() -> QuerySet[RentalVehicle]:
    """Vehicles waiting for a check."""
    return RentalVehicle.objects.filter(
        retired_at__isnull=True, asset__moderation_status=_Moderation.PENDING
    )


def _for_decision(vehicle_id: UUID, revision: int) -> RentalVehicle:
    try:
        vehicle = _locked(vehicle_id)
    except RentalAsset.DoesNotExist as exc:
        raise RentalStateError("This vehicle was not found.", code="vehicle_not_found") from exc
    if vehicle.retired_at is not None:
        raise RentalStateError("The partner deleted this vehicle.", code="vehicle_deleted")
    if vehicle.revision != revision:
        raise RentalStateError(
            "The partner changed this vehicle after you opened it. Check it again.",
            code="vehicle_changed",
        )
    return vehicle


@transaction.atomic
def approve_vehicle(*, vehicle_id: UUID, revision: int, actor: Any) -> RentalVehicle:
    """Every paper was opened and matches. Approve them and put the vehicle on sale."""
    vehicle = _for_decision(vehicle_id, revision)
    if vehicle.asset.moderation_status != _Moderation.PENDING:
        raise RentalStateError(
            "This vehicle is not waiting for a check.", code="vehicle_not_waiting"
        )
    today = timezone.localdate()
    if todo := missing_for_review(vehicle, today):
        raise RentalStateError(" ".join(todo), code="vehicle_incomplete")
    now = timezone.now()
    for paper in current_papers(vehicle).values():
        VehiclePaper.objects.filter(
            vehicle=vehicle, kind=paper.kind, status=VehiclePaper.Status.APPROVED
        ).exclude(pk=paper.pk).update(status=VehiclePaper.Status.SUPERSEDED, updated_at=now)
        if paper.status == VehiclePaper.Status.PENDING:
            VehiclePaper.objects.filter(pk=paper.pk).update(
                status=VehiclePaper.Status.APPROVED,
                reviewed_by=actor,
                reviewed_at=now,
                updated_at=now,
            )
    _set_status(
        vehicle, _Moderation.APPROVED if vehicle.go_live_when_approved else _Moderation.PAUSED, ""
    )
    _record(vehicle, RentalModerationEvent.Action.APPROVED, actor, "")
    notify_partner(vehicle, "rental_vehicle_approved", f"vehicle-approved:{vehicle.pk}:{revision}")
    return vehicle


def _message(reason: str, detail: str) -> str:
    reason, detail = reason.strip(), detail.strip()
    if not reason:
        raise RentalStateError("Choose a reason.", code="vehicle_reason_required")
    return f"{reason.rstrip('.')}. {detail}" if detail else f"{reason.rstrip('.')}."


@transaction.atomic
def reject_vehicle(
    *, vehicle_id: UUID, revision: int, actor: Any, reason: str, detail: str = ""
) -> RentalVehicle:
    """Send the vehicle back to the partner, or take an approved one off sale."""
    message = _message(reason, detail)
    vehicle = _for_decision(vehicle_id, revision)
    if vehicle.asset.moderation_status in (_Moderation.DRAFT, _Moderation.REJECTED):
        raise RentalStateError(
            "This vehicle is not waiting for a check.", code="vehicle_not_waiting"
        )
    _changes_needed(vehicle, actor, message)
    return vehicle


@transaction.atomic
def ask_for_paper(
    *, vehicle_id: UUID, revision: int, actor: Any, kinds: Iterable[str], detail: str = ""
) -> RentalVehicle:
    """One or more papers cannot be accepted. The vehicle stays off until they are replaced."""
    vehicle = _for_decision(vehicle_id, revision)
    if vehicle.asset.moderation_status in (_Moderation.DRAFT, _Moderation.REJECTED):
        raise RentalStateError(
            "This vehicle is not waiting for a check.", code="vehicle_not_waiting"
        )
    papers = current_papers(vehicle)
    wanted = [papers[kind] for kind in dict.fromkeys(kinds) if kind in papers]
    if not wanted:
        raise RentalStateError("Choose a paper.", code="vehicle_paper_required")
    reason = detail.strip() or "Upload a clearer or newer copy."
    now = timezone.now()
    VehiclePaper.objects.filter(pk__in=[paper.pk for paper in wanted]).update(
        status=VehiclePaper.Status.REJECTED,
        reviewed_by=actor,
        reviewed_at=now,
        review_reason=reason[:480],
        updated_at=now,
    )
    names = ", ".join(VehiclePaper.Kind(paper.kind).label for paper in wanted)
    _changes_needed(vehicle, actor, f"{names}: {reason}")
    return vehicle


def _changes_needed(vehicle: RentalVehicle, actor: Any, message: str) -> None:
    _set_status(vehicle, _Moderation.REJECTED, message)
    _record(vehicle, RentalModerationEvent.Action.REJECTED, actor, message)
    notify_partner(
        vehicle,
        "rental_vehicle_changes_needed",
        f"vehicle-changes:{vehicle.pk}:{vehicle.revision}",
        reason=message,
    )


# Account deletion ---------------------------------------------------------------------------


def erase_partner_vehicles(partner: PartnerProfile) -> None:
    """The partner deleted their account: retire the vehicles and queue the papers' files.

    `papers.delete_abandoned_uploads` deletes a file once its paper is `FAILED` and past its
    upload time, so the files go with the next daily run even if storage is down right now.
    """
    now = timezone.now()
    RentalVehicle.objects.filter(asset__partner=partner, retired_at__isnull=True).update(
        retired_at=now, updated_at=now
    )
    VehiclePaper.objects.filter(
        vehicle__asset__partner=partner, object_deleted_at__isnull=True
    ).update(
        status=VehiclePaper.Status.FAILED,
        upload_expires_at=now - timedelta(days=365),
        updated_at=now,
    )

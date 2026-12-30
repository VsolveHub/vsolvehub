import calendar
import logging
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

import jsonschema
from django.conf import settings
from django.db import models, transaction
from django.db.models import ProtectedError
from django.utils import timezone
from jsonschema.exceptions import ValidationError as JsonSchemaValidationError

from apps.catalog.models import A9VariantConfiguration, Category, Service, Subcategory
from apps.commerce.models import FinancialException, PaymentAttempt
from apps.commerce.services import _request_automatic_refund, can_resume
from apps.commerce.services.base import PAYMENT_FINAL_STATES, _open_exception
from apps.commerce.services.payments import initiate_standalone_payment_attempt
from apps.foundation.models import OutboxEvent
from apps.foundation.storage import public_stored_name
from apps.identity.account_status import pending_deletion_user_ids
from apps.locations.nearby import Point, nearest_first
from apps.locations.pins import KeepPin, Pin, apply_pin
from apps.notifications.models import NotificationIntent
from apps.notifications.services import request_notification
from apps.partners.capabilities import has_approved_application, is_approved_stay_host
from apps.partners.models import PartnerApplication, PartnerCapability, PartnerProfile
from apps.stay import inventory
from apps.stay.exceptions import StayStateError as StayStateError  # noqa: PLC0414 (re-export)
from apps.stay.floors import ordinal
from apps.stay.models import (
    Property,
    PropertyMedia,
    Room,
    RoomLook,
    StayEnquiry,
    StayFeaturedSlot,
    StayModerationEvent,
    StayPhotoUpload,
    StayReservation,
    StayReview,
    StayReviewPhoto,
    StaySpace,
    StaySubscription,
    StaySubscriptionPlan,
    StayVisit,
    Unit,
    UnitMedia,
    UnitReservation,
)
from apps.stay.monetisation import (
    assert_no_contact_details,
    assert_property_capacity,
    assert_room_capacity,
    gst_breakup,
    names_for_guest,
    require_unlocked,
    with_featured,
)
from apps.stay.payment_policy import stay_payments_enabled
from apps.stay.room_management import (
    clean_features,
    clean_prices,
    sync_spaces,
    with_starting_price,
    with_unit_starting_price,
)
from common.search_text import match_all_words

logger = logging.getLogger(__name__)

_MAX_STAY_REVIEW_RATING = 5
_AC_YES = ("AC", True)
_AC_NO = ("Non AC", "Non-AC", False)
_FOOD_YES = ("Food included", True)
_FOOD_NO = ("Without food", False)
_BATHROOM_ATTACHED = ("Attached", "Attached bathroom")
_BATHROOM_SHARED = ("Shared", "Shared bathroom")

#: House rules and safety every host answers yes or no, stored as true or false.
HOUSE_RULES: tuple[tuple[str, str], ...] = (
    ("curfew", "Gate closing time (curfew)"),
    ("visitors", "Visitors allowed"),
    ("smoking", "Smoking allowed"),
    ("pets", "Pets allowed"),
    ("alcohol", "Alcohol allowed"),
    ("security_guard", "Security guard"),
)
_HOUSE_RULE_KEYS = frozenset(key for key, _label in HOUSE_RULES)
#: How long a guest means to stay, in days, for the "Stay duration" filter.
_STAY_LENGTH_DAYS = {"DAY": 1, "WEEK": 7, "MONTH": 30, "LONG": 90}
#: The stay lengths a host takes, as guests read them. Stored as ``accepted_stays``.
STAY_LENGTH_LABELS: dict[str, str] = {
    "DAY": "Daily",
    "WEEK": "Weekly",
    "MONTH": "Monthly",
    "LONG": "3+ months",
}
ACCEPTED_STAYS_KEY = "accepted_stays"
#: Answers asked on one page only, kept when a save from any other screen leaves them out.
_KEPT_ANSWER_KEYS = _HOUSE_RULE_KEYS | {ACCEPTED_STAYS_KEY}
#: The guest's rule filters, as the answer each one needs.
_RULE_FILTERS: dict[str, tuple[str, bool]] = {
    "no_curfew": ("curfew", False),
    "visitors": ("visitors", True),
    "smoking": ("smoking", True),
    "pets": ("pets", True),
    "alcohol": ("alcohol", True),
    "security_guard": ("security_guard", True),
}
#: The words hosts use for furnishing, by the filter a guest picks.
_FURNISHING_VALUES: dict[str, tuple[str, ...]] = {
    "furnished": ("Furnished", "Fully furnished"),
    "semi": ("Semi furnished", "Semi-furnished"),
    "unfurnished": ("Unfurnished",),
}


def with_priority(qs: models.QuerySet[Property]) -> models.QuerySet[Property]:
    """Annotate ``is_priority``: the owner's running plan includes priority listing."""
    now = timezone.now()
    running = StaySubscription.objects.filter(
        host=models.OuterRef("host"),
        status__in=(StaySubscription.Status.ACTIVE, StaySubscription.Status.GRACE),
        starts_at__lte=now,
        plan__capabilities__contains=["priority_listing"],
    ).filter(models.Q(ends_at__gt=now) | models.Q(grace_ends_at__gt=now))
    return qs.annotate(is_priority=models.Exists(running))


class StayPlanCapError(StayStateError):
    def __init__(self, message: str, *, code: str = "stay_plan_cap_reached") -> None:
        super().__init__(message, code=code)


def _as_uuid(value: UUID | str) -> UUID:
    return value if isinstance(value, UUID) else UUID(str(value))


_ACTIVE_HOLD_STATUSES = (UnitReservation.Status.HELD, UnitReservation.Status.CONFIRMED)


def _unit_bookings_query(
    *,
    unit_ref: Any,
    check_in: date,
    check_out: date,
) -> tuple[models.QuerySet[UnitReservation], models.QuerySet[StayEnquiry]]:
    """Everything occupying a room type across the dates.

    Calendar holds, plus confirmed enquiries that never created a hold (enquiry mode). A confirmed
    enquiry that did create a hold is counted once, through its hold.
    """
    holds = UnitReservation.objects.filter(
        unit=unit_ref,
        status__in=_ACTIVE_HOLD_STATUSES,
        check_in__lt=check_out,
        check_out__gt=check_in,
    )
    enquiries = StayEnquiry.objects.filter(
        unit=unit_ref,
        status=StayEnquiry.Status.CONFIRMED,
        unit_reservation__isnull=True,
        check_in__lt=check_out,
        check_out__gt=check_in,
    )
    return holds, enquiries


def _refuse_own_property(customer: Any, prop: Property) -> None:
    """Hosts never enquire, visit, reserve or review on their own listing. Their offline guests
    go through a manual booking instead."""
    if prop.host.user_id == getattr(customer, "id", None):
        raise StayStateError("This is your own property.", code="own_property")


def _verify_unit_availability(
    *,
    unit: Any,
    check_in: date,
    check_out: date,
    exclude_enquiry_id: Any = None,
    exclude_reservation_id: Any = None,
    for_update: bool = False,
) -> None:
    """Refuse when every room of this type is taken on any night of the stay."""
    if for_update:
        # Lock the room type itself: with several rooms per type, row locks on existing bookings
        # cannot stop two new bookings from both taking "the last room".
        Unit.objects.select_for_update().filter(id=unit.id).first()
    holds, enquiries = _unit_bookings_query(unit_ref=unit, check_in=check_in, check_out=check_out)
    if exclude_reservation_id:
        holds = holds.exclude(id=exclude_reservation_id)
    if exclude_enquiry_id:
        enquiries = enquiries.exclude(id=exclude_enquiry_id)
    # Offline bookings (enquiry, visit, manual) hold numbered rooms with dates; confirmed
    # enquiries from before dated holds still count by their own dates.
    intervals = [
        *holds.values_list("check_in", "check_out"),
        *enquiries.exclude(holds__isnull=False).values_list("check_in", "check_out"),
        *inventory.unit_intervals(unit, check_in=check_in, check_out=check_out),
    ]
    rooms_on = Room.objects.filter(unit_id=unit.id, status=Room.Status.AVAILABLE).count()
    quantity = max(rooms_on or int(getattr(unit, "quantity", 1) or 1), 1)
    if inventory.peak_nightly(intervals, check_in=check_in, check_out=check_out) >= quantity:
        raise StayStateError(
            "These dates are already booked or held.",
            code="dates_unavailable",
        )


def _resolve_bookable_unit(*, prop: Property, unit_id: UUID | str | None) -> Unit:
    """The room a guest is asking about. Never a silent guess, never a ₹0 room.

    With one active room type there is nothing to choose; with several the guest must pick.
    """
    active = prop.units.filter(is_active=True)
    if unit_id is not None:
        unit = active.filter(id=_as_uuid(unit_id)).first()
        if unit is None:
            raise StayStateError("This room is not available.", code="room_unavailable")
        return unit
    candidates = list(active[:2])
    if not candidates:
        raise StayStateError("This property has no rooms open for booking.", code="no_rooms")
    if len(candidates) > 1:
        raise StayStateError("Choose a room.", code="room_required")
    return candidates[0]


def _enforce_guest_count(*, unit: Unit, guest_count: int) -> None:
    if guest_count > unit.max_guests:
        raise StayStateError(
            f"{unit.name} fits up to {unit.max_guests} guest{'s' if unit.max_guests != 1 else ''}.",
            code="too_many_guests",
        )


MAX_STAY_NIGHTS = 90


def _enforce_stay_dates(*, prop: Property, check_in: date, check_out: date) -> int:
    """Validate date order, min nights, and availability window. Returns nights count."""
    today = timezone.localdate()
    if check_in < today:
        raise StayStateError("Check-in date cannot be in the past.", code="check_in_in_past")
    if check_out <= check_in:
        raise StayStateError("Check-out must be after check-in.")
    nights = (check_out - check_in).days
    min_nights = int(prop.min_stay_nights or 1)
    if nights < min_nights:
        raise StayStateError(
            f"Minimum stay is {min_nights} night{'s' if min_nights != 1 else ''}.",
            code="min_stay_not_met",
        )
    if nights > MAX_STAY_NIGHTS:
        raise StayStateError(
            f"Maximum stay is {MAX_STAY_NIGHTS} nights.",
            code="max_stay_exceeded",
        )
    return nights


MAX_STAY_MONTHS = 24


def _add_months(start: date, months: int) -> date:
    """``start`` moved ``months`` calendar months on, clamped to the month's last day."""
    month_index = start.month - 1 + months
    year, month = start.year + month_index // 12, month_index % 12 + 1
    last_day = calendar.monthrange(year, month)[1]
    return start.replace(year=year, month=month, day=min(start.day, last_day))


def _stay_period(
    *,
    prop: Property,
    price_period: str,
    check_in: date,
    check_out: date | None,
    length: int | None,
) -> tuple[date, int]:
    """Validate an enquiry's dates. Returns (check_out, length in the property's price unit).

    A monthly stay is asked as "move in on X for N months"; a nightly one as "arrive on X for N
    nights". Either may also arrive as an explicit check-out date. The host confirms by phone,
    so this only checks the request is sensible — it does not hold the room.
    """
    monthly = price_period == A9VariantConfiguration.PricePeriod.MONTH
    unit, limit = ("month", MAX_STAY_MONTHS) if monthly else ("night", MAX_STAY_NIGHTS)
    if check_in < timezone.localdate():
        raise StayStateError("The start date cannot be in the past.", code="check_in_in_past")
    if length is None:
        if check_out is None or check_out <= check_in:
            raise StayStateError("Tell the host how long you want to stay.", code="length_required")
        days = (check_out - check_in).days
        length = max(1, -(-days // 30)) if monthly else days
    elif length < 1:
        raise StayStateError("Tell the host how long you want to stay.", code="length_required")
    else:
        check_out = _add_months(check_in, length) if monthly else check_in + timedelta(days=length)
    minimum = int(prop.min_stay_nights or 1)
    if length < minimum:
        raise StayStateError(
            f"Minimum stay is {minimum} {unit}{'s' if minimum != 1 else ''}.",
            code="min_stay_not_met",
        )
    if length > limit:
        raise StayStateError(f"Maximum stay is {limit} {unit}s.", code="max_stay_exceeded")
    # No "open from / until" window: a host who is not taking guests pauses the property or
    # marks the room full. Old window values on existing rows are ignored.
    return check_out, length


def _require_stay_capability(partner: Any) -> None:
    """Approved as a stay host (the short sign-up) or holding an approved A9 capability — and in
    both cases with the application still approved, so a suspension stops new listings."""
    if not has_approved_application(partner):
        raise PermissionError("Your partner account is not active.")
    if is_approved_stay_host(partner):
        return
    if not partner.capabilities.filter(archetype="A9_STAY", status="APPROVED").exists():
        raise PermissionError("Partner does not have an approved A9 stay capability.")


_STAY_PHOTO_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
#: The most one photo may weigh, for property photos and review photos alike.
STAY_PHOTO_MAX_BYTES = 10 * 1024 * 1024
#: How many photos one review may attach.
MAX_REVIEW_PHOTOS = 5
_WEBP_TAG_END = 12


def _looks_like_image(head: bytes) -> bool:
    """The file's first bytes, not its claimed type: a renamed document is not a photo."""
    return head.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")) or (
        head[:4] == b"RIFF" and head[8:_WEBP_TAG_END] == b"WEBP"
    )


def _check_stay_image(upload: Any) -> tuple[str, int]:
    """Validate an uploaded photo; returns (content_type, size_bytes)."""
    content_type = (getattr(upload, "content_type", "") or "").split(";")[0].strip().lower()
    if content_type not in _STAY_PHOTO_TYPES:
        raise StayStateError("Photo must be a JPEG, PNG, or WebP image.", code="photo_type")
    size = int(getattr(upload, "size", 0) or 0)
    if size <= 0:
        raise StayStateError("Photo file is empty.", code="photo_empty")
    if size > STAY_PHOTO_MAX_BYTES:
        raise StayStateError("Each photo must be 10 MB or smaller.", code="photo_too_large")
    upload.seek(0)
    head = upload.read(_WEBP_TAG_END)
    upload.seek(0)
    if not _looks_like_image(head):
        raise StayStateError("Photo must be a JPEG, PNG, or WebP image.", code="photo_type")
    return content_type, size


def store_stay_photo(*, partner: Any, upload: Any) -> StayPhotoUpload:
    _require_stay_capability(partner)
    content_type, size = _check_stay_image(upload)
    return StayPhotoUpload.objects.create(
        partner=partner,
        stored_file=upload,
        original_name=str(getattr(upload, "name", "photo"))[:180],
        content_type=content_type,
        size_bytes=size,
    )


def store_stay_review_photo(*, customer: Any, upload: Any) -> StayReviewPhoto:
    content_type, size = _check_stay_image(upload)
    return StayReviewPhoto.objects.create(
        customer=customer,
        stored_file=upload,
        original_name=str(getattr(upload, "name", "photo"))[:180],
        content_type=content_type,
        size_bytes=size,
    )


def _stored_name_from_url(url: str, folder: str | tuple[str, ...]) -> str | None:
    return public_stored_name(url, folder=folder)


def customer_owns_review_photo(*, customer: Any, url: str) -> bool:
    stored_name = _stored_name_from_url(url, ("images/reviews/stays/", "stay-reviews/"))
    if stored_name is None:
        return False
    return StayReviewPhoto.objects.filter(customer=customer, stored_file=stored_name).exists()


def partner_owns_stay_photo(*, partner: Any, url: str) -> bool:
    stored_name = _stored_name_from_url(url, ("images/stays/properties/", "stay-ads/"))
    if stored_name is None:
        return False
    return StayPhotoUpload.objects.filter(partner=partner, stored_file=stored_name).exists()


#: Facts that differ from room to room. The category schemas publish them once per property, which
#: cannot describe a property with both AC and non-AC rooms, so they are asked per room instead.
ROOM_ATTRIBUTE_KEYS = ("ac", "bathroom")
#: Carried by the room itself — its name ("Double sharing", "Deluxe") and ``sharing_count`` — so
#: asking for them again on the property would be the same question twice. ``layout`` is one of
#: them: a building can have both 1 BHK and 2 BHK flats.
ROOM_DESCRIBED_KEYS = ("occupancy", "sharing", "room_type", "layout")
#: Asked by the room configuration itself, with its own choices, so never on the property:
#: one building can have furnished and unfurnished flats.
ROOM_CONFIGURED_KEYS = ("furnishing",)

#: How a stay type's rooms are let, which decides the one number a host gives per room:
#: - ``SHARED``: guests rent a bed, so the host says how many people share the room
#:   (1 = single, 2 = double sharing). One enquiry may bring up to that many people.
#: - ``PRIVATE``: one booking takes the whole room, so the host says how many guests it fits.
#:   "Sharing" means nothing here and is kept at 1.
#: - ``MIXED``: a type not listed below; the host fills both numbers.
#: Facilities any host can tick, whatever the stay type, stored as true/false in
#: ``Property.structured_fields`` under these keys. A category that already asks one of them
#: (a PG's "Food" question, a hotel's "Breakfast") keeps its own question for it.
STAY_AMENITIES: tuple[tuple[str, str], ...] = (
    ("wifi", "WiFi"),
    ("power_backup", "Power backup"),
    ("cctv", "CCTV / security"),
    ("housekeeping", "Housekeeping"),
    ("laundry", "Laundry"),
    ("hot_water", "Hot water"),
    ("parking", "Parking"),
    ("lift", "Lift"),
    ("food", "Meals included"),
    ("breakfast", "Breakfast included"),
)
_AMENITY_KEYS = frozenset(key for key, _label in STAY_AMENITIES)
#: What guests see for each category question, as "For: Ladies" or "Furnishing: Semi furnished".
_HIGHLIGHT_LABELS = {
    "furnishing": "Furnishing",
    "tier": "Tier",
    "gender": "For",
    "occupant": "Suited to",
    "hostel_type": "Hostel type",
    "layout": "Layout",
    "property_type": "Property type",
    "duration": "Duration",
    "stay_type": "Stay type",
    "capacity": "Capacity",
    "listing_type": "Listing type",
    "star_rating": "Star rating",
}


def _is_yes(value: Any) -> bool:
    """An answer that means "has it": true, or the yes choice ("AC", "Food included")."""
    return value is True or value in _AC_YES or value in _FOOD_YES


def amenity_options(property_schema: dict[str, Any]) -> list[dict[str, str]]:
    """The amenity checkboxes for a stay type: the platform list minus what the category asks."""
    asked = property_schema.get("properties") or {}
    return [{"key": key, "label": label} for key, label in STAY_AMENITIES if key not in asked]


def _validate_amenity_answers(fields: dict[str, Any], property_schema: dict[str, Any]) -> None:
    asked = property_schema.get("properties") or {}
    for key in _AMENITY_KEYS:
        if key in fields and key not in asked and not isinstance(fields[key], bool):
            raise StayStateError(f"Amenity '{key}' must be true or false.", code="amenity_invalid")
    for key in _HOUSE_RULE_KEYS:
        if key in fields and key not in asked and not isinstance(fields[key], bool):
            raise StayStateError(f"'{key}' must be yes or no.", code="house_rule_invalid")
    if ACCEPTED_STAYS_KEY in fields:
        stays = fields[ACCEPTED_STAYS_KEY]
        if (
            not isinstance(stays, list)
            or not stays
            or len(set(stays)) != len(stays)
            or any(stay not in STAY_LENGTH_LABELS for stay in stays)
        ):
            raise StayStateError(
                "Pick at least one of Daily, Weekly, Monthly or 3+ months.",
                code="accepted_stays_invalid",
            )


def property_amenities(prop: Property) -> list[dict[str, str]]:
    """What a guest sees under "Amenities": only what the host actually said yes to."""
    fields = prop.structured_fields if isinstance(prop.structured_fields, dict) else {}
    rooms = [unit for unit in prop.units.all() if unit.is_active]
    shown: list[dict[str, str]] = []
    room_has_ac = any(
        isinstance(unit.attributes, dict) and unit.attributes.get("ac") in _AC_YES for unit in rooms
    )
    if room_has_ac or fields.get("ac") in _AC_YES:
        shown.append({"key": "ac", "label": "AC rooms"})
    shown.extend(
        {"key": key, "label": label} for key, label in STAY_AMENITIES if _is_yes(fields.get(key))
    )
    return shown


def property_highlights(prop: Property, property_schema: dict[str, Any]) -> list[dict[str, str]]:
    """The host's answers to the category questions, in the category's order, for guests."""
    fields = prop.structured_fields if isinstance(prop.structured_fields, dict) else {}
    asked = property_schema.get("properties") or {}
    rows: list[dict[str, str]] = []
    for key in asked:
        value = fields.get(key)
        if key in _AMENITY_KEYS or isinstance(value, bool) or value in (None, ""):
            continue
        label = _HIGHLIGHT_LABELS.get(key) or key.replace("_", " ").capitalize()
        rows.append({"label": label, "value": str(value)})
    stays = fields.get(ACCEPTED_STAYS_KEY)
    if isinstance(stays, list) and stays:
        rows.append(
            {
                "label": "Stays accepted",
                "value": ", ".join(
                    label for code, label in STAY_LENGTH_LABELS.items() if code in stays
                ),
            }
        )
    rows.extend(house_rule_rows(fields, asked))
    return rows


def house_rule_rows(fields: dict[str, Any], asked: dict[str, Any]) -> list[dict[str, str]]:
    """The host's house rules and safety answers, as guests read them."""
    rows: list[dict[str, str]] = []
    for key, label in HOUSE_RULES:
        value = fields.get(key)
        if key in asked or not isinstance(value, bool):
            continue
        if key == "curfew":
            rows.append(
                {"label": "Curfew", "value": "Gate closes at night" if value else "No curfew"}
            )
        elif key == "security_guard":
            rows.append({"label": label, "value": "Yes" if value else "No"})
        else:
            rows.append(
                {
                    "label": label.removesuffix(" allowed"),
                    "value": "Allowed" if value else "Not allowed",
                }
            )
    return rows


def customer_can_review(*, customer: Any, prop: Property) -> bool:
    """A signed-in guest who stayed here (``apps.stay.reviews``) and has not reviewed it yet."""
    from apps.stay.reviews import review_state  # noqa: PLC0415

    return review_state(customer=customer, prop=prop)[0]


ROOM_STYLE_SHARED = "SHARED"
ROOM_STYLE_PRIVATE = "PRIVATE"
ROOM_STYLE_MIXED = "MIXED"
SHARED_ROOM_SUBCATEGORIES = frozenset(
    {
        "rooms",
        "pg-accommodation",
        "hostels",
        "bed-space",
        "co-living-spaces",
        "student-accommodation",
        "worker-accommodation",
    }
)
PRIVATE_ROOM_SUBCATEGORIES = frozenset(
    {
        "hotels",
        "short-stay",
        "apartments",
        "rental-properties",
        "property-listing",
        "premium-stays",
    }
)


def room_style_for_subcategory(slug: str | None) -> str:
    if slug in SHARED_ROOM_SUBCATEGORIES:
        return ROOM_STYLE_SHARED
    if slug in PRIVATE_ROOM_SUBCATEGORIES:
        return ROOM_STYLE_PRIVATE
    return ROOM_STYLE_MIXED


def room_style_for_property(prop: Property) -> str:
    """``SHARED``, ``PRIVATE`` or ``MIXED`` for this property's stay type."""
    return room_style_for_subcategory(prop.variant.service.subcategory.slug)


def _normalize_room_numbers(*, style: str, sharing_count: int, max_guests: int) -> tuple[int, int]:
    """Keep (sharing_count, max_guests) consistent with how the stay type lets its rooms."""
    if style == ROOM_STYLE_SHARED:
        return sharing_count, sharing_count
    if style == ROOM_STYLE_PRIVATE:
        return 1, max_guests
    return sharing_count, max_guests


def split_stay_schema(
    schema: dict[str, Any] | None,
) -> tuple[dict[str, Any], dict[str, Any], list[str]]:
    """Split a category schema into (property questions, room questions, room name suggestions)."""
    if not isinstance(schema, dict) or not schema:
        return {}, {}, []
    props = schema.get("properties")
    props = props if isinstance(props, dict) else {}
    required = schema.get("required")
    required = required if isinstance(required, list) else []
    moved = set(ROOM_ATTRIBUTE_KEYS) | set(ROOM_DESCRIBED_KEYS) | set(ROOM_CONFIGURED_KEYS)
    property_schema = {
        **schema,
        "properties": {key: value for key, value in props.items() if key not in moved},
        "required": [key for key in required if key not in moved],
    }
    room_properties = {key: props[key] for key in ROOM_ATTRIBUTE_KEYS if key in props}
    room_schema = {"type": "object", "properties": room_properties} if room_properties else {}
    suggestions: list[str] = []
    for key in ROOM_DESCRIBED_KEYS:
        enum = props.get(key, {}).get("enum") if isinstance(props.get(key), dict) else None
        if isinstance(enum, list):
            suggestions.extend(str(value) for value in enum if str(value) not in suggestions)
    return property_schema, room_schema, suggestions


def _validate_against(schema: dict[str, Any], instance: dict[str, Any], *, label: str) -> None:
    if not schema or not instance:
        return
    # Older category schemas spell out "Attached bathroom"; room configurations
    # use the shorter "Attached". Validate the equivalent category value while
    # retaining the canonical configuration value in storage.
    if label == "room details":
        instance = dict(instance)
        bathroom = instance.get("bathroom")
        choices = schema.get("properties", {}).get("bathroom", {}).get("enum", [])
        if bathroom in ("Attached", "Shared") and bathroom not in choices:
            category_value = f"{bathroom} bathroom"
            if category_value in choices:
                instance["bathroom"] = category_value
    try:
        jsonschema.validate(instance=instance, schema=schema)
    except JsonSchemaValidationError as e:
        raise StayStateError(f"Invalid {label}: {e.message}") from e


def get_stay_taxonomy() -> list[dict[str, Any]]:
    category = Category.objects.filter(slug="rooms-pg-hostel-hotels").first()
    if not category:
        return []
    result: list[dict[str, Any]] = []
    subcategories = Subcategory.objects.filter(category=category).prefetch_related(
        "services__variants__a9_configurations"
    )
    for sub in subcategories:
        sub_data: dict[str, Any] = {
            "id": sub.id,
            "name": sub.name,
            "slug": sub.slug,
            "services": [],
        }
        for svc in sub.services.filter(status=Service.Status.ACTIVE):
            svc_data: dict[str, Any] = {
                "id": svc.id,
                "name": svc.name,
                "slug": svc.slug,
                "variants": [],
            }
            for variant in svc.variants.filter(is_active=True, booking_archetype="A9_STAY"):
                active_cfg = variant.a9_configurations.filter(
                    status=A9VariantConfiguration.Status.ACTIVE
                ).first()
                if active_cfg:
                    property_schema, room_schema, room_names = split_stay_schema(
                        active_cfg.property_schema
                    )
                    svc_data["variants"].append(
                        {
                            "id": variant.id,
                            "name": variant.name,
                            "code": variant.code,
                            "property_schema": property_schema,
                            "room_schema": room_schema,
                            "room_name_suggestions": room_names,
                            "booking_mode": active_cfg.booking_mode,
                            "price_period": active_cfg.price_period,
                            "room_style": room_style_for_subcategory(sub.slug),
                            "amenity_options": amenity_options(property_schema),
                        }
                    )
            if svc_data["variants"]:
                sub_data["services"].append(svc_data)
        if sub_data["services"]:
            result.append(sub_data)
    return result


def _require_active_a9(variant_id: UUID | str) -> A9VariantConfiguration:
    config = A9VariantConfiguration.objects.filter(
        variant_id=_as_uuid(variant_id),
        status=A9VariantConfiguration.Status.ACTIVE,
    ).first()
    if config is None:
        raise StayStateError("This stay category is not open yet.")
    return config


@transaction.atomic
def create_property(
    *,
    host: Any,
    variant_id: UUID | str,
    title: str,
    description: str = "",
    location_text: str = "",
    unit_name: str | None = None,
    nightly_rate_paise: int | None = None,
    sharing_count: int = 1,
    structured_fields: dict[str, Any] | None = None,
    cancellation_policy_text: str = "",
    house_rules: str = "",
    address: str = "",
    min_stay_nights: int = 1,
    media: list[dict[str, Any]] | None = None,
    image_urls: list[str] | None = None,
    pin: tuple[Decimal, Decimal] | None = None,
    total_floors: int = 0,
    custom_amenities: list[str] | None = None,
) -> Property:
    """Create a property. Units are optional — pass ``nightly_rate_paise`` to seed one."""
    _require_stay_capability(host)
    assert_no_contact_details(
        description=description,
        house_rules=house_rules,
        cancellation_policy_text=cancellation_policy_text,
    )
    config = _require_active_a9(variant_id)
    if min_stay_nights < 1:
        raise StayStateError("Minimum stay must be at least 1 night.")
    if nightly_rate_paise is not None and nightly_rate_paise <= 0:
        raise StayStateError("Nightly rate must be positive paise.")
    resolved_location = (location_text or "").strip()
    if not resolved_location:
        resolved_location = (getattr(host, "default_location_text", "") or "").strip()
    if not resolved_location:
        raise StayStateError(
            "Property location is required.",
            code="location_required",
        )
    fields = structured_fields or {}
    property_schema, _room_schema, _names = split_stay_schema(config.property_schema)
    _validate_against(property_schema, fields, label="structured fields")
    _validate_amenity_answers(fields, property_schema)
    if total_floors:
        fields = {**fields, "stay_platform": {"enabled": False}}
    prop = Property.objects.create(
        host=host,
        variant_id=_as_uuid(variant_id),
        title=title.strip(),
        address=address.strip(),
        description=description,
        location_text=resolved_location,
        latitude=pin[0] if pin else None,
        longitude=pin[1] if pin else None,
        moderation_status=Property.ModerationStatus.DRAFT,
        # Asked once, when the owner first publishes; later properties carry the same answer.
        contact_consent_at=host_contact_consent(host),
        structured_fields=fields,
        managed_floors=[
            "Ground floor",
            *[f"{ordinal(index)} floor" for index in range(1, total_floors)],
        ]
        if total_floors
        else [],
        cancellation_policy_text=cancellation_policy_text,
        house_rules=house_rules,
        min_stay_nights=min_stay_nights,
        custom_amenities=clean_features(custom_amenities or []),
    )
    if nightly_rate_paise is not None:
        seeded_sharing, seeded_guests = _normalize_room_numbers(
            style=room_style_for_property(prop),
            sharing_count=sharing_count,
            max_guests=max(sharing_count, 1),
        )
        seeded = Unit.objects.create(
            property=prop,
            name=(unit_name or "Standard room").strip() or "Standard room",
            sharing_count=seeded_sharing,
            max_guests=seeded_guests,
            nightly_rate_paise=nightly_rate_paise,
            prices=[{"period": config.price_period, "amount_paise": nightly_rate_paise}],
            price_basis="PER_BED" if seeded_sharing > 1 else "PER_ROOM",
        )
        _create_rooms(unit=seeded, numbers=_next_room_numbers(prop, 1))
        sync_unit_rooms(seeded)
    items: list[dict[str, Any]] = list(media or [])
    if image_urls:
        for idx, url in enumerate(image_urls):
            items.append({"url": url, "display_order": idx})
    for idx, item in enumerate(items):
        url = str(item.get("url") or item.get("image_url") or "").strip()
        if not url:
            continue
        PropertyMedia.objects.create(
            property=prop,
            url=url,
            caption=str(item.get("caption") or ""),
            display_order=int(item.get("display_order") or item.get("sort_order") or idx),
        )
    return prop


@transaction.atomic
def create_unit(  # noqa: PLR0912
    *,
    prop: Property,
    host: Any,
    name: str,
    nightly_rate_paise: int | None = None,
    sharing_count: int = 1,
    quantity: int = 1,
    max_guests: int | None = None,
    attributes: dict[str, Any] | None = None,
    is_active: bool = True,
    room_numbers: list[str] | None = None,
    image_urls: list[str] | None = None,
    room_type_id: UUID | None = None,
    configuration_name: str = "",
    room_floors: list[str] | None = None,
    prices: list[dict[str, Any]] | None = None,
    price_basis: str = "PER_ROOM",
    deposit_paise: int | None = None,
    custom_features: list[str] | None = None,
) -> Unit:
    """A new room type, its numbered rooms, and photos of the room (``image_urls``).

    ``room_numbers`` ("101", "102") name each room; without them the type gets ``quantity``
    rooms numbered "Room N" for the host to rename.
    """
    _require_stay_capability(host)
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    from apps.stay.room_management import (  # noqa: PLC0415
        configuration_root,
        validate_configuration,
        validate_floor,
    )

    prop = Property.objects.select_for_update().get(id=prop.id)
    configuration_name = " ".join(configuration_name.split())
    if len(configuration_name) > LOOK_NAME_MAX_LENGTH:
        raise StayStateError("Keep configuration names under 60 characters.")
    root = configuration_root(prop=prop, root_id=room_type_id, name=configuration_name)
    if root is not None:
        name, sharing_count, max_guests = root.name, root.sharing_count, root.max_guests
    elif (
        configuration_name
        and Unit.objects.filter(
            property=prop, room_type__isnull=True, name__iexact=name.strip()
        ).exists()
    ):
        raise StayStateError("This room type already exists. Add a configuration instead.")
    config = _require_active_a9(prop.variant_id)
    prices = clean_prices(
        prices
        if prices is not None
        else [{"period": config.price_period, "amount_paise": nightly_rate_paise}]
    )
    nightly_rate_paise = prices[0]["amount_paise"]
    if price_basis not in ("PER_BED", "PER_ROOM"):
        raise StayStateError("Choose per bed or per room.")
    numbers = _clean_new_room_numbers(prop=prop, numbers=room_numbers or [])
    if numbers:
        quantity = len(numbers)
    if nightly_rate_paise <= 0:
        raise StayStateError("Nightly rate must be positive paise.")
    name = (name or "").strip()
    if not name:
        raise StayStateError("Unit name is required.")
    resolved_max_guests = max(sharing_count, 1) if max_guests is None else max_guests
    _validate_room_numbers(
        sharing_count=sharing_count,
        quantity=quantity if quantity else None,
        max_guests=resolved_max_guests,
    )
    sharing_count, resolved_max_guests = _normalize_room_numbers(
        style=room_style_for_property(prop),
        sharing_count=sharing_count,
        max_guests=resolved_max_guests,
    )
    _assert_price_basis_fits(
        prop=prop,
        price_basis=price_basis,
        sharing_count=sharing_count,
        max_guests=resolved_max_guests,
    )
    _property_schema, room_schema, _names = split_stay_schema(config.property_schema)
    _validate_against(room_schema, attributes or {}, label="room details")
    if configuration_name:
        validate_configuration(attributes or {})
    floors = [validate_floor(prop, floor) for floor in room_floors or []]
    if floors and len(floors) != quantity:
        raise StayStateError("Assign one floor per room.", code="floor_invalid")
    unit = Unit.objects.create(
        property=prop,
        name=name,
        sharing_count=sharing_count,
        quantity=quantity,
        max_guests=resolved_max_guests,
        nightly_rate_paise=nightly_rate_paise,
        prices=prices,
        price_basis=price_basis,
        deposit_paise=deposit_paise,
        custom_features=clean_features(custom_features or [], limit=10),
        attributes=attributes or {},
        is_active=is_active,
        room_type=root,
        configuration_name=configuration_name.strip(),
    )
    look = RoomLook.objects.create(unit=unit, name=configuration_name.strip(), display_order=0)
    created_rooms = _create_rooms(
        unit=unit,
        numbers=numbers or _next_room_numbers(prop, quantity),
        status=Room.Status.AVAILABLE if is_active else Room.Status.UNAVAILABLE,
        look=look,
    )
    if floors:
        for room, floor in zip(created_rooms, floors, strict=True):
            room.floor = floor
        Room.objects.bulk_update(created_rooms, ("floor",))
    for url in image_urls or []:
        add_unit_media(unit=unit, host=host, url=url, look=look)
    return sync_unit_rooms(unit)


def _assert_price_basis_fits(
    *, prop: Property, price_basis: str, sharing_count: int, max_guests: int
) -> None:
    """Per-bed pricing needs a bed for every guest the room takes, and a room that has beds."""
    if price_basis != "PER_BED":
        return
    if room_style_for_property(prop) == ROOM_STYLE_PRIVATE:
        raise StayStateError(
            "Private rooms are priced per room, not per bed.", code="price_basis_invalid"
        )
    if max_guests > sharing_count:
        raise StayStateError(
            "Per-bed pricing needs a bed for every guest. Raise the number of people sharing "
            "or price per room.",
            code="price_basis_invalid",
        )


def _validate_room_numbers(
    *, sharing_count: int | None, quantity: int | None, max_guests: int | None
) -> None:
    if sharing_count is not None and sharing_count < 1:
        raise StayStateError("Sharing count must be at least 1.")
    if quantity is not None and quantity < 1:
        raise StayStateError("Number of rooms must be at least 1.", code="quantity_invalid")
    if max_guests is not None and max_guests < 1:
        raise StayStateError("A room must fit at least 1 guest.", code="max_guests_invalid")


def _assert_capacity_change_allowed(*, unit: Unit, new_sharing: int, new_max: int) -> None:
    """Shrinking a room type must not strand rooms already booked or guests already asking."""
    new_sharing, new_max = _normalize_room_numbers(
        style=room_style_for_property(unit.property), sharing_count=new_sharing, max_guests=new_max
    )
    shrinking = new_sharing < unit.sharing_count or new_max < unit.max_guests
    if not shrinking:
        return
    family = Unit.objects.filter(models.Q(id=unit.id) | models.Q(room_type_id=unit.id))
    # A room is booked by its status (older records) or by an active booking hold.
    held = inventory.active_holds(room__unit__in=family).values("room_id")
    booked = list(
        Room.objects.filter(
            models.Q(status=Room.Status.BOOKED) | models.Q(id__in=held), unit__in=family
        )
        .order_by("number")
        .values_list("number", flat=True)[:3]
    )
    if booked:
        raise StayStateError(
            f"{', '.join(booked)} {'is' if len(booked) == 1 else 'are'} booked. "
            "Release booked rooms before lowering the guest capacity.",
            code="capacity_has_bookings",
        )
    if (
        new_max < unit.max_guests
        and StayEnquiry.objects.filter(
            unit__in=family,
            status__in=(StayEnquiry.Status.SUBMITTED, StayEnquiry.Status.RESPONDED),
            guest_count__gt=new_max,
        ).exists()
    ):
        raise StayStateError(
            "Open enquiries ask for more guests than this. Answer them before lowering the "
            "guest capacity.",
            code="capacity_has_enquiries",
        )


@transaction.atomic
def update_unit(  # noqa: PLR0912, PLR0915
    *,
    unit: Unit,
    host: Any,
    name: str | None = None,
    nightly_rate_paise: int | None = None,
    sharing_count: int | None = None,
    quantity: int | None = None,
    max_guests: int | None = None,
    attributes: dict[str, Any] | None = None,
    is_active: bool | None = None,
    configuration_name: str | None = None,
    prices: list[dict[str, Any]] | None = None,
    price_basis: str | None = None,
    deposit_paise: int | Literal["KEEP"] | None = "KEEP",
    custom_features: list[str] | None = None,
) -> Unit:
    """Edit a room type. Price and count changes apply to new bookings; existing ones keep theirs.

    ``quantity`` adds or removes numbered rooms (never a booked one). ``is_active`` switches every
    room that is not booked on or off. When no room of a live property is available it simply
    stops appearing to guests.
    """
    _require_stay_capability(host)
    if unit.property.host_id != host.id:
        raise PermissionError("Not your property.")
    Property.objects.select_for_update().get(id=unit.property_id)
    was_basis, was_beds, was_guests = unit.price_basis, unit.sharing_count, unit.max_guests
    if unit.room_type_id:
        root = Unit.objects.get(id=unit.room_type_id)
        if (
            (name is not None and name.strip() != root.name)
            or (max_guests is not None and max_guests != root.max_guests)
            or (sharing_count is not None and sharing_count != root.sharing_count)
        ):
            raise StayStateError("Edit the shared room type to change its name or guest capacity.")
    _validate_room_numbers(sharing_count=sharing_count, quantity=quantity, max_guests=max_guests)
    if unit.room_type_id is None and (sharing_count is not None or max_guests is not None):
        _assert_capacity_change_allowed(
            unit=unit,
            new_sharing=sharing_count if sharing_count is not None else unit.sharing_count,
            new_max=max_guests if max_guests is not None else unit.max_guests,
        )
    updates: list[str] = []
    if prices is not None:
        unit.prices = clean_prices(prices)
        nightly_rate_paise = unit.prices[0]["amount_paise"]
        updates.append("prices")
    elif nightly_rate_paise is not None:
        unit.prices = [{**unit.prices[0], "amount_paise": nightly_rate_paise}, *unit.prices[1:]]
        updates.append("prices")
    if price_basis is not None:
        if price_basis not in ("PER_BED", "PER_ROOM"):
            raise StayStateError("Choose per bed or per room.")
        unit.price_basis = price_basis
        updates.append("price_basis")
    if deposit_paise != "KEEP":
        unit.deposit_paise = deposit_paise
        updates.append("deposit_paise")
    if custom_features is not None:
        unit.custom_features = clean_features(custom_features, limit=10)
        updates.append("custom_features")
    if configuration_name is not None:
        cleaned_configuration = configuration_name.strip()
        if not cleaned_configuration:
            raise StayStateError("Select a configuration name.")
        root_id = unit.room_type_id or unit.id
        siblings = Unit.objects.filter(
            models.Q(id=root_id) | models.Q(room_type_id=root_id)
        ).exclude(id=unit.id)
        if siblings.filter(configuration_name__iexact=cleaned_configuration).exists():
            raise StayStateError("This configuration already exists.")
        unit.configuration_name = cleaned_configuration
        updates.append("configuration_name")
        RoomLook.objects.filter(id=first_look(unit).id).update(name=cleaned_configuration)
    if name is not None:
        cleaned = name.strip()
        if not cleaned:
            raise StayStateError("Unit name is required.")
        unit.name = cleaned
        updates.append("name")
    if nightly_rate_paise is not None:
        if nightly_rate_paise <= 0:
            raise StayStateError("Nightly rate must be positive paise.")
        unit.nightly_rate_paise = nightly_rate_paise
        updates.append("nightly_rate_paise")
    for field, value in (
        ("sharing_count", sharing_count),
        ("max_guests", max_guests),
    ):
        if value is not None:
            setattr(unit, field, value)
            updates.append(field)
    if sharing_count is not None or max_guests is not None:
        unit.sharing_count, unit.max_guests = _normalize_room_numbers(
            style=room_style_for_property(unit.property),
            sharing_count=unit.sharing_count,
            max_guests=unit.max_guests,
        )
        updates.extend(f for f in ("sharing_count", "max_guests") if f not in updates)
    if attributes is not None:
        if unit.configuration_name:
            from apps.stay.room_management import validate_configuration  # noqa: PLC0415

            validate_configuration(attributes)
        config = _require_active_a9(unit.property.variant_id)
        _property_schema, room_schema, _names = split_stay_schema(config.property_schema)
        _validate_against(room_schema, attributes, label="room details")
        unit.attributes = attributes
        updates.append("attributes")
    if updates:
        updates.append("updated_at")
        unit.save(update_fields=updates)
        if unit.room_type_id is None:
            shared = {
                key: getattr(unit, key)
                for key in ("name", "sharing_count", "max_guests")
                if key in updates
            }
            if shared:
                unit.configurations.update(**shared, updated_at=timezone.now())
                for configuration in unit.configurations.all():
                    if (unit.sharing_count, unit.max_guests) != (was_beds, was_guests):
                        _assert_price_basis_fits(
                            prop=unit.property,
                            price_basis=configuration.price_basis,
                            sharing_count=configuration.sharing_count,
                            max_guests=configuration.max_guests,
                        )
                    sync_spaces(configuration)
    # Only a change to the basis or the capacity is held to the rule: a room saved before it
    # existed can still have its price or facilities edited as it is.
    if (price_basis is not None and price_basis != was_basis) or (
        (unit.sharing_count, unit.max_guests) != (was_beds, was_guests)
    ):
        _assert_price_basis_fits(
            prop=unit.property,
            price_basis=unit.price_basis,
            sharing_count=unit.sharing_count,
            max_guests=unit.max_guests,
        )
    # Counts and the on/off switch live on the numbered rooms; the type follows them.
    if quantity is not None:
        _resize_unit_rooms(unit=unit, quantity=quantity)
    if is_active is not None:
        _switch_unit_rooms(unit=unit, on=is_active)
    if quantity is not None or is_active is not None:
        sync_unit_rooms(unit)
    sync_spaces(unit)
    return unit


@transaction.atomic
def update_property_ad(  # noqa: PLR0912
    *,
    prop: Property,
    host: Any,
    title: str | None = None,
    description: str | None = None,
    location_text: str | None = None,
    structured_fields: dict[str, Any] | None = None,
    cancellation_policy_text: str | None = None,
    house_rules: str | None = None,
    min_stay_nights: int | None = None,
    pin: Pin = KeepPin.KEEP,
    custom_amenities: list[str] | None = None,
    address: str | None = None,
) -> Property:
    """Partner updates the published/draft Ad in place (no live event sync)."""
    _require_stay_capability(host)
    assert_no_contact_details(
        description=description or "",
        house_rules=house_rules or "",
        cancellation_policy_text=cancellation_policy_text or "",
    )
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    config = _require_active_a9(prop.variant_id)
    updates: list[str] = []
    if custom_amenities is not None:
        prop.custom_amenities = clean_features(custom_amenities)
        updates.append("custom_amenities")
    if title is not None:
        if not title.strip():
            raise StayStateError("Property title is required.", code="title_required")
        prop.title = title.strip()
        updates.append("title")
    if description is not None:
        prop.description = description
        updates.append("description")
    if address is not None:
        prop.address = address.strip()
        updates.append("address")
    if location_text is not None:
        if not location_text.strip():
            raise StayStateError("Property location is required.", code="location_required")
        prop.location_text = location_text.strip()
        updates.append("location_text")
    updates += apply_pin(prop, pin, latitude="latitude", longitude="longitude")
    if structured_fields is not None:
        structured_fields = {
            key: value for key, value in structured_fields.items() if key != "stay_platform"
        }
        property_schema, _room_schema, _names = split_stay_schema(config.property_schema)
        _validate_against(property_schema, structured_fields, label="structured fields")
        _validate_amenity_answers(structured_fields, property_schema)
        # House rules and accepted stays are asked on one page only; a save from any other
        # screen (or an older app) that leaves them out keeps the answers already given.
        kept_rules = {
            key: value
            for key, value in (prop.structured_fields or {}).items()
            if key in _KEPT_ANSWER_KEYS and key not in structured_fields
        }
        prop.structured_fields = {
            **kept_rules,
            **structured_fields,
            **(
                {"stay_platform": prop.structured_fields["stay_platform"]}
                if "stay_platform" in prop.structured_fields
                else {}
            ),
        }
        updates.append("structured_fields")
    if cancellation_policy_text is not None:
        prop.cancellation_policy_text = cancellation_policy_text
        updates.append("cancellation_policy_text")
    if house_rules is not None:
        prop.house_rules = house_rules
        updates.append("house_rules")
    if min_stay_nights is not None:
        if min_stay_nights < 1:
            raise StayStateError("Minimum stay must be at least 1 night.")
        prop.min_stay_nights = min_stay_nights
        updates.append("min_stay_nights")
    if updates:
        updates.append("updated_at")
        prop.save(update_fields=updates)
    return prop


_UPCOMING_RESERVATION_STATUSES = (
    StayReservation.Status.HELD,
    StayReservation.Status.PAYMENT_PENDING,
    StayReservation.Status.CONFIRMED,
    StayReservation.Status.CHECKED_IN,
)


def upcoming_booking_count(*, unit: Unit | None = None, prop: Property | None = None) -> int:
    """Bookings that still have nights ahead, for one room type or a whole property."""
    today = timezone.localdate()
    scope: dict[str, Any] = {"unit": unit} if unit is not None else {"property": prop}
    reservations = StayReservation.objects.filter(
        **scope, status__in=_UPCOMING_RESERVATION_STATUSES, check_out__gt=today
    ).count()
    offline = inventory.overlapping(inventory.active_holds(**scope), today, None).count()
    legacy = (
        StayEnquiry.objects.filter(
            **scope, status=StayEnquiry.Status.CONFIRMED, check_out__gt=today
        )
        .exclude(holds__isnull=False)
        .count()
    )
    return int(reservations + offline + legacy)


def host_contact_consent(host: Any) -> datetime | None:
    """When this owner agreed to share their number with customers who unlock, or ``None``.

    The owner is asked once. Every property of theirs, now and later, carries that answer.
    """
    return (
        Property.objects.filter(host=host, contact_consent_at__isnull=False)
        .order_by("contact_consent_at")
        .values_list("contact_consent_at", flat=True)
        .first()
    )


@transaction.atomic
def share_host_contact(*, host: Any) -> None:
    """The owner agrees, once and for all their properties, to share their number on unlock.

    There is no way back from here for the owner: a listing only works when guests can call.
    """
    _require_stay_capability(host)
    agreed_at = host_contact_consent(host) or timezone.now()
    Property.objects.filter(host=host, contact_consent_at__isnull=True).update(
        contact_consent_at=agreed_at
    )


@transaction.atomic
def set_property_listing(*, prop: Property, host: Any, action: str) -> Property:
    """The host's own visibility switch: pause, resume, archive or restore.

    Nothing is deleted. Pausing hides the property from guests and stops new enquiries and
    bookings; existing bookings carry on. Archiving is the soft delete and is refused while
    bookings are still ahead, so a guest's stay is never orphaned.
    """
    _require_stay_capability(host)
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    prop = Property.objects.select_for_update().get(id=prop.id)
    status = Property.ListingStatus
    approved = prop.moderation_status == Property.ModerationStatus.APPROVED
    if action == "pause":
        if not approved or prop.listing_status != status.LIVE:
            raise StayStateError("Only a live property can be paused.")
        prop.listing_status = status.PAUSED
    elif action == "resume":
        if not approved or prop.listing_status != status.PAUSED:
            raise StayStateError("Only a paused property can be resumed.")
        _assert_publishable(prop)
        assert_stay_subscription_capacity(prop)
        prop.listing_status = status.LIVE
    elif action == "archive":
        if prop.listing_status == status.ARCHIVED:
            raise StayStateError("This property is already archived.")
        if upcoming_booking_count(prop=prop):
            raise StayStateError(
                "This property still has upcoming bookings. Pause it instead, and archive it "
                "once those stays are over.",
                code="has_upcoming_bookings",
            )
        prop.listing_status = status.ARCHIVED
    elif action == "restore":
        if prop.listing_status != status.ARCHIVED:
            raise StayStateError("Only an archived property can be restored.")
        # A restored live listing comes back paused, so it only reappears when the host says so.
        prop.listing_status = status.PAUSED if approved else status.LIVE
    else:
        raise StayStateError("Unknown action.")
    if prop.listing_status != status.LIVE:
        prop.featured_slots.filter(status="ACTIVE").update(property=None)
    prop.save(update_fields=("listing_status", "updated_at"))
    return prop


def assert_rooms_have_photos(prop: Property) -> None:
    """Guests search by room photo: every look that has rooms needs one before it goes live."""
    looks = list(
        RoomLook.objects.filter(unit__property=prop, rooms__isnull=False, media__isnull=True)
        .select_related("unit")
        .distinct()
    )
    if looks:
        names = sorted({look_display_name(unit=look.unit, look=look) for look in looks})
        raise StayStateError(
            f"Add a room photo to {', '.join(names[:3])} before publishing.",
            code="room_photo_required",
        )


def _requote_enquiry(*, enquiry: StayEnquiry, unit: Unit) -> None:
    """Price the enquiry again for the room type the host booked it into.

    The guest's length and billing period stay as asked; the rate and the per-bed multiplier come
    from the new room type. An enquiry from before lengths were recorded keeps its estimate.
    """
    if not enquiry.price_period or not enquiry.stay_length:
        return
    offered = next(
        (p for p in clean_prices(unit.prices) if p["period"] == enquiry.price_period), None
    )
    if offered is None:
        raise StayStateError(
            "That room does not offer the billing period the guest asked for. "
            "Choose a room that does.",
            code="price_period_not_offered",
        )
    guests = enquiry.guest_count if unit.price_basis == "PER_BED" else 1
    enquiry.total_quote_paise = int(offered["amount_paise"]) * enquiry.stay_length * guests


@transaction.atomic
def confirm_enquiry(  # noqa: PLR0912, PLR0915
    *,
    enquiry: StayEnquiry,
    host: Any,
    room_id: UUID | str | None = None,
    bed: int | None = None,
    check_in: date | None = None,
    check_out: date | None = None,
    open_ended: bool = False,
) -> StayEnquiry:
    """Host marks an enquiry as booked after speaking to the guest.

    Where the property has numbered rooms the host names the room (and in a shared room the bed,
    or none for the whole room). The room is held for the move-in to move-out dates, which
    default to the enquiry's; a monthly stay may be open-ended. The room may be of another type
    in the same property (the guest settled on a different room on the call); the enquiry then
    follows that room.
    """
    _require_stay_capability(host)
    if enquiry.property.host_id != host.id:
        raise PermissionError("Not your enquiry.")
    if enquiry.status not in (
        StayEnquiry.Status.SUBMITTED,
        StayEnquiry.Status.RESPONDED,
    ):
        raise StayStateError("Enquiry cannot be confirmed from this state.")
    # Lock enquiry alone. ``unit`` / ``unit_reservation`` are nullable, so
    # ``select_related`` under ``select_for_update()`` becomes a left outer join
    # — PostgreSQL refuses FOR UPDATE on that side.
    enquiry = (
        StayEnquiry.objects.select_for_update(of=("self",))
        .select_related("property")
        .get(id=enquiry.id)
    )
    if enquiry.status not in (
        StayEnquiry.Status.SUBMITTED,
        StayEnquiry.Status.RESPONDED,
    ):
        raise StayStateError("Enquiry cannot be confirmed from this state.")

    # The host may book a room of another type than the guest asked about.
    previous_unit_id = enquiry.unit_id
    from apps.stay.bookings import hold_for_enquiry  # noqa: PLC0415

    hold = hold_for_enquiry(
        enquiry=enquiry,
        room_id=room_id,
        bed=bed,
        check_in=check_in,
        check_out=check_out,
        open_ended=open_ended,
    )
    room = hold.room if hold is not None else None

    unit = None
    if enquiry.unit_id is not None:
        unit = Unit.objects.select_for_update().get(id=enquiry.unit_id)
        if room is not None:
            # Another room type than the guest asked about must fit their party, and the
            # estimate they were shown follows the room they end up in. A room of the type they
            # asked about was already checked when they enquired.
            if previous_unit_id != unit.id:
                _enforce_guest_count(unit=unit, guest_count=enquiry.guest_count)
                if previous_unit_id is not None:
                    _requote_enquiry(enquiry=enquiry, unit=unit)
            enquiry.look = room.look
    else:
        unit = (
            Unit.objects.select_for_update()
            .filter(property_id=enquiry.property_id, is_active=True)
            .order_by("created_at")
            .first()
        )
        if unit is None:
            raise StayStateError("Property has no active unit to hold.")
        enquiry.unit = unit

    config = _require_active_a9(enquiry.property.variant_id)
    needs_hold = (
        config.booking_mode == A9VariantConfiguration.BookingMode.RESERVATION
        and stay_payments_enabled()
    )

    # Enquiry stays are arranged on the phone: the host knows whether the room is free, so
    # "Booked" records their decision rather than checking a calendar. Only the legacy paid
    # mode holds the room and must refuse an overlap.
    if needs_hold:
        _verify_unit_availability(
            unit=unit,
            check_in=enquiry.check_in,
            check_out=enquiry.check_out,
            exclude_enquiry_id=enquiry.id,
            exclude_reservation_id=enquiry.unit_reservation_id,
            for_update=True,
        )

    if needs_hold:
        if enquiry.unit_reservation_id is None:
            unit_res = UnitReservation.objects.create(
                unit=unit,
                check_in=enquiry.check_in,
                check_out=enquiry.check_out,
                status=UnitReservation.Status.CONFIRMED,
            )
            enquiry.unit_reservation = unit_res
        else:
            unit_res = UnitReservation.objects.select_for_update().get(
                id=enquiry.unit_reservation_id
            )
            if unit_res.status in (
                UnitReservation.Status.RELEASED,
                UnitReservation.Status.HELD,
            ):
                unit_res.status = UnitReservation.Status.CONFIRMED
                unit_res.check_in = enquiry.check_in
                unit_res.check_out = enquiry.check_out
                unit_res.unit = unit
                unit_res.save(
                    update_fields=("status", "check_in", "check_out", "unit", "updated_at")
                )
    # ENQUIRY mode does not need a hold. Document clearly and prevent conflicting double-book
    # by verifying availability (done above via _verify_unit_availability).
    elif enquiry.unit_reservation_id is not None:
        unit_res = UnitReservation.objects.select_for_update().get(id=enquiry.unit_reservation_id)
        if unit_res.status != UnitReservation.Status.RELEASED:
            unit_res.status = UnitReservation.Status.RELEASED
            unit_res.save(update_fields=("status", "updated_at"))
        enquiry.unit_reservation = None

    enquiry.status = StayEnquiry.Status.CONFIRMED
    enquiry.save(
        update_fields=(
            "status",
            "unit",
            "look",
            "total_quote_paise",
            "unit_reservation",
            "updated_at",
        )
    )

    _notify_enquiry(
        enquiry,
        to_host=False,
        template_code="stay_enquiry_confirmed",
        purpose="stay.enquiry.confirmed",
    )
    return enquiry


@transaction.atomic
def cancel_enquiry(*, enquiry: StayEnquiry, actor: Any, as_host: bool = False) -> StayEnquiry:
    if as_host:
        _require_stay_capability(actor)
        if enquiry.property.host_id != actor.id:
            raise PermissionError("Not your enquiry.")
    elif enquiry.customer_id != getattr(actor, "id", None):
        raise PermissionError("Not your enquiry.")
    enquiry = StayEnquiry.objects.select_for_update(of=("self",)).get(id=enquiry.id)
    if enquiry.status not in (
        StayEnquiry.Status.SUBMITTED,
        StayEnquiry.Status.RESPONDED,
        StayEnquiry.Status.CONFIRMED,
    ):
        raise StayStateError("Enquiry is already closed.")
    from apps.stay.bookings import CANCELLED, active_hold_of, end_hold_for_record  # noqa: PLC0415

    hold = active_hold_of(enquiry=enquiry)
    if hold is not None and timezone.localdate() >= hold.check_in:
        raise StayStateError(
            "The stay has started. Complete the stay instead of cancelling it.",
            code="booking_action_not_allowed",
        )
    enquiry.status = StayEnquiry.Status.CANCELLED
    enquiry.save(update_fields=("status", "updated_at"))
    # A booking that falls through frees the room it had taken.
    end_hold_for_record(enquiry=enquiry, outcome=CANCELLED)
    if enquiry.unit_reservation_id is not None:
        unit_res = UnitReservation.objects.select_for_update().get(id=enquiry.unit_reservation_id)
        if unit_res.status != UnitReservation.Status.RELEASED:
            unit_res.status = UnitReservation.Status.RELEASED
            unit_res.save(update_fields=("status", "updated_at"))
    if as_host:
        _notify_enquiry(
            enquiry,
            to_host=False,
            template_code="stay_enquiry_declined",
            purpose="stay.enquiry.cancelled_by_host",
            context={"host_note": ""},
        )
    else:
        _notify_enquiry(
            enquiry,
            to_host=True,
            template_code="stay_enquiry_withdrawn",
            purpose="stay.enquiry.withdrawn",
        )
    return enquiry


def _notify_enquiry(
    enquiry: StayEnquiry,
    *,
    to_host: bool,
    template_code: str,
    purpose: str,
    context: dict[str, Any] | None = None,
) -> None:
    """One in-app notice about an enquiry. Never blocks the action it reports on."""
    prop = enquiry.property
    recipient_id = prop.host.user_id if to_host else enquiry.customer_id
    guest_name = str(getattr(enquiry.customer, "full_name", "") or "A guest")
    try:
        request_notification(
            recipient_id=recipient_id,
            purpose=purpose,
            channel=NotificationIntent.Channel.IN_APP,
            audience=(
                NotificationIntent.Audience.PARTNER
                if to_host
                else NotificationIntent.Audience.CUSTOMER
            ),
            template_code=template_code,
            context={
                **(
                    {"property_title": prop.title}
                    if to_host
                    else names_for_guest(enquiry.customer, prop)
                ),
                "guest_name": guest_name,
                "check_in": enquiry.check_in.strftime("%d %b %Y"),
                **(context or {}),
            },
            idempotency_key=f"{purpose}:{enquiry.id}",
        )
    except Exception:
        logger.exception("Failed to dispatch stay enquiry notification %s", template_code)


def _checked_review_photos(*, customer: Any, image_urls: list[str] | None) -> list[str]:
    photos = list(image_urls or [])
    if len(photos) > MAX_REVIEW_PHOTOS:
        raise StayStateError(
            f"A review can have up to {MAX_REVIEW_PHOTOS} photos.", code="too_many_review_photos"
        )
    # Only photos this guest uploaded here: no outside links, no one else's pictures.
    if any(not customer_owns_review_photo(customer=customer, url=url) for url in photos):
        raise StayStateError(
            "Upload review photos from the review form.", code="review_photo_not_uploaded"
        )
    return photos


@transaction.atomic
def create_stay_review(
    *,
    customer: Any,
    property_id: UUID | str,
    rating: int,
    body: str = "",
    image_urls: list[str] | None = None,
    enquiry_id: UUID | str | None = None,
    reservation_id: UUID | str | None = None,
) -> Any:
    if rating < 1 or rating > _MAX_STAY_REVIEW_RATING:
        raise StayStateError("Rating must be between 1 and 5.")
    assert_no_contact_details(body=body)
    photos = _checked_review_photos(customer=customer, image_urls=image_urls)
    prop = Property.objects.select_related("host").get(id=_as_uuid(property_id))
    _refuse_own_property(customer, prop)
    enquiry = None
    if enquiry_id:
        enquiry = StayEnquiry.objects.get(id=_as_uuid(enquiry_id), customer=customer)
        if enquiry.property_id != prop.id:
            raise StayStateError("Enquiry does not match property.")
    elif reservation_id:
        reservation = StayReservation.objects.get(id=_as_uuid(reservation_id), customer=customer)
        if reservation.property_id != prop.id:
            raise StayStateError("Reservation does not match property.")
    from apps.stay.reviews import review_opens_on  # noqa: PLC0415

    opens = review_opens_on(customer=customer, prop=prop)
    if opens != "now":
        when = f" You can review from {opens:%d %b %Y}." if isinstance(opens, date) else ""
        raise StayStateError(
            f"Reviews open once your stay has started.{when}", code="stay_not_completed"
        )

    # Prevent duplicate reviews from the same customer on this property
    if StayReview.objects.filter(customer=customer, property=prop).exists():
        raise StayStateError(
            "You have already submitted a review for this stay.",
            code="duplicate_review",
        )

    return StayReview.objects.create(
        property=prop,
        enquiry=enquiry,
        customer=customer,
        rating=rating,
        body=body,
        comment=body,
        image_urls=photos,
    )


def _property_booking_mode(prop: Property) -> str | None:
    """The ACTIVE booking mode for a property's variant, or None when the variant is closed."""
    config = A9VariantConfiguration.objects.filter(
        variant_id=prop.variant_id,
        status=A9VariantConfiguration.Status.ACTIVE,
    ).first()
    if config is None:
        return None
    from apps.stay.platform import policy  # noqa: PLC0415

    return "RESERVATION" if policy(prop).get("enabled") else str(config.booking_mode)


def _assert_publishable(prop: Property) -> None:
    """Automatic checks every property passes before it can go live, reviewed or not."""
    if not prop.title.strip():
        raise StayStateError("Add a property title before publishing.", code="title_required")
    if not prop.location_text.strip():
        raise StayStateError(
            "Add the property location before publishing.", code="location_required"
        )
    # Guests choose by the room, so a room photo is enough; building photos are optional.
    if not prop.media.exists() and not UnitMedia.objects.filter(unit__property=prop).exists():
        raise StayStateError(
            "Add at least one room photo before publishing.", code="photo_required"
        )
    if not prop.units.filter(is_active=True).exclude(prices=[]).exists():
        raise StayStateError("Add at least one room before publishing.", code="room_required")
    if not prop.rooms.exists() or prop.rooms.filter(spaces__isnull=True).exists():
        raise StayStateError("Add priced rooms before publishing.", code="room_required")
    if prop.contact_consent_at is None:
        raise StayStateError(
            "Agree to share your contact with customers who unlock this listing before publishing.",
            code="contact_consent_required",
        )


@transaction.atomic
def submit_property(*, prop: Property, host: Any) -> Property:
    """Review a host's first listing; trusted hosts publish subsequent listings directly.

    Booking settings and subscriptions are not required. Rejected listings always return to
    Operations; editing an approved listing keeps its approval.
    """
    _require_stay_capability(host)
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    _require_active_a9(prop.variant_id)
    prop = Property.objects.select_for_update().get(id=prop.id)
    if prop.moderation_status not in (
        Property.ModerationStatus.DRAFT,
        Property.ModerationStatus.REJECTED,
    ):
        raise StayStateError("Property cannot be published from this state.")
    if prop.listing_status == Property.ListingStatus.ARCHIVED:
        raise StayStateError("Restore this property before publishing it.")
    _assert_publishable(prop)
    if prop.listing_status == Property.ListingStatus.LIVE:
        assert_stay_subscription_capacity(prop)
    trusted_at = (
        PartnerProfile.objects.filter(id=host.id)
        .values_list("paid_stays_trusted_at", flat=True)
        .first()
    )
    needs_review = (
        trusted_at is None or prop.moderation_status == Property.ModerationStatus.REJECTED
    )
    if needs_review:
        prop.moderation_status = Property.ModerationStatus.PENDING
        event = StayModerationEvent.Action.SUBMITTED
    else:
        prop.moderation_status = Property.ModerationStatus.APPROVED
        event = StayModerationEvent.Action.PUBLISHED
    # A fresh publish clears the previous rejection note; the event log keeps the history.
    prop.moderation_reason = ""
    prop.save(update_fields=("moderation_status", "moderation_reason", "updated_at"))
    StayModerationEvent.objects.create(property=prop, actor=host.user, action=event, reason="")
    return prop


@transaction.atomic
def moderate_property(*, prop: Property, actor: Any, action: str, reason: str) -> Property:
    reason = (reason or "").strip()
    if not reason:
        raise StayStateError("A moderation reason is required.")
    action = action.upper()
    if action == "APPROVE":
        prop.moderation_status = Property.ModerationStatus.APPROVED
        event = StayModerationEvent.Action.APPROVED
    elif action == "REJECT":
        prop.moderation_status = Property.ModerationStatus.REJECTED
        event = StayModerationEvent.Action.REJECTED
    elif action == "REMOVE":
        prop.moderation_status = Property.ModerationStatus.REMOVED
        event = StayModerationEvent.Action.REMOVED
    elif action == "REINSTATE":
        prop.moderation_status = Property.ModerationStatus.APPROVED
        event = StayModerationEvent.Action.REINSTATED
    else:
        raise StayStateError("Unknown moderation action.")
    prop.moderation_reason = reason
    prop.save(update_fields=("moderation_status", "moderation_reason", "updated_at"))
    StayModerationEvent.objects.create(property=prop, actor=actor, action=event, reason=reason)
    if action in ("REJECT", "REMOVE"):
        prop.featured_slots.filter(status="ACTIVE").update(property=None)

    if action == "APPROVE":
        # First paid property passed review: later paid properties from this host skip review.
        PartnerProfile.objects.filter(id=prop.host_id, paid_stays_trusted_at__isnull=True).update(
            paid_stays_trusted_at=timezone.now()
        )
    elif action == "REMOVE":
        # A takedown withdraws trust; the host's next paid property is reviewed again.
        PartnerProfile.objects.filter(id=prop.host_id).update(paid_stays_trusted_at=None)
    return prop


def get_booking_mode(variant_id: UUID | str) -> str:
    config = _require_active_a9(variant_id)
    return config.booking_mode


def _enquiry_price(
    *,
    prop: Property,
    unit: Unit,
    price_period: str | None,
    length: int | None,
    check_in: date,
    check_out: date | None,
) -> tuple[str, int, date, int]:
    prices = clean_prices(unit.prices)
    period = price_period or prices[0]["period"]
    offered = next((p for p in prices if p["period"] == period), None)
    if offered is None:
        raise StayStateError(
            "Choose a period this room type offers.", code="price_period_not_offered"
        )
    if period in ("NIGHT", "MONTH"):
        end, length = _stay_period(
            prop=prop,
            price_period=period,
            check_in=check_in,
            check_out=check_out,
            length=length,
        )
    else:
        if check_in < timezone.localdate():
            raise StayStateError("The start date cannot be in the past.", code="check_in_in_past")
        if length is None or not 1 <= length <= MAX_STAY_NIGHTS:
            raise StayStateError("Choose a stay length between 1 and 90.", code="length_required")
        days = (
            length * 7
            if period == "WEEK"
            else max(1, (length + 23) // 24)
            if period == "HOUR"
            else length
        )
        end = check_in + timedelta(days=days)
        if (end - check_in).days < prop.min_stay_nights:
            raise StayStateError("Choose a longer stay.", code="min_stay_not_met")
    return period, length, end, int(offered["amount_paise"])


@transaction.atomic
def create_enquiry(
    *,
    customer: Any,
    property_id: UUID | str,
    check_in: date,
    check_out: date | None = None,
    length: int | None = None,
    guest_count: int = 1,
    message: str = "",
    unit_id: UUID | str | None = None,
    look_id: UUID | str | None = None,
    price_period: str | None = None,
    stay_length: int | None = None,
    adults: int | None = None,
    children: int = 0,
) -> StayEnquiry:
    """A guest asks to stay. The host sees their name and number and calls them.

    ``length`` is in the property's price unit (nights or months); ``check_out`` may be sent
    instead. No room is held — the host confirms on the phone and marks the outcome.
    """
    prop = Property.objects.select_related("variant", "host").get(id=_as_uuid(property_id))
    _require_active_a9(prop.variant_id)
    if prop.public_state != "PUBLISHED" or not has_approved_application(prop.host):
        raise StayStateError("Property is not open for enquiries.")
    _refuse_own_property(customer, prop)
    require_unlocked(customer, prop)
    unit = _resolve_bookable_unit(prop=prop, unit_id=unit_id)
    price_period, length, check_out, amount = _enquiry_price(
        prop=prop,
        unit=unit,
        price_period=price_period,
        length=stay_length or length,
        check_in=check_in,
        check_out=check_out,
    )
    adults = guest_count - children if adults is None else adults
    guest_count = adults + children
    if adults < 1 or children < 0:
        raise StayStateError("Choose at least one adult and a valid child count.")

    duplicate_enquiry = StayEnquiry.objects.filter(
        customer=customer,
        property=prop,
        status__in=[StayEnquiry.Status.SUBMITTED, StayEnquiry.Status.RESPONDED],
        check_in__lt=check_out,
        check_out__gt=check_in,
    ).first()
    if duplicate_enquiry is not None:
        raise StayStateError(
            "An active enquiry already exists for this property and dates.",
            code="duplicate_enquiry",
        )

    unit = _resolve_bookable_unit(prop=prop, unit_id=unit_id)
    _enforce_guest_count(unit=unit, guest_count=guest_count)
    look = resolve_look(unit=unit, look_id=look_id)
    # The same availability every booking uses: with numbered rooms, one must be free (a room,
    # or a bed in a shared one) for the dates, across offline bookings and paid reservations.
    if (
        Room.objects.filter(unit_id=unit.id).exists()
        and inventory.free_count(unit, check_in=check_in, check_out=check_out) <= 0
    ):
        raise StayStateError(
            "Every room of this type is booked for these dates. Try other dates.",
            code="dates_unavailable",
        )

    enquiry = StayEnquiry.objects.create(
        property=prop,
        unit=unit,
        look=look,
        customer=customer,
        check_in=check_in,
        check_out=check_out,
        guest_count=guest_count,
        adults=adults,
        children=children,
        nights=(check_out - check_in).days,
        stay_length=length,
        price_period=price_period,
        total_quote_paise=amount * length * (guest_count if unit.price_basis == "PER_BED" else 1),
        message=message,
        status=StayEnquiry.Status.SUBMITTED,
    )
    _notify_enquiry(
        enquiry,
        to_host=True,
        template_code="stay_enquiry_received",
        purpose="stay.enquiry.received",
    )
    return enquiry


def calculate_stay_quote(
    *,
    property_id: UUID | str,
    check_in: date,
    check_out: date | None = None,
    length: int | None = None,
    unit_id: UUID | str | None = None,
    price_period: str | None = None,
    stay_length: int | None = None,
    guest_count: int = 1,
) -> dict[str, Any]:
    """An estimate for the guest: the room's rate times the length. Nothing is charged."""
    prop = Property.objects.select_related("variant").get(id=_as_uuid(property_id))
    _require_active_a9(prop.variant_id)
    if prop.public_state != "PUBLISHED":
        raise StayStateError("Property is not open.")
    unit = _resolve_bookable_unit(prop=prop, unit_id=unit_id)
    _enforce_guest_count(unit=unit, guest_count=guest_count)
    period, length, end, amount = _enquiry_price(
        prop=prop,
        unit=unit,
        price_period=price_period,
        length=stay_length or length,
        check_in=check_in,
        check_out=check_out,
    )
    return {
        "property_id": prop.id,
        "unit_id": unit.id,
        "unit_name": unit.name,
        "check_out": end,
        "nights": (end - check_in).days,
        "stay_length": length,
        "price_period": period,
        "nightly_rate_paise": amount,
        "total_quote_paise": amount
        * length
        * (guest_count if unit.price_basis == "PER_BED" else 1),
        "max_guests": unit.max_guests,
        "booking_mode": "ENQUIRY",
        "min_stay_nights": prop.min_stay_nights,
    }


def respond_enquiry(
    *, enquiry: StayEnquiry, host: Any, response: str, decline: bool = False
) -> StayEnquiry:
    """Host replies, or marks the enquiry "Not available" (``decline``, note optional)."""
    _require_stay_capability(host)
    if enquiry.property.host_id != host.id:
        raise PermissionError("Not your enquiry.")
    open_statuses = (
        (StayEnquiry.Status.SUBMITTED, StayEnquiry.Status.RESPONDED)
        if decline
        else (StayEnquiry.Status.SUBMITTED,)
    )
    if enquiry.status not in open_statuses:
        raise StayStateError("Enquiry is not awaiting a response.")
    response = (response or "").strip()
    if not response and not decline:
        raise StayStateError("A response message is required.")
    enquiry.host_response = response
    enquiry.responded_at = timezone.now()
    enquiry.status = StayEnquiry.Status.DECLINED if decline else StayEnquiry.Status.RESPONDED
    enquiry.save(update_fields=("host_response", "responded_at", "status", "updated_at"))

    if decline:
        _notify_enquiry(
            enquiry,
            to_host=False,
            template_code="stay_enquiry_declined",
            purpose="stay.enquiry.declined",
            context={"host_note": f" {response}" if response else ""},
        )
    elif enquiry.customer_id:
        try:
            resp_time = enquiry.responded_at.isoformat() if enquiry.responded_at else "1"
            request_notification(
                recipient_id=enquiry.customer_id,
                audience=NotificationIntent.Audience.CUSTOMER,
                purpose="stay.enquiry.responded",
                channel=NotificationIntent.Channel.IN_APP,
                template_code="stay_enquiry_responded",
                context={
                    **names_for_guest(enquiry.customer, enquiry.property),
                    "response_text": (enquiry.host_response or "")[:120],
                },
                idempotency_key=f"stay-enq-resp:{enquiry.id}:{resp_time}",
            )
        except Exception:
            logger.exception("Failed to dispatch stay enquiry responded notification")

    return enquiry


#: A guest's sharing choice at or above this means "this many or more" ("4+").
SHARING_OR_MORE = 4

#: Floor choices a guest can pick, as patterns over the floor names hosts give rooms
#: ("Ground floor", "1st floor", "3", "First floor"). `\\y` is a Postgres word boundary.
_FLOOR_PATTERNS: dict[str, str] = {
    "ground": r"^\s*(ground|g|0)\y",
    "1": r"^\s*(1(st)?|first)\y",
    "2": r"^\s*(2(nd)?|second)\y",
    "3": r"^\s*(3(rd)?|third)\y",
    "4plus": (
        r"^\s*([4-9]|[1-9][0-9]+)(st|nd|rd|th)?\y"
        r"|^\s*(fourth|fifth|sixth|seventh|eighth|ninth|tenth)\y"
    ),
}


def _room_answer(key: str, values: tuple[Any, ...]) -> models.Q:
    """A room's own answer is one of `values`, or it gives none and the property's is."""
    return models.Q(**{f"attributes__{key}__in": values}) | (
        models.Q(**{f"property__structured_fields__{key}__in": values})
        & ~models.Q(attributes__has_key=key)
    )


def _field_is_not(key: str, value: str) -> models.Q:
    """The property's answer for `key` is anything but `value`, or it has none."""
    field = f"structured_fields__{key}"
    return (
        ~models.Q(structured_fields__has_key=key)
        | models.Q(**{f"{field}__isnull": True})
        | ~models.Q(**{f"{field}__iexact": value})
    )


def _tenant_match(pref: str) -> models.Q:
    """Listings open to this kind of guest.

    Most stay types store who may stay as `tenant_preference`. PGs and hostels ask it
    themselves instead: `gender` (Gents, Ladies or Unisex) and `occupant` (Students or Working
    professionals). A listing that says nothing is open to everyone.
    """
    says = models.Q(structured_fields__has_key="tenant_preference") & ~models.Q(
        structured_fields__tenant_preference__isnull=True
    )
    open_to = {
        "BACHELOR_MALE": ("BACHELOR_MALE", "ANY"),
        "BACHELOR_FEMALE": ("BACHELOR_FEMALE", "ANY"),
        "FAMILY": ("FAMILY", "ANY"),
        "WORKING_PROFESSIONAL": ("WORKING_PROFESSIONAL", "ANY"),
        # Students are bachelors; a listing for single men or women takes them too.
        "STUDENT": ("STUDENT", "BACHELOR_MALE", "BACHELOR_FEMALE", "ANY"),
    }.get(pref, (pref, "ANY"))
    tenant_ok = ~says
    for value in open_to:
        tenant_ok |= models.Q(structured_fields__tenant_preference__iexact=value)
    if pref == "BACHELOR_MALE":
        return tenant_ok & _field_is_not("gender", "Ladies")
    if pref == "BACHELOR_FEMALE":
        return tenant_ok & _field_is_not("gender", "Gents")
    if pref == "FAMILY":
        # A PG or hostel lets beds to single guests, not homes to families.
        return tenant_ok & ~models.Q(structured_fields__has_key="gender")
    if pref == "STUDENT":
        return tenant_ok & _field_is_not("occupant", "Working professionals")
    if pref == "WORKING_PROFESSIONAL":
        return tenant_ok & _field_is_not("occupant", "Students")
    return tenant_ok


def public_properties(  # noqa: PLR0912, PLR0915
    *,
    query: str = "",
    location: str = "",
    sharing_count: int | None = None,
    has_ac: bool | None = None,
    food_included: bool | None = None,
    min_price_paise: int | None = None,
    max_price_paise: int | None = None,
    price_period: str = "",
    variant_code: str = "",
    tenant_preference: str = "",
    layout: str = "",
    furnishing: str = "",
    attached_bathroom: bool | None = None,
    amenities: tuple[str, ...] = (),
    available_now: bool = False,
    floor: str = "",
    rules: tuple[str, ...] = (),
    stay_length: str = "",
    sort: str = "newest",
    near: Point | None = None,
    radius_km: int | None = None,
    limit: int | None = None,
    offset: int = 0,
    require_available: bool = True,
    check_in: date | None = None,
    check_out: date | None = None,
) -> models.QuerySet[Property]:
    """Properties a guest can see: approved, live, with a bookable room, host still approved.

    Every room-level filter is applied to the *same* room through one ``Exists`` subquery, so
    "2 sharing under ₹1,000" cannot be satisfied by one room that shares and another that is
    cheap. Guests are only ever shown active rooms.
    """
    rooms = Unit.objects.filter(property=models.OuterRef("pk"), is_active=True)
    if sharing_count is not None:
        # The last choice a guest sees is "4+": four or more to a room.
        if sharing_count >= SHARING_OR_MORE:
            rooms = rooms.filter(sharing_count__gte=sharing_count)
        else:
            rooms = rooms.filter(sharing_count=sharing_count)
    if attached_bathroom is not None:
        rooms = rooms.filter(
            attributes__bathroom__in=_BATHROOM_ATTACHED if attached_bathroom else _BATHROOM_SHARED
        )
    floor_pattern = _FLOOR_PATTERNS.get(floor.strip().lower()) if floor else None
    # One room must be both free and on the floor asked for, so both go in one filter.
    room_match: dict[str, Any] = {}
    if available_now:
        room_match["rooms__status"] = Room.Status.AVAILABLE
    if floor_pattern is not None:
        room_match["rooms__floor__iregex"] = floor_pattern
    if room_match:
        rooms = rooms.filter(**room_match)
    # Without dates nothing is filtered by bookings: a room booked today may be free next
    # month. With a move-in (and optional move-out) only types with a room or bed free then.
    if check_in is not None:
        rooms = rooms.filter(inventory.free_units_filter(check_in, check_out))

    # A property-level answer applies to every room that does not state its own: a room that
    # says "Non AC" is not made AC by the building's answer. Otherwise a room must match the
    # requested features itself, together with price, sharing and availability.
    if has_ac is not None:
        rooms = rooms.filter(_room_answer("ac", _AC_YES if has_ac else _AC_NO))
    if food_included is not None:
        rooms = rooms.filter(_room_answer("food", _FOOD_YES if food_included else _FOOD_NO))
    if layout:
        rooms = rooms.filter(
            models.Q(property__structured_fields__layout__iexact=layout.strip())
            | models.Q(configuration_name__iexact=layout.strip())
            | models.Q(name__icontains=layout.strip())
        )
    if furnishing:
        wanted = _FURNISHING_VALUES.get(furnishing.strip().lower(), ())
        # Each room's own answer counts; a place-wide answer saved before furnishing became a
        # room question covers only rooms that do not say.
        rooms = rooms.filter(
            models.Q(attributes__furnishing__in=wanted)
            | (
                models.Q(property__structured_fields__furnishing__in=wanted)
                & ~models.Q(attributes__has_key="furnishing")
            )
        )

    price_filters: dict[str, Any] = {}
    if min_price_paise is not None:
        price_filters["starting_amount__gte"] = min_price_paise
    if max_price_paise is not None:
        price_filters["starting_amount__lte"] = max_price_paise
    if price_period:
        price_filters["starting_period"] = price_period

    match_rooms = any(
        (
            sharing_count is not None,
            attached_bathroom is not None,
            available_now,
            floor_pattern is not None,
            check_in is not None,
            has_ac is not None,
            food_included is not None,
            layout,
            furnishing,
        )
    )
    if match_rooms and price_filters:
        rooms = with_unit_starting_price(rooms).filter(
            **{f"unit_{key}": value for key, value in price_filters.items()}
        )

    host_capability = PartnerCapability.objects.filter(
        partner=models.OuterRef("host"),
        archetype="A9_STAY",
        status=PartnerCapability.Status.APPROVED,
    )
    host_application = PartnerApplication.objects.filter(
        partner=models.OuterRef("host"),
        status=PartnerApplication.Status.APPROVED,
        track=PartnerApplication.Track.STAY_HOST,
    )
    # Whichever way the host was allowed to list, their application must still be approved: a
    # capability is not revoked by a suspension, so it alone would keep a suspended host public.
    host_active = PartnerApplication.objects.exclude(
        partner__user_id__in=pending_deletion_user_ids()
    ).filter(
        partner=models.OuterRef("host"),
        status=PartnerApplication.Status.APPROVED,
    )
    host_approved = (models.Exists(host_capability) | models.Exists(host_application)) & (
        models.Exists(host_active)
    )
    qs = (
        Property.objects.filter(
            moderation_status=Property.ModerationStatus.APPROVED,
            listing_status=Property.ListingStatus.LIVE,
        )
        .filter(
            models.Exists(rooms) if require_available or match_rooms else models.Q(), host_approved
        )
        .prefetch_related(
            models.Prefetch(
                "units",
                queryset=Unit.objects.filter(is_active=True).prefetch_related(
                    "media", "looks__media", "rooms"
                ),
            ),
            "media",
            models.Prefetch("reviews", queryset=StayReview.objects.filter(status="PUBLISHED")),
            "visit_slots",
            "variant__a9_configurations",
        )
        .select_related("host", "variant__service__subcategory")
    )

    if query:
        # Never the real title or the owner's name: a guest could find a property by name
        # and skip unlocking it. Every word must appear in one of these fields, in any order.
        qs = match_all_words(
            qs,
            ("description", "location_text", "variant__service__name"),
            query,
        )
    if near is not None:
        # A searched place: nearest first. `location` is then the place's name, used only to keep
        # a listing that has no pin yet. The host's exact pin is private, so distance is measured
        # from the area pin a guest already sees.
        qs = nearest_first(
            qs,
            near,
            latitude="latitude",
            longitude="longitude",
            place_name=location,
            area_only=True,
            radius_km=radius_km,
        )
    elif location:
        qs = qs.filter(location_text__icontains=location.strip())
    if variant_code:
        qs = qs.filter(
            models.Q(variant__code__icontains=variant_code)
            | models.Q(variant__service__slug__icontains=variant_code)
            | models.Q(variant__service__subcategory__slug__icontains=variant_code)
        )
    for amenity in amenities:
        if amenity in _AMENITY_KEYS:
            qs = qs.filter(**{f"structured_fields__{amenity}__in": (True, "Yes", "yes")})
    if available_now:
        today = timezone.localdate()
        qs = qs.filter(models.Q(available_from__isnull=True) | models.Q(available_from__lte=today))
    if tenant_preference and tenant_preference.strip().upper() not in ("", "ANY", "ALL"):
        qs = qs.filter(_tenant_match(tenant_preference.strip().upper()))
    # A listing that has not answered a rule yet is left out: it may not keep it.
    for rule in rules:
        if rule in _RULE_FILTERS:
            key, rule_value = _RULE_FILTERS[rule]
            qs = qs.filter(**{f"structured_fields__{key}": rule_value})
    qs = with_priority(with_featured(with_starting_price(qs)))
    length = stay_length.strip().upper()
    days = _STAY_LENGTH_DAYS.get(length)
    if days is not None:
        # The host says which stays they take. A listing that has not said yet is judged by
        # its minimum stay alone, so nobody drops out of results before answering.
        accepted = f"structured_fields__{ACCEPTED_STAYS_KEY}"
        qs = qs.filter(
            models.Q(**{f"{accepted}__contains": [length]})
            | ~models.Q(structured_fields__has_key=ACCEPTED_STAYS_KEY)
        )
        # The minimum stay counts in the listing's own period: months for a monthly PG, nights
        # for a hotel. Keep listings whose minimum fits within the guest's stay.
        qs = qs.filter(
            models.Q(starting_period="MONTH", min_stay_nights__lte=days // 30)
            | models.Q(starting_period="WEEK", min_stay_nights__lte=days // 7)
            | (
                ~models.Q(starting_period__in=("MONTH", "WEEK"))
                & models.Q(min_stay_nights__lte=days)
            )
        )
    if not match_rooms:
        qs = qs.filter(**price_filters)
    if sort in ("price_asc", "price_desc"):
        price = models.F("starting_amount")
        qs = qs.order_by(
            price.asc(nulls_last=True) if sort == "price_asc" else price.desc(nulls_last=True),
            "starting_period",
            "-created_at",
            "-id",
        )
    elif sort == "rating_desc":
        average = (
            StayReview.objects.filter(property=models.OuterRef("pk"), status="PUBLISHED")
            .order_by()
            .values("property")
            .annotate(avg=models.Avg("rating"))
            .values("avg")
        )
        qs = qs.annotate(sort_rating=models.Subquery(average)).order_by(
            models.F("sort_rating").desc(nulls_last=True), "-created_at", "-id"
        )
    elif near is None:
        # Default sort: featured first (rotating daily among themselves), then the owners whose
        # plan gives priority listing, then newest.
        qs = qs.order_by(
            models.F("is_featured").desc(),
            models.F("featured_rank").asc(nulls_last=True),
            models.F("is_priority").desc(),
            "-created_at",
            "-id",
        )
    else:
        # A searched place: featured first, then priority owners, each group nearest first.
        qs = qs.order_by(
            models.F("is_featured").desc(),
            models.F("is_priority").desc(),
            models.F("distance_km").asc(nulls_last=True),
            "-id",
        )
    # Every sort ends in `id`: browse pages by offset, and rows created in the same instant (a
    # bulk import) would otherwise swap places between requests and repeat or vanish.

    if offset:
        qs = qs[offset:]
    if limit is not None:
        qs = qs[:limit]
    return qs


@transaction.atomic
def create_reservation(
    *,
    customer: Any,
    property_id: UUID | str,
    unit_id: UUID | str,
    check_in: date,
    check_out: date,
    guest_count: int = 1,
) -> Any:
    prop = Property.objects.select_related("variant", "host").get(id=_as_uuid(property_id))
    config = _require_active_a9(prop.variant_id)
    if config.booking_mode != A9VariantConfiguration.BookingMode.RESERVATION:
        raise StayStateError("Property does not support reservations.")
    if not stay_payments_enabled():
        # Taking a stay's money with no way to pay the host is worse than not taking it. See
        # `STAY_PAID_RESERVATIONS_ENABLED`.
        raise StayStateError(
            "Paid stay bookings are not open yet. Send the host an enquiry instead.",
            code="stay_paid_reservations_closed",
        )
    if prop.public_state != "PUBLISHED" or not has_approved_application(prop.host):
        raise StayStateError("Property is not published.")
    _refuse_own_property(customer, prop)
    require_unlocked(customer, prop)
    nights = _enforce_stay_dates(prop=prop, check_in=check_in, check_out=check_out)

    unit = _resolve_bookable_unit(prop=prop, unit_id=unit_id)
    _enforce_guest_count(unit=unit, guest_count=guest_count)
    _verify_unit_availability(unit=unit, check_in=check_in, check_out=check_out, for_update=True)

    total_paise = nights * unit.nightly_rate_paise

    unit_res = UnitReservation.objects.create(
        unit=unit,
        check_in=check_in,
        check_out=check_out,
        status=UnitReservation.Status.HELD,
    )

    return StayReservation.objects.create(
        property=prop,
        unit=unit,
        unit_reservation=unit_res,
        customer=customer,
        check_in=check_in,
        check_out=check_out,
        guest_count=guest_count,
        nights=nights,
        total_paise=total_paise,
        status=StayReservation.Status.HELD,
    )


@transaction.atomic
def initiate_reservation_payment(reservation_id: UUID | str) -> Any:
    res = StayReservation.objects.select_for_update().get(id=_as_uuid(reservation_id))
    earlier = res.payment_attempt
    if res.status == StayReservation.Status.PAYMENT_PENDING and can_resume(earlier):
        return earlier
    if res.status not in (
        StayReservation.Status.HELD,
        StayReservation.Status.PAYMENT_PENDING,
    ):
        raise StayStateError("Reservation is not in HELD state.")

    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.A9_STAY_RESERVATION,
        amount_paise=res.due_now_paise if res.space_id else res.total_paise,
        # A payment after one that failed is a new charge, so it needs its own key.
        idempotency_key=f"a9-reservation:{res.id}" + (f":{earlier.id}" if earlier else ""),
        retry_of=earlier,
        expires_at=timezone.now() + timedelta(seconds=settings.M1_PAYMENT_WINDOW_SECONDS),
    )
    res.payment_attempt = attempt
    res.status = StayReservation.Status.PAYMENT_PENDING
    res.save(update_fields=("payment_attempt", "status", "updated_at"))
    return attempt


@transaction.atomic
def confirm_reservation_payment(*, payment_attempt_id: UUID | str) -> bool:
    """Confirm the stay a captured payment was for.

    False when there is no stay left to confirm: it was cancelled, or its payment window ran out
    and the dates went back on sale. The caller then returns the money; the stay stays closed.
    """
    res = (
        StayReservation.objects.select_for_update(of=("self",))
        .select_related("payment_attempt", "unit_reservation")
        .filter(payment_attempt_id=_as_uuid(payment_attempt_id))
        .first()
    )
    if res is None or res.payment_attempt is None:
        return False
    if res.status != StayReservation.Status.PAYMENT_PENDING:
        return bool(res.status == StayReservation.Status.CONFIRMED)
    due = res.due_now_paise if res.space_id else res.total_paise
    if res.payment_attempt.amount_paise != due:
        return False

    res.status = StayReservation.Status.CONFIRMED
    res.save(update_fields=("status", "updated_at"))

    unit_res = res.unit_reservation
    unit_res.status = UnitReservation.Status.CONFIRMED
    unit_res.save(update_fields=("status", "updated_at"))
    return True


@transaction.atomic
def cancel_reservation(
    *,
    reservation: Any,
    customer: Any,
    reason: str = "",
) -> Any:
    """Customer cancels a stay reservation before check-in.

    Allowed on HELD, PAYMENT_PENDING, or CONFIRMED. Fail-closed once CHECKED_IN.
    When a captured payment exists, requests a full automatic refund; otherwise
    cancels without promising money movement.
    """
    if reservation.customer_id != getattr(customer, "id", None):
        raise PermissionError("Not your reservation.")

    reservation = (
        StayReservation.objects.select_for_update(of=("self",))
        .select_related("unit_reservation", "payment_attempt", "property")
        .get(id=reservation.id)
    )
    cancellable = (
        StayReservation.Status.AWAITING_APPROVAL,
        StayReservation.Status.HELD,
        StayReservation.Status.PAYMENT_PENDING,
        StayReservation.Status.CONFIRMED,
    )
    if reservation.status not in cancellable:
        raise StayStateError("Reservation cannot be cancelled after check-in. Contact support.")

    attempt = reservation.payment_attempt
    if attempt is not None and attempt.status in PAYMENT_FINAL_STATES:
        _request_automatic_refund(
            attempt=attempt,
            reason_code="customer_cancelled_stay_reservation",
        )
    elif (
        attempt is not None
        and reservation.status == StayReservation.Status.CONFIRMED
        and attempt.status not in PAYMENT_FINAL_STATES
        and attempt.status != PaymentAttempt.Status.FAILED
    ):
        raise StayStateError(
            "Payment is still settling with the provider, so a refund cannot be "
            "started yet. Try again shortly, or contact support if this persists."
        )

    reservation.status = StayReservation.Status.CANCELLED
    reservation.cancelled_at = timezone.now()
    reservation.cancellation_reason = (reason or "").strip()[:240]
    reservation.save(update_fields=("status", "cancelled_at", "cancellation_reason", "updated_at"))

    unit_res = reservation.unit_reservation
    unit_res.status = UnitReservation.Status.RELEASED
    unit_res.save(update_fields=("status", "updated_at"))
    return reservation


@transaction.atomic
def host_cancel_reservation(
    *, reservation: StayReservation, host: Any, reason: str
) -> StayReservation:
    """The host cancels a paid stay before check-in. The guest always gets a full refund.

    A reason is required: it is the only explanation the guest receives.
    """
    _require_stay_capability(host)
    if reservation.property.host_id != host.id:
        raise PermissionError("Not your reservation.")
    reason = (reason or "").strip()
    if not reason:
        raise StayStateError("Tell the guest why you are cancelling.", code="reason_required")
    reservation = (
        StayReservation.objects.select_for_update(of=("self",))
        .select_related("unit_reservation", "payment_attempt")
        .get(id=reservation.id)
    )
    if reservation.status not in (
        StayReservation.Status.AWAITING_APPROVAL,
        StayReservation.Status.HELD,
        StayReservation.Status.PAYMENT_PENDING,
        StayReservation.Status.CONFIRMED,
    ):
        raise StayStateError("Only a booking that has not started can be cancelled.")

    attempt = reservation.payment_attempt
    if attempt is not None and attempt.status in PAYMENT_FINAL_STATES:
        _request_automatic_refund(attempt=attempt, reason_code="host_cancelled_stay_reservation")
    elif (
        attempt is not None
        and reservation.status == StayReservation.Status.CONFIRMED
        and attempt.status != PaymentAttempt.Status.FAILED
    ):
        raise StayStateError(
            "The guest's payment is still settling, so a refund cannot be started yet. "
            "Try again shortly."
        )

    reservation.status = StayReservation.Status.CANCELLED
    reservation.cancelled_at = timezone.now()
    reservation.cancellation_reason = f"Cancelled by host: {reason}"[:240]
    reservation.save(update_fields=("status", "cancelled_at", "cancellation_reason", "updated_at"))
    _release_unit_hold(reservation)
    return reservation


@transaction.atomic
def mark_no_show(*, reservation: StayReservation, host: Any) -> StayReservation:
    """The guest never arrived. Frees the room for the remaining nights; no refund is started."""
    _require_stay_capability(host)
    if reservation.property.host_id != host.id:
        raise PermissionError("Not your reservation.")
    reservation = (
        StayReservation.objects.select_for_update()
        .select_related("unit_reservation")
        .get(id=reservation.id)
    )
    if reservation.status != StayReservation.Status.CONFIRMED:
        raise StayStateError("Only a confirmed booking can be marked as a no-show.")
    if timezone.localdate() < reservation.check_in:
        raise StayStateError(
            "A guest can only be marked as a no-show from the check-in date.",
            code="no_show_too_early",
        )
    reservation.status = StayReservation.Status.NO_SHOW
    reservation.save(update_fields=("status", "updated_at"))
    _release_unit_hold(reservation)
    return reservation


def _release_unit_hold(reservation: StayReservation) -> None:
    unit_res = reservation.unit_reservation
    if unit_res is not None and unit_res.status != UnitReservation.Status.RELEASED:
        unit_res.status = UnitReservation.Status.RELEASED
        unit_res.save(update_fields=("status", "updated_at"))


@transaction.atomic
def check_in_reservation(*, reservation: Any, host: Any) -> Any:
    _require_stay_capability(host)
    if reservation.property.host_id != host.id:
        raise PermissionError("Not your reservation.")
    if reservation.status != StayReservation.Status.CONFIRMED:
        raise StayStateError("Reservation is not confirmed.")
    if (
        reservation.starts_at and timezone.now() < reservation.starts_at
    ) or timezone.localdate() < reservation.check_in:
        raise StayStateError(
            f"Guests can be checked in from {reservation.check_in:%d %b %Y}.",
            code="check_in_too_early",
        )

    reservation.status = StayReservation.Status.CHECKED_IN
    reservation.checked_in_at = timezone.now()
    reservation.save(update_fields=("status", "checked_in_at", "updated_at"))
    return reservation


@transaction.atomic
def check_out_reservation(
    *,
    reservation: Any,
    host: Any,
    deposit_return_paise: int | None = None,
    deposit_deduction_reason: str = "",
) -> Any:
    _require_stay_capability(host)
    if reservation.property.host_id != host.id:
        raise PermissionError("Not your reservation.")
    reservation = (
        StayReservation.objects.select_for_update(of=("self",))
        .select_related("payment_attempt", "unit_reservation")
        .get(id=reservation.id)
    )
    if reservation.status != StayReservation.Status.CHECKED_IN:
        raise StayStateError("Reservation is not checked in.")
    if reservation.space_id and reservation.deposit_paise:
        return_amount = (
            reservation.deposit_paise if deposit_return_paise is None else deposit_return_paise
        )
        reason = deposit_deduction_reason.strip()[:240]
        if return_amount < 0 or return_amount > reservation.deposit_paise:
            raise StayStateError("The deposit refund must be between zero and the deposit amount.")
        deduction = reservation.deposit_paise - return_amount
        if deduction and not reason:
            raise StayStateError("Add a reason for keeping part of the security deposit.")
        if (
            reservation.payment_attempt is None
            or reservation.payment_attempt.status not in PAYMENT_FINAL_STATES
        ):
            raise StayStateError("The payment is still settling. Try checkout again shortly.")
        if return_amount:
            _request_automatic_refund(
                attempt=reservation.payment_attempt,
                reason_code="stay_deposit_released",
                amount_paise=return_amount,
                deposit_only=True,
            )
        reservation.deposit_deduction_paise = deduction
        reservation.deposit_deduction_reason = reason if deduction else ""

    reservation.status = StayReservation.Status.CHECKED_OUT
    reservation.checked_out_at = timezone.now()
    reservation.save(
        update_fields=(
            "status",
            "checked_out_at",
            "deposit_deduction_paise",
            "deposit_deduction_reason",
            "updated_at",
        )
    )

    unit_res = reservation.unit_reservation
    unit_res.status = UnitReservation.Status.RELEASED
    unit_res.save(update_fields=("status", "updated_at"))

    OutboxEvent.objects.get_or_create(
        event_type="customer.fulfilment.completed",
        idempotency_key=f"stay-checked-out:{reservation.id}",
        defaults={
            "aggregate_type": "stay_reservation",
            "aggregate_id": reservation.id,
            "payload": {
                "event_version": 1,
                "customer_id": str(reservation.customer_id),
                "source_type": "STAY_CHECKED_OUT",
                "source_id": str(reservation.id),
                "completed_at": timezone.now().isoformat(),
            },
        },
    )
    return reservation


#: What Operations may cancel with a full refund: nothing a guest has started staying in.
OPS_CANCELLABLE_RESERVATION_STATUSES = frozenset(
    {
        StayReservation.Status.HELD,
        StayReservation.Status.PAYMENT_PENDING,
        StayReservation.Status.CONFIRMED,
    }
)


@transaction.atomic
def cancel_reservation_ops(
    *,
    reservation_id: UUID | str,
    actor: Any,
    reason: str = "",
) -> StayReservation:
    """Operations cancels a stay reservation with full automatic refund and releases unit hold."""
    from apps.commerce.services import _request_automatic_refund  # noqa: PLC0415
    from apps.commerce.services.base import PAYMENT_FINAL_STATES  # noqa: PLC0415

    reservation = (
        StayReservation.objects.select_for_update(of=("self",))
        .select_related("unit_reservation", "payment_attempt", "property")
        .get(id=_as_uuid(reservation_id))
    )

    if reservation.status == StayReservation.Status.CANCELLED:
        return reservation
    # Same rule the guest has: a full refund is only honest before anyone has stayed. After
    # check-in the money is for nights already given, and that is a refund decision, not a cancel.
    if reservation.status not in OPS_CANCELLABLE_RESERVATION_STATUSES:
        raise StayStateError("Reservation cannot be cancelled after check-in. Contact support.")

    attempt = reservation.payment_attempt
    if attempt is not None and attempt.status in PAYMENT_FINAL_STATES:
        _request_automatic_refund(
            attempt=attempt,
            reason_code="ops_cancelled_stay_reservation",
        )

    actor_name = getattr(actor, "username", "operations")
    reservation.status = StayReservation.Status.CANCELLED
    reservation.cancelled_at = timezone.now()
    reservation.cancellation_reason = f"Cancelled by {actor_name}: {(reason or '').strip()}"[:240]
    reservation.save(update_fields=("status", "cancelled_at", "cancellation_reason", "updated_at"))

    unit_res = reservation.unit_reservation
    if unit_res:
        unit_res.status = UnitReservation.Status.RELEASED
        unit_res.save(update_fields=("status", "updated_at"))

    return reservation


@transaction.atomic
def expire_stale_enquiries(*, older_than_days: int = 7) -> int:
    """Expire unconfirmed enquiries whose check_in has passed or are older than older_than_days.

    Releases any held UnitReservation.
    """
    now = timezone.now()
    today = timezone.localdate()
    cutoff = now - timedelta(days=older_than_days)

    stale_qs = StayEnquiry.objects.filter(
        status__in=[StayEnquiry.Status.SUBMITTED, StayEnquiry.Status.RESPONDED],
    ).filter(models.Q(check_in__lt=today) | models.Q(created_at__lt=cutoff))

    expired_count = 0
    for enq in stale_qs.select_for_update():
        enq.status = StayEnquiry.Status.EXPIRED
        enq.save(update_fields=("status", "updated_at"))
        if enq.unit_reservation_id:
            unit_res = enq.unit_reservation
            if unit_res and unit_res.status == UnitReservation.Status.HELD:
                unit_res.status = UnitReservation.Status.RELEASED
                unit_res.save(update_fields=("status", "updated_at"))
        expired_count += 1
    return expired_count


def add_property_media(
    *,
    prop: Property,
    host: Any,
    url: str,
    caption: str = "",
    display_order: int = 0,
) -> PropertyMedia:
    _require_stay_capability(host)
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    cleaned_url = url.strip()
    if not cleaned_url:
        raise StayStateError("Image URL is required.")
    # Listings go live without review, so only photos this partner uploaded may be attached.
    if not partner_owns_stay_photo(partner=host, url=cleaned_url):
        raise StayStateError(
            "Upload photos from this form instead of pasting links.",
            code="photo_not_uploaded",
        )
    return PropertyMedia.objects.create(
        property=prop,
        url=cleaned_url,
        caption=caption.strip(),
        display_order=display_order,
    )


#: Photos per room type. The property's own gallery holds the building and common areas.
MAX_UNIT_PHOTOS = 8


def add_unit_media(*, unit: Unit, host: Any, url: str, look: RoomLook | None = None) -> UnitMedia:
    """Attach a photo this partner uploaded to one look of their room type.

    Without ``look`` the photo goes to the type's first look, which is what the one-look
    screens (and older clients) mean by "this room type's photos".
    """
    _require_stay_capability(host)
    if unit.property.host_id != host.id:
        raise PermissionError("Not your property.")
    look = look or first_look(unit)
    if look.unit_id != unit.id:
        raise StayStateError("That look belongs to another room type.", code="look_mismatch")
    cleaned_url = url.strip()
    if not cleaned_url:
        raise StayStateError("Image URL is required.")
    # Existing property room photos can predate upload tracking (including imports).
    # Reusing an exact attached URL on this owned property is valid for a copy.
    existing_photo = UnitMedia.objects.filter(
        unit__property_id=unit.property_id, url=cleaned_url
    ).exists()
    if not existing_photo and not partner_owns_stay_photo(partner=host, url=cleaned_url):
        raise StayStateError(
            "Upload photos from this form instead of pasting links.",
            code="photo_not_uploaded",
        )
    count = look.media.count()
    if count >= MAX_UNIT_PHOTOS:
        raise StayStateError(
            f"A look can have up to {MAX_UNIT_PHOTOS} photos.", code="too_many_photos"
        )
    return UnitMedia.objects.create(unit=unit, look=look, url=cleaned_url, display_order=count)


def remove_unit_media(*, unit: Unit, host: Any, media_id: UUID | str) -> None:
    _require_stay_capability(host)
    if unit.property.host_id != host.id:
        raise PermissionError("Not your property.")
    deleted, _ = UnitMedia.objects.filter(id=_as_uuid(media_id), unit=unit).delete()
    if not deleted:
        raise StayStateError("Photo not found on this room type.", code="media_not_found")


def remove_property_media(
    *,
    prop: Property,
    host: Any,
    media_id: UUID | str,
) -> None:
    _require_stay_capability(host)
    if prop.host_id != host.id:
        raise PermissionError("Not your property.")
    media = PropertyMedia.objects.filter(id=_as_uuid(media_id), property=prop).first()
    if not media:
        raise StayStateError("Photo not found on this property.", code="media_not_found")
    if (
        prop.public_state == "PUBLISHED"
        and not prop.media.exclude(id=media.id).exists()
        and not UnitMedia.objects.filter(unit__property=prop).exists()
    ):
        raise StayStateError(
            "A live property needs at least one photo. Add another photo first.",
            code="last_photo",
        )
    media.delete()


@transaction.atomic
def release_reservation_for_expired_payment(*, payment_attempt_id: UUID) -> None:
    """Free the unit hold when an unpaid stay reservation payment attempt times out.

    Mirrors A7 ``release_booking_for_expired_payment``: cancel the stay reservation
    and release the UnitReservation so the dates become bookable again.
    """
    res = (
        StayReservation.objects.select_for_update()
        .select_related("unit_reservation")
        .filter(payment_attempt_id=payment_attempt_id)
        .first()
    )
    if res is None:
        return

    if res.status not in (StayReservation.Status.HELD, StayReservation.Status.PAYMENT_PENDING):
        return

    res.status = StayReservation.Status.CANCELLED
    res.cancelled_at = timezone.now()
    res.cancellation_reason = "payment_attempt_expired"
    res.save(update_fields=("status", "cancelled_at", "cancellation_reason", "updated_at"))

    if res.unit_reservation_id:
        unit_res = res.unit_reservation
        if unit_res.status != UnitReservation.Status.RELEASED:
            unit_res.status = UnitReservation.Status.RELEASED
            unit_res.save(update_fields=("status", "updated_at"))


def cancel_reservation_on_refund(*, payment_attempt_id: UUID) -> None:
    """Cancel stay capacity after a full gateway refund — never requests another refund."""
    try:
        reservation = (
            StayReservation.objects.select_for_update()
            .select_related("unit_reservation")
            .get(payment_attempt_id=payment_attempt_id)
        )
    except StayReservation.DoesNotExist:
        return

    if reservation.status in (
        StayReservation.Status.CANCELLED,
        StayReservation.Status.NO_SHOW,
        StayReservation.Status.CHECKED_OUT,
    ):
        return

    cancellable = (
        StayReservation.Status.HELD,
        StayReservation.Status.PAYMENT_PENDING,
        StayReservation.Status.CONFIRMED,
    )
    if reservation.status not in cancellable:
        attempt = PaymentAttempt.objects.filter(id=payment_attempt_id).first()
        _open_exception(
            kind=FinancialException.Kind.REFUND_FAILED,
            code="stay_reservation_not_cancellable_after_refund",
            attempt=attempt,
            context={"reservation_id": str(reservation.id), "status": reservation.status},
        )
        return

    reservation.status = StayReservation.Status.CANCELLED
    reservation.cancelled_at = timezone.now()
    reservation.cancellation_reason = "full_refund"
    reservation.save(update_fields=("status", "cancelled_at", "cancellation_reason", "updated_at"))

    unit_reservation = UnitReservation.objects.select_for_update().get(
        id=reservation.unit_reservation_id
    )
    if unit_reservation.status != UnitReservation.Status.RELEASED:
        unit_reservation.status = UnitReservation.Status.RELEASED
        unit_reservation.save(update_fields=("status", "updated_at"))


@transaction.atomic
def repair_stay_ghost_holds() -> int:
    """Release UnitReservations still HELD under terminal or unpaid stay reservations.

    Mirrors A7 ``repair_ghost_asset_holds`` for stale A9 unit holds that block
    rebooking after cancelled / failed / expired payment attempts.

    Candidate ids are collected without ``select_for_update`` first — the reverse
    OneToOne ``stay_reservation`` is a LEFT OUTER JOIN, and Postgres rejects
    ``FOR UPDATE`` on the nullable side of an outer join.
    """
    ghost_filter = (
        models.Q(stay_reservation__status=StayReservation.Status.CANCELLED)
        | models.Q(
            stay_reservation__status__in=(
                StayReservation.Status.HELD,
                StayReservation.Status.PAYMENT_PENDING,
            ),
            stay_reservation__payment_attempt__isnull=True,
        )
        | models.Q(
            stay_reservation__status__in=(
                StayReservation.Status.HELD,
                StayReservation.Status.PAYMENT_PENDING,
            ),
            stay_reservation__payment_attempt__status__in=(
                PaymentAttempt.Status.FAILED,
                PaymentAttempt.Status.EXPIRED,
            ),
        )
    )
    candidate_ids = list(
        UnitReservation.objects.filter(
            status=UnitReservation.Status.HELD,
            stay_reservation__isnull=False,
        )
        .filter(ghost_filter)
        .values_list("id", flat=True)[:500]
    )

    repaired = 0
    now = timezone.now()
    for unit_res_id in candidate_ids:
        unit_res = UnitReservation.objects.select_for_update().get(id=unit_res_id)
        if unit_res.status != UnitReservation.Status.HELD:
            continue
        stay_res = (
            StayReservation.objects.select_for_update()
            .filter(unit_reservation_id=unit_res.id)
            .first()
        )
        if stay_res is None:
            continue

        unit_res.status = UnitReservation.Status.RELEASED
        unit_res.save(update_fields=("status", "updated_at"))

        if stay_res.status in (
            StayReservation.Status.HELD,
            StayReservation.Status.PAYMENT_PENDING,
        ):
            stay_res.status = StayReservation.Status.CANCELLED
            stay_res.cancelled_at = now
            stay_res.cancellation_reason = "ghost_hold_repair"
            stay_res.save(
                update_fields=("status", "cancelled_at", "cancellation_reason", "updated_at")
            )

        repaired += 1
    return repaired


# --- numbered rooms -------------------------------------------------------------------------
#
# Guests see room *types* ("Single room · ₹8,500/month · 2 available"). The host manages each
# physical room under a type by its own number and marks it Available, Not available or Booked.
# The type's ``quantity``, ``available_count`` and ``is_active`` always follow its rooms, so a
# booked-out type drops out of guest search without anyone touching it.

ROOM_NUMBER_MAX_LENGTH = 40
MAX_ROOMS_PER_TYPE = 500


def _clean_room_number(number: str) -> str:
    cleaned = " ".join((number or "").split())
    if not cleaned:
        raise StayStateError(
            "Give the room a number or name, for example 101.", code="room_number_required"
        )
    if len(cleaned) > ROOM_NUMBER_MAX_LENGTH:
        raise StayStateError(
            f"Keep room numbers under {ROOM_NUMBER_MAX_LENGTH} characters.",
            code="room_number_too_long",
        )
    return cleaned


def _assert_room_number_free(
    *, prop: Property, number: str, exclude_room_id: UUID | None = None
) -> None:
    taken = Room.objects.filter(property=prop, number__iexact=number)
    if exclude_room_id is not None:
        taken = taken.exclude(id=exclude_room_id)
    if taken.exists():
        raise StayStateError(
            f"{number} is already used in this property.", code="room_number_taken"
        )


def _clean_new_room_numbers(*, prop: Property, numbers: list[str]) -> list[str]:
    """Clean, de-duplicate (ignoring case) and check numbers are not already used here."""
    cleaned: list[str] = []
    seen: set[str] = set()
    duplicates: list[str] = []
    for raw in numbers:
        number = _clean_room_number(raw)
        if (
            number.casefold() in seen
            or Room.objects.filter(property=prop, number__iexact=number).exists()
        ) and number not in duplicates:
            duplicates.append(number)
        seen.add(number.casefold())
        cleaned.append(number)
    if len(cleaned) > MAX_ROOMS_PER_TYPE:
        raise StayStateError("That is too many rooms for one type.", code="quantity_invalid")
    if duplicates:
        raise StayStateError(
            "Some room numbers are already used.",
            code="room_number_taken",
            details={"duplicates": duplicates, "numbers": duplicates},
        )
    return cleaned


def _next_room_numbers(prop: Property, count: int) -> list[str]:
    """Placeholder numbers ("Room 4", "Room 5") not yet used in the property."""
    taken = {n.lower() for n in Room.objects.filter(property=prop).values_list("number", flat=True)}
    result: list[str] = []
    candidate = 1
    while len(result) < count:
        number = f"Room {candidate}"
        if number.lower() not in taken:
            result.append(number)
            taken.add(number.lower())
        candidate += 1
    return result


def _create_rooms(
    *,
    unit: Unit,
    numbers: list[str],
    status: str = Room.Status.AVAILABLE,
    look: RoomLook | None = None,
) -> list[Room]:
    assert_room_capacity(unit.property, adding=len(numbers))
    look = look or first_look(unit)
    rooms = Room.objects.bulk_create(
        [
            Room(property_id=unit.property_id, unit=unit, look=look, number=number, status=status)
            for number in numbers
        ]
    )
    sync_spaces(unit)
    return rooms


def sync_unit_rooms(unit: Unit) -> Unit:
    """Make the room type's counts and switch match its numbered rooms."""
    counts = Room.objects.filter(unit=unit).aggregate(
        total=models.Count("id"),
        available=models.Count("id", filter=models.Q(status=Room.Status.AVAILABLE)),
    )
    total = int(counts["total"] or 0)
    switched_on = int(counts["available"] or 0)
    # A type always keeps at least one room (``delete_room`` refuses the last one). It stays in
    # search while any room is switched on: bookings take dates, not the whole type. The count
    # guests see is rooms free today, refreshed hourly as stays start and end.
    unit.quantity = total
    unit.available_count = inventory.free_today(unit) if switched_on else 0
    unit.is_active = switched_on > 0
    unit.save(update_fields=("quantity", "available_count", "is_active", "updated_at"))
    return unit


def _resize_unit_rooms(*, unit: Unit, quantity: int) -> None:
    """Add placeholder rooms, or remove rooms that are not booked (newest first)."""
    Unit.objects.select_for_update().filter(id=unit.id).first()
    rooms = list(Room.objects.select_for_update().filter(unit=unit).order_by("-created_at"))
    if quantity > len(rooms):
        status = Room.Status.AVAILABLE if unit.is_active else Room.Status.UNAVAILABLE
        _create_rooms(
            unit=unit,
            numbers=_next_room_numbers(unit.property, quantity - len(rooms)),
            status=status,
        )
        return
    surplus = len(rooms) - quantity
    held = set(inventory.active_holds(unit=unit).values_list("room_id", flat=True))
    removable = [room for room in rooms if room.id not in held][:surplus]
    if len(removable) < surplus:
        raise StayStateError(
            "Some of these rooms have bookings. Complete or cancel them before removing them.",
            code="quantity_below_booked",
        )
    Room.objects.filter(id__in=[room.id for room in removable]).delete()


def _switch_unit_rooms(*, unit: Unit, on: bool) -> None:
    """Switch every room of the type that is not booked on or off."""
    Unit.objects.select_for_update().filter(id=unit.id).first()
    source, target = (
        (Room.Status.UNAVAILABLE, Room.Status.AVAILABLE)
        if on
        else (Room.Status.AVAILABLE, Room.Status.UNAVAILABLE)
    )
    Room.objects.filter(unit=unit, status=source).update(status=target, updated_at=timezone.now())


def _own_room(*, room: Room, host: Any) -> None:
    _require_stay_capability(host)
    if room.property.host_id != host.id:
        raise PermissionError("Not your property.")


def _locked_room(room: Room) -> Room:
    # Lock the type first, then the room, so every change to a type's counts queues in one order.
    Unit.objects.select_for_update().filter(id=room.unit_id).first()
    return Room.objects.select_for_update().select_related("property", "unit").get(id=room.id)


@transaction.atomic
def add_room(
    *,
    unit: Unit,
    host: Any,
    number: str,
    available: bool = True,
    look_id: UUID | str | None = None,
    new_look_name: str | None = None,
    new_look_image_urls: list[str] | None = None,
    floor: str = "",
) -> Room:
    """The host adds one numbered room to a room type.

    The room either shares an existing look's photos (``look_id``; the type's first look when
    neither is given) or starts a new look with new photos (``new_look_name`` and
    ``new_look_image_urls``), which guests will see as its own card.
    """
    _require_stay_capability(host)
    if unit.property.host_id != host.id:
        raise PermissionError("Not your property.")
    from apps.stay.room_management import validate_floor  # noqa: PLC0415

    prop = Property.objects.select_for_update().get(id=unit.property_id)
    floor = validate_floor(prop, floor)
    unit = Unit.objects.select_for_update().select_related("property").get(id=unit.id)
    if Room.objects.filter(unit=unit).count() >= MAX_ROOMS_PER_TYPE:
        raise StayStateError("That is too many rooms for one type.", code="quantity_invalid")
    cleaned = _clean_room_number(number)
    _assert_room_number_free(prop=unit.property, number=cleaned)
    assert_room_capacity(prop, adding=1)
    if new_look_name is not None:
        look = create_look(
            unit=unit, host=host, name=new_look_name, image_urls=new_look_image_urls or []
        )
    elif look_id is not None:
        look = _look_of(unit=unit, look_id=look_id)
    else:
        look = first_look(unit)
    room = Room.objects.create(
        property_id=unit.property_id,
        unit=unit,
        look=look,
        number=cleaned,
        floor=floor,
        status=Room.Status.AVAILABLE if available else Room.Status.UNAVAILABLE,
    )
    sync_spaces(unit)
    sync_unit_rooms(unit)
    return room


# --- looks ----------------------------------------------------------------------------------

LOOK_NAME_MAX_LENGTH = 60


def first_look(unit: Unit) -> RoomLook:
    """The type's first look, created when the type has none yet (rows made before looks)."""
    look = RoomLook.objects.filter(unit=unit).order_by("display_order", "created_at").first()
    if look is None:
        look = RoomLook.objects.create(unit=unit, name="", display_order=0)
    return look


def _look_of(*, unit: Unit, look_id: UUID | str) -> RoomLook:
    look = RoomLook.objects.filter(id=_as_uuid(look_id), unit=unit).first()
    if look is None:
        raise StayStateError("That look isn't part of this room type.", code="look_mismatch")
    return look


def _clean_look_name(*, unit: Unit, name: str, exclude_id: UUID | None = None) -> str:
    cleaned = " ".join((name or "").split())
    if len(cleaned) > LOOK_NAME_MAX_LENGTH:
        raise StayStateError(
            f"Keep the look's name under {LOOK_NAME_MAX_LENGTH} characters.",
            code="look_name_too_long",
        )
    if cleaned:
        clash = RoomLook.objects.filter(unit=unit, name__iexact=cleaned)
        if exclude_id is not None:
            clash = clash.exclude(id=exclude_id)
        if clash.exists():
            raise StayStateError(
                f"This room type already has a look called {cleaned}.", code="look_name_taken"
            )
    return cleaned


def _own_unit(*, unit: Unit, host: Any) -> None:
    _require_stay_capability(host)
    if unit.property.host_id != host.id:
        raise PermissionError("Not your property.")


@transaction.atomic
def create_look(
    *, unit: Unit, host: Any, name: str, image_urls: list[str] | None = None
) -> RoomLook:
    """A new look for a room type, with its own photos.

    Every look after the first must be named: guests see "1 BHK" and "1 BHK · With balcony",
    and two cards both called "1 BHK" would leave them guessing.
    """
    _own_unit(unit=unit, host=host)
    Unit.objects.select_for_update().filter(id=unit.id).first()
    cleaned = _clean_look_name(unit=unit, name=name)
    existing = RoomLook.objects.filter(unit=unit).count()
    if existing == 0:
        # A type made before looks: its rooms and photos form the first look.
        first_look(unit)
        existing = 1
    if not cleaned:
        raise StayStateError(
            "Name this look so guests can tell it apart, for example With balcony.",
            code="look_name_required",
        )
    look = RoomLook.objects.create(unit=unit, name=cleaned, display_order=existing)
    for url in image_urls or []:
        add_unit_media(unit=unit, host=host, url=url, look=look)
    return look


@transaction.atomic
def rename_look(*, look: RoomLook, host: Any, name: str) -> RoomLook:
    unit = look.unit
    _own_unit(unit=unit, host=host)
    cleaned = _clean_look_name(unit=unit, name=name, exclude_id=look.id)
    if not cleaned and first_look(unit).id != look.id:
        raise StayStateError(
            "Name this look so guests can tell it apart, for example With balcony.",
            code="look_name_required",
        )
    look.name = cleaned
    look.save(update_fields=("name",))
    return look


@transaction.atomic
def delete_look(*, look: RoomLook, host: Any) -> None:
    """Remove an empty look and its photos. Move its rooms to another look first."""
    unit = look.unit
    _own_unit(unit=unit, host=host)
    Unit.objects.select_for_update().filter(id=unit.id).first()
    if Room.objects.filter(look=look).exists():
        raise StayStateError(
            "Move this look's rooms to another look before removing it.", code="look_has_rooms"
        )
    if RoomLook.objects.filter(unit=unit).count() <= 1:
        raise StayStateError("A room type needs at least one look.", code="last_look_of_type")
    look.delete()
    # The new first look may still be named; that is allowed. Renumber to keep order dense.
    for index, rest in enumerate(RoomLook.objects.filter(unit=unit).order_by("display_order")):
        if rest.display_order != index:
            rest.display_order = index
            rest.save(update_fields=("display_order",))


@transaction.atomic
def move_room(*, room: Room, host: Any, look_id: UUID | str) -> Room:
    """Give a room another look of its own type. Its status and booking are unchanged."""
    _own_room(room=room, host=host)
    room = _locked_room(room)
    room.look = _look_of(unit=room.unit, look_id=look_id)
    room.save(update_fields=("look", "updated_at"))
    return room


def look_display_name(*, unit: Unit, look: RoomLook | None) -> str:
    """ "1 BHK" for the first or only look, "1 BHK · With balcony" for a named other look."""
    if look is None or not look.name:
        return unit.name
    return f"{unit.name} · {look.name}"


def resolve_look(*, unit: Unit, look_id: UUID | str | None) -> RoomLook | None:
    """The guest's chosen look, checked to belong to the room type. ``None`` if not given."""
    if look_id is None:
        return None
    return _look_of(unit=unit, look_id=look_id)


@transaction.atomic
def rename_room(*, room: Room, host: Any, number: str) -> Room:
    _own_room(room=room, host=host)
    room = _locked_room(room)
    cleaned = _clean_room_number(number)
    _assert_room_number_free(prop=room.property, number=cleaned, exclude_room_id=room.id)
    room.number = cleaned
    room.save(update_fields=("number", "updated_at"))
    return room


@transaction.atomic
def set_room_available(*, room: Room, host: Any, available: bool) -> Room:
    """The ON / OFF switch for repairs or closures. Off stops new bookings; bookings the room
    already has stay, and the host is shown them."""
    _own_room(room=room, host=host)
    room = _locked_room(room)
    room.status = Room.Status.AVAILABLE if available else Room.Status.UNAVAILABLE
    room.save(update_fields=("status", "updated_at"))
    sync_unit_rooms(room.unit)
    return room


@transaction.atomic
def mark_room_booked(
    *,
    room: Room,
    host: Any,
    check_in: date,
    check_out: date | None,
    bed: int | None = None,
    occupant_name: str = "",
    guest_phone: str = "",
    visit: StayVisit | None = None,
    note: str = "",
) -> Room:
    """The host books a room directly: after a visit, or for an offline guest (a manual booking).

    Bookings that came through an enquiry go through ``confirm_enquiry`` instead, so the guest is
    told and the enquiry is closed as booked.
    """
    from apps.stay.bookings import book_visit, create_manual_booking  # noqa: PLC0415

    _own_room(room=room, host=host)
    if visit is not None:
        if visit.property_id != room.property_id:
            raise StayStateError("This visit is for another property.", code="visit_mismatch")
        book_visit(
            visit=visit, host=host, room_id=room.id, bed=bed, check_in=check_in, check_out=check_out
        )
    else:
        create_manual_booking(
            prop=room.property,
            host=host,
            guest_name=occupant_name,
            guest_phone=guest_phone,
            room_id=room.id,
            bed=bed,
            check_in=check_in,
            check_out=check_out,
            note=note,
        )
    sync_unit_rooms(room.unit)
    return Room.objects.get(id=room.id)


@transaction.atomic
def release_room(*, room: Room, host: Any) -> Room:
    """The guest moved out: complete the room's current stay, so it is free from today."""
    from apps.stay.bookings import complete  # noqa: PLC0415

    _own_room(room=room, host=host)
    today = timezone.localdate()
    current = inventory.overlapping(
        inventory.active_holds(room=room), today, today + timedelta(days=1)
    )
    holds = list(current.filter(check_in__lte=today))
    if not holds:
        raise StayStateError(f"{room.number} has no guest staying today.", code="room_not_booked")
    for hold in holds:
        complete(hold=hold)
    sync_unit_rooms(room.unit)
    return Room.objects.get(id=room.id)


@transaction.atomic
def delete_room(*, room: Room, host: Any) -> None:
    _own_room(room=room, host=host)
    room = _locked_room(room)
    if inventory.active_holds(room=room).exists():
        raise StayStateError(
            f"{room.number} has bookings. Complete or cancel them before removing it.",
            code="room_has_bookings",
        )
    if Room.objects.filter(unit_id=room.unit_id).count() <= 1:
        raise StayStateError(
            "A room type needs at least one room. Switch it off instead.",
            code="last_room_of_type",
        )
    spaces = StaySpace.objects.filter(room=room)
    if StayReservation.objects.filter(space__in=spaces).exists():
        raise StayStateError(
            f"{room.number} has booking history. Switch it off instead of removing it.",
            code="room_has_bookings",
        )
    unit = room.unit
    try:
        spaces.delete()
        room.delete()
    except ProtectedError as error:
        raise StayStateError(
            f"{room.number} has booking history. Switch it off instead of removing it.",
            code="room_has_bookings",
        ) from error
    sync_unit_rooms(unit)


def host_stay_summary(*, host: Any) -> dict[str, Any]:
    """The numbers at the top of the host's stays dashboard. Archived properties are left out."""
    today = timezone.localdate()
    properties = Property.objects.filter(host=host).exclude(
        listing_status=Property.ListingStatus.ARCHIVED
    )
    rooms = Room.objects.filter(property__in=properties).aggregate(
        total=models.Count("id"),
        on=models.Count("id", filter=models.Q(status=Room.Status.AVAILABLE)),
        unavailable=models.Count("id", filter=models.Q(status=Room.Status.UNAVAILABLE)),
    )
    # Booked today: a room switched on with a stay covering today.
    booked_today = (
        inventory.overlapping(
            inventory.active_holds(property__in=properties, room__status=Room.Status.AVAILABLE),
            today,
            today + timedelta(days=1),
        )
        .filter(check_in__lte=today)
        .values("room")
        .distinct()
        .count()
    )
    rooms["booked"] = booked_today
    rooms["available"] = max(int(rooms["on"] or 0) - booked_today, 0)
    reviews = StayReview.objects.filter(
        property__in=properties, status=StayReview.Status.PUBLISHED
    ).aggregate(count=models.Count("id"), average=models.Avg("rating"))
    average = reviews["average"]
    return {
        "total_properties": properties.count(),
        "live_properties": properties.filter(
            moderation_status=Property.ModerationStatus.APPROVED,
            listing_status=Property.ListingStatus.LIVE,
        ).count(),
        "total_rooms": int(rooms["total"] or 0),
        "total_beds": StaySpace.objects.filter(room__property__in=properties, kind="BED").count(),
        "total_bookings": StayReservation.objects.filter(property__in=properties)
        .exclude(status="CANCELLED")
        .count(),
        "available_rooms": int(rooms["available"] or 0),
        "booked_rooms": int(rooms["booked"] or 0),
        "unavailable_rooms": int(rooms["unavailable"] or 0),
        "review_count": int(reviews["count"] or 0),
        "average_rating": round(float(average), 1) if average is not None else None,
        "new_enquiries": StayEnquiry.objects.filter(
            property__host=host, status=StayEnquiry.Status.SUBMITTED
        ).count(),
        "pending_visits": StayVisit.objects.filter(
            property__host=host, status=StayVisit.Status.REQUESTED, visit_date__gte=today
        ).count(),
        "upcoming_visits": StayVisit.objects.filter(
            property__host=host, status=StayVisit.Status.ACCEPTED, visit_date__gte=today
        ).count(),
    }


def active_stay_subscription(host: Any) -> StaySubscription | None:
    now = timezone.now()
    return (
        StaySubscription.objects.select_related("plan")
        .filter(
            host=host,
            status__in=(StaySubscription.Status.ACTIVE, StaySubscription.Status.GRACE),
            starts_at__lte=now,
        )
        .filter(models.Q(ends_at__gt=now) | models.Q(grace_ends_at__gt=now))
        .order_by("-ends_at")
        .first()
    )


_active_stay_subscription = active_stay_subscription


def assert_stay_subscription_capacity(prop: Property) -> None:
    """Free hosts may have a few active properties; paid plans raise the limit."""
    assert_property_capacity(prop)


def plan_period_price(plan: StaySubscriptionPlan, period: str) -> tuple[int, int] | None:
    """(price before GST, days) of a plan for a period, or ``None`` when it is not sold so."""
    periods: dict[str, tuple[int | None, int]] = {
        StaySubscription.Period.MONTHLY: (plan.price_paise, int(plan.duration_days or 30)),
        StaySubscription.Period.QUARTERLY: (plan.quarterly_price_paise, 90),
        StaySubscription.Period.ANNUAL: (plan.annual_price_paise, 365),
    }
    price, days = periods.get(str(period), (None, 0))
    return None if price is None else (int(price), days)


def _period_days(sub: StaySubscription) -> int:
    if sub.period == StaySubscription.Period.TRIAL:
        from apps.stay.monetisation import get_settings  # noqa: PLC0415

        return int(get_settings().trial_days)
    found = plan_period_price(sub.plan, sub.period)
    return found[1] if found else int(sub.plan.duration_days or 30)


def trial_available(host: PartnerProfile) -> bool:
    """The free trial is offered once per owner account, and only while one is configured."""
    from apps.stay.monetisation import get_settings  # noqa: PLC0415

    row = get_settings()
    if row.trial_plan_id is None or not row.trial_days:
        return False
    return not StaySubscription.objects.filter(
        host=host, period=StaySubscription.Period.TRIAL
    ).exists()


@transaction.atomic
def start_stay_trial(*, host: PartnerProfile) -> StaySubscription:
    """Start the one free trial: the configured plan, at no charge, for the trial days.

    A host already on a paid plan keeps it; the trial is for trying a paid plan first.
    """
    from apps.stay.monetisation import get_settings  # noqa: PLC0415

    _require_stay_capability(host)
    PartnerProfile.objects.select_for_update().filter(pk=host.pk).first()
    row = get_settings()
    if row.trial_plan is None or not row.trial_days:
        raise StayStateError("There is no free trial right now.", code="trial_unavailable")
    if not trial_available(host):
        raise StayStateError("The free trial has already been used.", code="trial_used")
    if active_stay_subscription(host) is not None:
        raise StayStateError("You already have a plan running.", code="plan_already_active")
    now = timezone.now()
    sub = StaySubscription.objects.create(
        host=host,
        plan=row.trial_plan,
        period=StaySubscription.Period.TRIAL,
        status=StaySubscription.Status.ACTIVE,
        starts_at=now,
        ends_at=now + timedelta(days=int(row.trial_days)),
        grace_ends_at=now + timedelta(days=int(row.trial_days)),
    )
    from apps.stay.monetisation import _issue_included_slots  # noqa: PLC0415

    _issue_included_slots(sub)
    return sub


@transaction.atomic
def start_stay_subscription_purchase(
    *,
    host: PartnerProfile,
    plan: StaySubscriptionPlan,
    idempotency_key: str,
    period: str = StaySubscription.Period.MONTHLY,
) -> StaySubscription:
    _require_stay_capability(host)
    if not plan.is_active:
        raise StayStateError("This plan is no longer available.", code="plan_unavailable")
    found = plan_period_price(plan, period)
    if found is None:
        raise StayStateError("This plan is not sold for that period.", code="period_unavailable")
    existing = StaySubscription.objects.filter(
        host=host,
        plan=plan,
        period=period,
        status=StaySubscription.Status.PENDING_ACTIVATION,
        payment_attempt__status__in=(
            PaymentAttempt.Status.PROVIDER_PENDING,
            PaymentAttempt.Status.CREATED,
            PaymentAttempt.Status.AUTHORIZED,
        ),
    ).first()
    if existing is not None:
        return existing
    price = gst_breakup(found[0])
    attempt = initiate_standalone_payment_attempt(
        purpose=PaymentAttempt.Purpose.A9_STAY_SUBSCRIPTION,
        amount_paise=price["total_paise"],
        idempotency_key=f"stay-sub:{host.pk}:{idempotency_key}",
    )
    return StaySubscription.objects.create(
        host=host,
        plan=plan,
        period=period,
        payment_attempt=attempt,
        base_paise=price["base_paise"],
        gst_paise=price["gst_paise"],
    )


@transaction.atomic
def complete_stay_subscription_payment(*, payment_attempt_id: UUID | str) -> bool:
    """Activate a paid plan. Paying again while a plan runs (or is in grace) extends it.

    The days still left on the running plan carry over to the new one, so renewing early or in
    grace loses nothing, and the host's featured slots and their properties stay as they were.
    """
    from apps.stay.monetisation import (  # noqa: PLC0415
        _issue_included_slots,
        get_settings,
        move_included_slots,
    )

    sub = (
        StaySubscription.objects.select_for_update()
        .select_related("plan")
        .filter(payment_attempt_id=_as_uuid(payment_attempt_id))
        .first()
    )
    if sub is None or sub.status != StaySubscription.Status.PENDING_ACTIVATION:
        return False
    now = timezone.now()
    running = list(
        StaySubscription.objects.select_for_update()
        .filter(
            host_id=sub.host_id,
            status__in=(StaySubscription.Status.ACTIVE, StaySubscription.Status.GRACE),
        )
        .exclude(id=sub.id)
    )
    # Paid days still left carry over; a trial's free days do not stack onto a paid plan.
    carried_from = max(
        (
            r.ends_at
            for r in running
            if r.ends_at and r.ends_at > now and r.period != StaySubscription.Period.TRIAL
        ),
        default=now,
    )
    sub.status = StaySubscription.Status.ACTIVE
    sub.starts_at = now
    sub.ends_at = carried_from + timedelta(days=_period_days(sub))
    sub.grace_ends_at = sub.ends_at + timedelta(days=get_settings().grace_days)
    sub.save(update_fields=("status", "starts_at", "ends_at", "grace_ends_at", "updated_at"))
    for old in running:
        move_included_slots(old=old, new=sub)
        old.status = StaySubscription.Status.EXPIRED
        old.save(update_fields=("status", "updated_at"))
    _issue_included_slots(sub)
    from apps.stay.documents import issue_stay_invoice  # noqa: PLC0415

    issue_stay_invoice(sub)
    return True


def _notify_subscription(sub: StaySubscription, *, template_code: str) -> None:
    try:
        request_notification(
            recipient_id=sub.host.user_id,
            purpose=f"stay.subscription.{template_code}",
            channel=NotificationIntent.Channel.IN_APP,
            audience=NotificationIntent.Audience.PARTNER,
            template_code=template_code,
            context={"plan_name": sub.plan.name},
            idempotency_key=f"{template_code}:{sub.id}",
        )
    except Exception:
        logger.exception("Failed to queue stay plan notice %s", template_code)


@transaction.atomic
def expire_stay_subscriptions() -> int:
    """ACTIVE -> GRACE at the end date; GRACE -> EXPIRED when grace ends.

    Expiry ends the plan's included featured slots and pauses the properties above the free
    limit, keeping the oldest ones live. Nothing is deleted; upgrading again lets the host
    resume them. Purchased slots keep their own end dates.
    """
    from apps.stay.monetisation import get_settings, pause_properties_over_limit  # noqa: PLC0415

    now = timezone.now()
    grace_days = get_settings().grace_days
    grace_subs = list(
        StaySubscription.objects.select_for_update()
        .select_related("host", "plan")
        .filter(status=StaySubscription.Status.ACTIVE, ends_at__lte=now)
    )
    for sub in grace_subs:
        sub.status = StaySubscription.Status.GRACE
        if not sub.grace_ends_at:
            sub.grace_ends_at = (sub.ends_at or now) + timedelta(days=grace_days)
        sub.save(update_fields=("status", "grace_ends_at", "updated_at"))
        if sub.grace_ends_at > now:
            # With no grace period the plan ends at once below; one "back on free" notice.
            _notify_subscription(sub, template_code="stay_subscription_grace")

    expired_subs = list(
        StaySubscription.objects.select_for_update()
        .select_related("host", "plan")
        .filter(status=StaySubscription.Status.GRACE, grace_ends_at__lte=now)
    )
    for sub in expired_subs:
        sub.status = StaySubscription.Status.EXPIRED
        sub.save(update_fields=("status", "updated_at"))
        sub.featured_slots.filter(status=StayFeaturedSlot.Status.ACTIVE).update(
            status=StayFeaturedSlot.Status.EXPIRED, property=None, updated_at=now
        )
        pause_properties_over_limit(sub.host)
        _notify_subscription(sub, template_code="stay_subscription_expired")
    return len(grace_subs) + len(expired_subs)

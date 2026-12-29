"""A9 stay domain — enquiry-first Property/Unit MVP. Not Booking / FulfilmentUnit."""

from __future__ import annotations

import builtins
import uuid
from typing import Any

from django.conf import settings
from django.contrib.postgres.constraints import ExclusionConstraint
from django.contrib.postgres.fields import DateRangeField, RangeOperators
from django.db import models
from django.utils import timezone

from apps.foundation.slugs import slug_base, unique_slug
from apps.foundation.storage_paths import (
    stay_ad_upload_to as _unified_stay_ad_upload_to,
)
from apps.foundation.storage_paths import (
    stay_review_upload_to as _unified_stay_review_upload_to,
)
from apps.locations.pins import pin_constraints


def stay_ad_upload_to(instance: models.Model, filename: str) -> str:
    return _unified_stay_ad_upload_to(instance, filename)


def stay_review_upload_to(instance: models.Model, filename: str) -> str:
    return _unified_stay_review_upload_to(instance, filename)


#: Who a property is for, as the first word of its public title ("Boys PG in Gachibowli").
_AUDIENCE_WORDS = {
    "BACHELOR_MALE": "Boys",
    "MALE": "Boys",
    "BOYS": "Boys",
    "BACHELOR_FEMALE": "Girls",
    "FEMALE": "Girls",
    "GIRLS": "Girls",
    "FAMILY": "Family",
}


def public_title(prop: Property) -> str:
    """The name guests see before unlocking the owner's contact: kind of stay and area.

    The host's own title can carry the building or owner name, so it is shown only after an
    unlock. This is derived, never stored, so it follows edits to the category or area.
    """
    kind = ""
    if prop.variant_id:
        service = getattr(prop.variant, "service", None)
        kind = str(getattr(service, "name", "") or getattr(prop.variant, "name", "") or "")
    kind = kind.strip() or "Stay"
    fields = prop.structured_fields if isinstance(prop.structured_fields, dict) else {}
    audience = _AUDIENCE_WORDS.get(str(fields.get("tenant_preference") or "").strip().upper(), "")
    area = (prop.location_text or "").split(",")[0].strip()
    title = f"{audience} {kind}".strip()
    return f"{title} in {area}" if area else title


class Property(models.Model):
    class ModerationStatus(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        REMOVED = "REMOVED", "Removed"

    class ListingStatus(models.TextChoices):
        """The host's own switch, independent of moderation.

        Pausing hides a property from guests without losing anything; existing bookings continue.
        Archiving is the soft delete: hidden from guests and tucked away for the host, restorable.
        Operations' ``REMOVED`` stays a separate moderation state the host cannot undo.
        """

        LIVE = "LIVE", "Live"
        PAUSED = "PAUSED", "Paused"
        ARCHIVED = "ARCHIVED", "Archived"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    host = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="stay_properties"
    )
    variant = models.ForeignKey(
        "catalog.ServiceVariant", on_delete=models.PROTECT, related_name="stay_properties"
    )
    title = models.CharField(max_length=180)
    #: The page address: /stays/<slug>. Set once on first save; never follows title edits.
    slug = models.SlugField(max_length=100, unique=True, editable=False)
    description = models.TextField(blank=True)
    location_text = models.CharField(max_length=180, blank=True)
    #: The full street address. Private: a guest sees it only after unlocking the owner's
    #: contact (`StayContactUnlock`). ``location_text`` stays the public area name.
    address = models.CharField(max_length=300, blank=True, default="")
    #: The host's map pin. Both or neither; a property from before pins existed has neither.
    #: Guests see it only rounded to an area (`apps.locations.pins.AREA_DECIMALS`): the public
    #: listing names the area and city, never the building.
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    moderation_status = models.CharField(
        max_length=16, choices=ModerationStatus.choices, default=ModerationStatus.DRAFT
    )
    moderation_reason = models.CharField(max_length=480, blank=True)
    listing_status = models.CharField(
        max_length=12, choices=ListingStatus.choices, default=ListingStatus.LIVE
    )
    structured_fields = models.JSONField(default=dict, blank=True)
    managed_floors = models.JSONField(default=list, blank=True)
    custom_amenities = models.JSONField(default=list, blank=True)
    cancellation_policy_text = models.TextField(blank=True, default="")
    house_rules = models.TextField(blank=True, default="")
    min_stay_nights = models.PositiveSmallIntegerField(default=1)
    available_from = models.DateField(null=True, blank=True)
    available_until = models.DateField(null=True, blank=True)
    #: The host's switch for "Schedule a visit". Guests can only ask for a visit when this is on
    #: and the property has at least one visiting slot.
    visits_enabled = models.BooleanField(default=True)
    #: When the owner agreed that customers who unlock this listing may see their name, number
    #: and address. A listing cannot go live without it, and withdrawing it takes the listing down.
    contact_consent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "properties"
        constraints = [
            *pin_constraints(prefix="stay_property", latitude="latitude", longitude="longitude"),
        ]

    def __str__(self) -> str:
        return self.title

    def save(self, *args: Any, **kwargs: Any) -> None:
        # A readable, stable web address, set once (see apps.foundation.slugs). Built from the
        # public title, never the property's real name: the name is shown only after unlock.
        if not self.slug:
            base = slug_base(public_title(self), "", fallback="stay")
            self.slug = unique_slug(type(self), base, exclude_pk=self.pk)
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = {*kwargs["update_fields"], "slug"}
        super().save(*args, **kwargs)

    @property
    def public_state(self) -> str:
        """``PUBLISHED`` only when Operations allows it *and* the host has it switched on."""
        if self.moderation_status == self.ModerationStatus.APPROVED:
            hidden_by_host: dict[str, str] = {
                str(self.ListingStatus.PAUSED): "PAUSED",
                str(self.ListingStatus.ARCHIVED): "ARCHIVED",
            }
            return hidden_by_host.get(str(self.listing_status), "PUBLISHED")
        not_live: dict[str, str] = {
            str(self.ModerationStatus.PENDING): "PENDING_REVIEW",
            str(self.ModerationStatus.REJECTED): "REJECTED",
            str(self.ModerationStatus.REMOVED): "REMOVED",
        }
        return not_live.get(str(self.moderation_status), "DRAFT")


class Unit(models.Model):
    """A room type in a property: identical rooms (or beds) sold at one rate.

    Guests see one card per room type. The host manages each physical room under it as a
    :class:`Room` with its own number ("Room 101") and status. ``quantity``, ``available_count``
    and ``is_active`` are kept in step with those rooms by ``services.sync_unit_rooms``: a type
    with no available room is inactive and drops out of guest search on its own.
    ``max_guests`` is how many guests one booking of this room may bring; ``sharing_count``
    describes how many people share the room.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.CASCADE, related_name="units")
    name = models.CharField(max_length=120)
    # A configuration remains a priced, bookable Unit. The first configuration is the
    # root; siblings share its room type without changing existing booking references.
    room_type = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT, related_name="configurations"
    )
    configuration_name = models.CharField(max_length=60, blank=True, default="")
    sharing_count = models.PositiveSmallIntegerField(default=1)
    quantity = models.PositiveSmallIntegerField(default=1)
    #: Rooms of this type a guest can ask for right now (status AVAILABLE).
    available_count = models.PositiveSmallIntegerField(default=1)
    max_guests = models.PositiveSmallIntegerField(default=1)
    nightly_rate_paise = models.PositiveIntegerField()
    prices = models.JSONField(default=list)
    price_basis = models.CharField(
        max_length=8, choices=[("PER_BED", "Per bed"), ("PER_ROOM", "Per room")], default="PER_ROOM"
    )
    deposit_paise = models.PositiveIntegerField(null=True, blank=True)
    custom_features = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    attributes = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("name",)
        constraints = [
            models.CheckConstraint(
                condition=models.Q(quantity__gte=0),
                name="stay_unit_quantity_positive",
            ),
            models.CheckConstraint(
                condition=models.Q(max_guests__gte=1), name="stay_unit_max_guests_positive"
            ),
            models.CheckConstraint(
                condition=models.Q(price_basis__in=("PER_BED", "PER_ROOM")),
                name="stay_unit_price_basis_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(prices__0__isnull=False, prices__5__isnull=True),
                name="stay_unit_prices_count_valid",
            ),
        ]

    def __str__(self) -> str:
        return self.name


class RoomLook(models.Model):
    """A look of a room type: the photos some of its rooms share.

    "1 BHK" may have rooms 101-103 that look one way and 104-105 that look another. Each look
    has its own photos and is shown to guests as its own card ("1 BHK", "1 BHK · With balcony"),
    with the type's price. Every room belongs to exactly one look. The first look of a type may
    be unnamed; every other look needs a name, so guests can tell the cards apart.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    unit = models.ForeignKey(Unit, on_delete=models.CASCADE, related_name="looks")
    name = models.CharField(max_length=60, blank=True, default="")
    display_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("display_order", "created_at")

    def __str__(self) -> str:
        return self.name or "Main look"


class Room(models.Model):
    """One physical room (or bed) of a room type, numbered by the host: "Room 101".

    Guests never see room numbers; they see the type and how many are available. The host turns
    each room on or off, and marks it Booked once a guest has agreed. Booking a room takes it out
    of the type's available count; when none is left the type stops appearing to guests.
    """

    class Status(models.TextChoices):
        AVAILABLE = "AVAILABLE", "Available"
        #: The host switched it off (repairs, kept for family, ...). Not shown to guests.
        UNAVAILABLE = "UNAVAILABLE", "Not available"
        BOOKED = "BOOKED", "Booked"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    #: Denormalised from ``unit`` so room numbers can be unique per property.
    property = models.ForeignKey(Property, on_delete=models.CASCADE, related_name="rooms")
    unit = models.ForeignKey(Unit, on_delete=models.CASCADE, related_name="rooms")
    #: Which of the type's looks (photo sets) this room has. Always one of ``unit``'s looks.
    look = models.ForeignKey(RoomLook, on_delete=models.PROTECT, related_name="rooms")
    number = models.CharField(max_length=40)
    floor = models.CharField(max_length=60, blank=True, default="")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.AVAILABLE)
    #: Who is in the room, for the host's own reference. Filled from the enquiry or visit.
    occupant_name = models.CharField(max_length=120, blank=True, default="")
    booked_enquiry = models.ForeignKey(
        "StayEnquiry",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="booked_rooms",
    )
    booked_visit = models.ForeignKey(
        "StayVisit",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="booked_rooms",
    )
    booked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("created_at", "number")
        constraints = [
            models.UniqueConstraint(
                fields=("property", "number"), name="stay_room_number_unique_per_property"
            ),
        ]

    def __str__(self) -> str:
        return self.number


class StayEnquiry(models.Model):
    class Status(models.TextChoices):
        SUBMITTED = "SUBMITTED", "Submitted"
        RESPONDED = "RESPONDED", "Responded"
        DECLINED = "DECLINED", "Declined"
        WITHDRAWN = "WITHDRAWN", "Withdrawn"
        EXPIRED = "EXPIRED", "Expired"
        CONFIRMED = "CONFIRMED", "Confirmed"
        CANCELLED = "CANCELLED", "Cancelled"
        #: The stay happened and is over (the host completed it, or its move-out passed).
        COMPLETED = "COMPLETED", "Completed"
        #: The host marked it booked, but the guest never moved in.
        NO_SHOW = "NO_SHOW", "No show"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.PROTECT, related_name="enquiries")
    unit = models.ForeignKey(
        Unit, null=True, blank=True, on_delete=models.PROTECT, related_name="enquiries"
    )
    #: The look the guest picked, when the type has several. Tells the host which kind of room.
    look = models.ForeignKey(
        RoomLook, null=True, blank=True, on_delete=models.SET_NULL, related_name="enquiries"
    )
    unit_reservation = models.OneToOneField(
        "UnitReservation",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="enquiry",
    )
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="stay_enquiries"
    )
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.SUBMITTED)
    check_in = models.DateField()
    check_out = models.DateField()
    guest_count = models.PositiveSmallIntegerField(default=1)
    adults = models.PositiveSmallIntegerField(default=1)
    children = models.PositiveSmallIntegerField(default=0)
    nights = models.PositiveIntegerField(default=1)
    #: How long the guest asked for, in ``price_period`` units ("3" months or "4" nights).
    #: Recorded on the enquiry so the host sees what the guest asked even if the category's
    #: pricing unit changes later. 0 on enquiries made before this was asked.
    stay_length = models.PositiveSmallIntegerField(default=0)
    price_period = models.CharField(max_length=8, blank=True, default="")
    #: An estimate for the guest (rate times length). Stays take no payment.
    total_quote_paise = models.PositiveBigIntegerField(default=0)
    message = models.TextField(blank=True)
    host_response = models.TextField(blank=True)
    responded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "stay enquiries"
        indexes = [models.Index(fields=("-created_at",), name="stay_enquiry_created_idx")]

    def __str__(self) -> str:
        return f"stay-enquiry:{self.pk}"


class VisitSlot(models.Model):
    """A weekly visiting window the host offers for one property, e.g. Saturday 5 to 6 PM.

    Slots of one property never overlap on the same weekday (enforced in services). Several
    guests may ask for the same slot; the host accepts or declines each one.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.CASCADE, related_name="visit_slots")
    #: 0 = Monday ... 6 = Sunday, matching ``date.weekday()``.
    weekday = models.PositiveSmallIntegerField()
    start_time = models.TimeField()
    end_time = models.TimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("weekday", "start_time")
        constraints = [
            models.CheckConstraint(
                condition=models.Q(weekday__lte=6), name="stay_visit_slot_weekday_range"
            ),
            models.CheckConstraint(
                condition=models.Q(end_time__gt=models.F("start_time")),
                name="stay_visit_slot_ends_after_start",
            ),
            models.UniqueConstraint(
                fields=("property", "weekday", "start_time"),
                name="stay_visit_slot_unique_start",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.weekday} {self.start_time}-{self.end_time}"


class VisitBlockedDate(models.Model):
    """A day the host takes no visits (a holiday), whatever the weekly slots say."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(
        Property, on_delete=models.CASCADE, related_name="visit_blocked_dates"
    )
    date = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("date",)
        constraints = [
            models.UniqueConstraint(
                fields=("property", "date"), name="stay_visit_blocked_date_unique"
            ),
        ]

    def __str__(self) -> str:
        return str(self.date)


class StayVisit(models.Model):
    """A guest asks to see a property in one of the host's visiting slots.

    The slot's day and times are copied onto the visit, so a host editing their hours later
    never moves a visit somebody already asked for.
    """

    class Status(models.TextChoices):
        REQUESTED = "REQUESTED", "Requested"
        ACCEPTED = "ACCEPTED", "Accepted"
        DECLINED = "DECLINED", "Not accepted"
        CANCELLED = "CANCELLED", "Cancelled"
        EXPIRED = "EXPIRED", "Expired"
        #: The guest booked a room after the visit, stayed, and the stay is over.
        COMPLETED = "COMPLETED", "Completed"
        #: The guest booked a room after the visit but never moved in.
        NO_SHOW = "NO_SHOW", "No show"

    class DeclineReason(models.TextChoices):
        ROOM_UNAVAILABLE = "ROOM_UNAVAILABLE", "Room unavailable"
        DATE_MISMATCH = "DATE_MISMATCH", "Date doesn't match"
        ALREADY_OCCUPIED = "ALREADY_OCCUPIED", "Already occupied"
        OTHER = "OTHER", "Other"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.PROTECT, related_name="visits")
    unit = models.ForeignKey(
        Unit, null=True, blank=True, on_delete=models.SET_NULL, related_name="visits"
    )
    look = models.ForeignKey(
        RoomLook, null=True, blank=True, on_delete=models.SET_NULL, related_name="visits"
    )
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="stay_visits"
    )
    slot = models.ForeignKey(
        VisitSlot, null=True, blank=True, on_delete=models.SET_NULL, related_name="visits"
    )
    visit_date = models.DateField()
    start_time = models.TimeField()
    end_time = models.TimeField()
    message = models.TextField(blank=True, default="")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.REQUESTED)
    #: Optional. Guests see a reason only when the host chose one.
    decline_reason = models.CharField(
        max_length=20, choices=DeclineReason.choices, blank=True, default=""
    )
    decline_note = models.CharField(max_length=240, blank=True, default="")
    #: Persistent proof of the owner's booking decision, retained when the room is released.
    booked_at = models.DateTimeField(null=True, blank=True)
    responded_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=("property", "visit_date", "status"))]
        constraints = [
            # One open visit per guest, property and day; a declined or cancelled one may be
            # asked again.
            models.UniqueConstraint(
                fields=("customer", "property", "visit_date"),
                condition=models.Q(status__in=("REQUESTED", "ACCEPTED")),
                name="stay_visit_one_open_per_day",
            ),
        ]

    def __str__(self) -> str:
        return str(self.id)


class StayModerationEvent(models.Model):
    class Action(models.TextChoices):
        SUBMITTED = "SUBMITTED", "Submitted"
        #: Went live on publish without review (enquiry mode, or a trusted paid-stays host).
        PUBLISHED = "PUBLISHED", "Published"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        REMOVED = "REMOVED", "Removed"
        REINSTATED = "REINSTATED", "Reinstated"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(
        Property, on_delete=models.PROTECT, related_name="moderation_events"
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT
    )
    action = models.CharField(max_length=20, choices=Action.choices)
    reason = models.CharField(max_length=480, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f"stay-moderation:{self.property_id}:{self.pk}"


class PropertyMedia(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.CASCADE, related_name="media")
    url = models.URLField(max_length=1024)
    caption = models.CharField(max_length=240, blank=True)
    display_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("display_order", "created_at")

    def __str__(self) -> str:
        return self.caption or f"media:{self.pk}"

    @builtins.property
    def image_url(self) -> str:
        return self.url

    @builtins.property
    def sort_order(self) -> int:
        return self.display_order


class UnitMedia(models.Model):
    """A photo of one room type ("Deluxe room", "2-sharing"), shown on that room's card.

    The property's own photos (``PropertyMedia``) show the building and common areas;
    these show what the guest's room looks like.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    unit = models.ForeignKey(Unit, on_delete=models.CASCADE, related_name="media")
    #: The look these photos show. Guests see each look's photos on its own card.
    look = models.ForeignKey(RoomLook, on_delete=models.CASCADE, related_name="media")
    url = models.URLField(max_length=1024)
    display_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("display_order", "created_at")

    def __str__(self) -> str:
        return self.url


class StayPhotoUpload(models.Model):
    """Partner-uploaded stay photo stored on the platform before it is attached."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    partner = models.ForeignKey(
        "partners.PartnerProfile",
        on_delete=models.CASCADE,
        related_name="stay_photo_uploads",
    )
    stored_file = models.FileField(upload_to=stay_ad_upload_to)
    original_name = models.CharField(max_length=180)
    content_type = models.CharField(max_length=80)
    size_bytes = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return self.original_name


class StayReviewPhoto(models.Model):
    """A photo a guest uploaded for a review. Reviews may attach only their author's uploads."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="stay_review_photos",
    )
    stored_file = models.FileField(upload_to=stay_review_upload_to)
    original_name = models.CharField(max_length=180)
    content_type = models.CharField(max_length=80)
    size_bytes = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return self.original_name


class StayReview(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.PROTECT, related_name="reviews")
    enquiry = models.ForeignKey(
        StayEnquiry, null=True, blank=True, on_delete=models.SET_NULL, related_name="reviews"
    )
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="stay_reviews"
    )

    class Status(models.TextChoices):
        PUBLISHED = "PUBLISHED", "Published"
        #: Not shown and not counted: its booking was cancelled or a no-show, or Ops hid it.
        HIDDEN = "HIDDEN", "Hidden"

    rating = models.PositiveSmallIntegerField()
    body = models.TextField(blank=True)
    comment = models.TextField(blank=True)
    image_urls = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PUBLISHED)
    hidden_reason = models.CharField(max_length=240, blank=True, default="")
    hidden_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=("property", "status"), name="stay_review_property_status")]
        constraints = [
            models.UniqueConstraint(
                fields=["customer", "enquiry"],
                condition=models.Q(enquiry__isnull=False),
                name="unique_customer_enquiry_stay_review",
            ),
        ]

    def __str__(self) -> str:
        return str(self.id)

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self.body and self.comment:
            self.body = self.comment
        elif not self.comment and self.body:
            self.comment = self.body
        super().save(*args, **kwargs)


class StayManualBooking(models.Model):
    """A guest the host booked directly: a walk-in, a phone call, a booking made elsewhere.

    The guest needs no account and is never messaged. Money the host collects stays outside
    VSolve. The room and dates live on the booking's :class:`StayInventoryHold`.
    """

    class Status(models.TextChoices):
        BOOKED = "BOOKED", "Booked"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"
        NO_SHOW = "NO_SHOW", "No show"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.PROTECT, related_name="manual_bookings")
    guest_name = models.CharField(max_length=120)
    guest_phone = models.CharField(max_length=20)
    note = models.CharField(max_length=480, blank=True, default="")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.BOOKED)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"manual-booking:{self.pk}"


class StayInventoryHold(models.Model):
    """One room, or one bed of a shared room, taken for a date range by an offline booking.

    The single record of who has a room when, for enquiry, visit and manual bookings. Paid
    online reservations keep their own dated record; ``apps.stay.inventory`` reads both under one
    lock, so no source can take a room another holds. ``check_out`` is exclusive (a guest leaving
    on the 20th and one arriving on the 20th do not clash) and empty for an open-ended monthly
    stay. A released hold keeps its dates as the booking's history.
    """

    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        RELEASED = "RELEASED", "Released"

    class Source(models.TextChoices):
        ENQUIRY = "ENQUIRY", "Enquiry"
        VISIT = "VISIT", "Visit"
        MANUAL = "MANUAL", "Manual"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.PROTECT, related_name="holds")
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="holds")
    room = models.ForeignKey(Room, on_delete=models.PROTECT, related_name="holds")
    #: 1-based bed in a shared room ("Bed A" is 1). Empty means the whole room.
    bed = models.PositiveSmallIntegerField(null=True, blank=True)
    check_in = models.DateField()
    check_out = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    source = models.CharField(max_length=10, choices=Source.choices)
    enquiry = models.ForeignKey(
        StayEnquiry, null=True, blank=True, on_delete=models.PROTECT, related_name="holds"
    )
    visit = models.ForeignKey(
        StayVisit, null=True, blank=True, on_delete=models.PROTECT, related_name="holds"
    )
    manual = models.OneToOneField(
        StayManualBooking, null=True, blank=True, on_delete=models.PROTECT, related_name="hold"
    )
    #: Who is staying, for the host's own reference.
    guest_name = models.CharField(max_length=120, blank=True, default="")
    #: Carried over from before dated bookings: the host should set the real dates.
    needs_dates = models.BooleanField(default=False)
    ending_reminder_sent_at = models.DateTimeField(null=True, blank=True)
    review_requested_at = models.DateTimeField(null=True, blank=True)
    released_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("check_in", "created_at")
        indexes = [
            models.Index(fields=("room", "status", "check_in"), name="stay_hold_room_status"),
            models.Index(fields=("property", "status"), name="stay_hold_property_status"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(source="ENQUIRY", enquiry__isnull=False, visit__isnull=True)
                    & models.Q(manual__isnull=True)
                )
                | (
                    models.Q(source="VISIT", visit__isnull=False, enquiry__isnull=True)
                    & models.Q(manual__isnull=True)
                )
                | (
                    models.Q(source="MANUAL", manual__isnull=False, enquiry__isnull=True)
                    & models.Q(visit__isnull=True)
                ),
                name="stay_hold_one_source",
            ),
            models.CheckConstraint(
                condition=models.Q(check_out__isnull=True)
                | models.Q(check_out__gt=models.F("check_in")),
                name="stay_hold_dates_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(bed__isnull=True) | models.Q(bed__gte=1),
                name="stay_hold_bed_positive",
            ),
            # Backstops for the room lock in ``inventory.hold_inventory``: the same whole room, or
            # the same bed, is never held twice for overlapping dates. A bed against the whole
            # room cannot be written as a constraint; the lock covers that.
            ExclusionConstraint(
                name="stay_hold_whole_room_no_overlap",
                expressions=[
                    ("room", RangeOperators.EQUAL),
                    (
                        models.Func(
                            models.F("check_in"),
                            models.F("check_out"),
                            models.Value("[)"),
                            function="DATERANGE",
                            output_field=DateRangeField(),
                        ),
                        RangeOperators.OVERLAPS,
                    ),
                ],
                condition=models.Q(status="ACTIVE", bed__isnull=True),
            ),
            ExclusionConstraint(
                name="stay_hold_bed_no_overlap",
                expressions=[
                    ("room", RangeOperators.EQUAL),
                    ("bed", RangeOperators.EQUAL),
                    (
                        models.Func(
                            models.F("check_in"),
                            models.F("check_out"),
                            models.Value("[)"),
                            function="DATERANGE",
                            output_field=DateRangeField(),
                        ),
                        RangeOperators.OVERLAPS,
                    ),
                ],
                condition=models.Q(status="ACTIVE", bed__isnull=False),
            ),
        ]

    def __str__(self) -> str:
        return f"hold:{self.pk}"


class UnitReservation(models.Model):
    """Day-granular hold on a unit. Overlap enforced via select_for_update in services."""

    class Status(models.TextChoices):
        HELD = "HELD", "Held"
        CONFIRMED = "CONFIRMED", "Confirmed"
        RELEASED = "RELEASED", "Released"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="reservations")
    check_in = models.DateField()
    check_out = models.DateField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.HELD)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("unit", "status", "check_in", "check_out")),
        ]

    def __str__(self) -> str:
        return str(self.id)


class StayReservation(models.Model):
    """Paid reservation on a property unit. Created after payment capture."""

    class Status(models.TextChoices):
        AWAITING_APPROVAL = "AWAITING_APPROVAL", "Awaiting owner approval"
        HELD = "HELD", "Held (awaiting payment)"
        PAYMENT_PENDING = "PAYMENT_PENDING", "Payment pending"
        CONFIRMED = "CONFIRMED", "Confirmed"
        CHECKED_IN = "CHECKED_IN", "Checked in"
        CHECKED_OUT = "CHECKED_OUT", "Checked out"
        CANCELLED = "CANCELLED", "Cancelled"
        NO_SHOW = "NO_SHOW", "No show"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property = models.ForeignKey(Property, on_delete=models.PROTECT, related_name="reservations")
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="stay_reservations")
    unit_reservation = models.OneToOneField(
        UnitReservation, on_delete=models.PROTECT, related_name="stay_reservation"
    )
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="stay_reservations"
    )
    payment_attempt = models.ForeignKey(
        "commerce.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="stay_reservations",
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.HELD)
    check_in = models.DateField()
    check_out = models.DateField()
    guest_count = models.PositiveSmallIntegerField(default=1)
    nights = models.PositiveIntegerField(default=1)
    total_paise = models.PositiveIntegerField(default=0)
    space = models.ForeignKey("StaySpace", null=True, blank=True, on_delete=models.PROTECT)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    price_period = models.CharField(max_length=8, blank=True)
    stay_length = models.PositiveIntegerField(default=1)
    guest_name = models.CharField(max_length=120, blank=True)
    guest_phone = models.CharField(max_length=32, blank=True)
    deposit_paise = models.PositiveIntegerField(default=0)
    deposit_deduction_paise = models.PositiveIntegerField(default=0)
    deposit_deduction_reason = models.CharField(max_length=240, blank=True)
    due_now_paise = models.PositiveIntegerField(default=0)
    request_key = models.UUIDField(null=True, blank=True, unique=True)
    checked_in_at = models.DateTimeField(null=True, blank=True)
    checked_out_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.CharField(max_length=240, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=models.Q(total_paise__gt=0),
                name="stay_reservation_positive_total",
            ),
            models.CheckConstraint(
                condition=models.Q(space__isnull=True)
                | (
                    models.Q(starts_at__isnull=False, ends_at__isnull=False)
                    & models.Q(ends_at__gt=models.F("starts_at"))
                    & models.Q(due_now_paise__gt=0)
                    & models.Q(due_now_paise__gte=models.F("deposit_paise"))
                ),
                name="stay_allocated_booking_valid",
            ),
        ]
        indexes = [models.Index(fields=("-created_at",), name="stay_reservation_created_idx")]

    def __str__(self) -> str:
        return str(self.id)


class StaySpace(models.Model):
    """A named bookable room, whole unit or bed, below a property floor and room."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    room = models.ForeignKey(Room, on_delete=models.PROTECT, related_name="spaces")
    label = models.CharField(max_length=80)
    kind = models.CharField(
        max_length=8, choices=[("ROOM", "Room"), ("UNIT", "Whole unit"), ("BED", "Bed")]
    )
    rates = models.JSONField(default=dict)
    capacity = models.PositiveSmallIntegerField(default=1)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("room__floor", "room__number", "label")
        constraints = [
            models.UniqueConstraint(fields=("room", "label"), name="stay_space_room_label_unique"),
            models.CheckConstraint(
                condition=models.Q(capacity__gte=1), name="stay_space_capacity_positive"
            ),
        ]

    def __str__(self) -> str:
        return self.label


class StaySubscriptionPlan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.SlugField(max_length=80, unique=True)
    name = models.CharField(max_length=120)
    #: The monthly price, before GST.
    price_paise = models.PositiveBigIntegerField()
    duration_days = models.PositiveSmallIntegerField(default=30)
    #: Prices for 3 and 12 months, before GST. Null: the plan is not sold for that period.
    quarterly_price_paise = models.PositiveBigIntegerField(null=True, blank=True)
    annual_price_paise = models.PositiveBigIntegerField(null=True, blank=True)
    max_properties = models.PositiveSmallIntegerField(default=2)  # 0 = unlimited
    #: Rooms across all the host's live properties, counted apart from properties. 0 = unlimited.
    max_rooms = models.PositiveSmallIntegerField(default=0)
    #: Featured slots that come with the plan and end with it (after its grace period).
    included_featured_slots = models.PositiveSmallIntegerField(default=0)
    capabilities = models.JSONField(default=list, blank=True)
    details = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("price_paise", "id")

    def __str__(self) -> str:
        return self.name


class StaySubscription(models.Model):
    class Status(models.TextChoices):
        PENDING_ACTIVATION = "PENDING_ACTIVATION", "Pending activation"
        ACTIVE = "ACTIVE", "Active"
        GRACE = "GRACE", "Grace period"
        EXPIRED = "EXPIRED", "Expired"
        CANCELLED = "CANCELLED", "Cancelled"

    class Period(models.TextChoices):
        MONTHLY = "MONTHLY", "Monthly"
        QUARTERLY = "QUARTERLY", "Quarterly"
        ANNUAL = "ANNUAL", "Annual"
        #: The one free introductory trial an owner may take.
        TRIAL = "TRIAL", "Trial"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    host = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="stay_subscriptions"
    )
    plan = models.ForeignKey(
        StaySubscriptionPlan, on_delete=models.PROTECT, related_name="subscriptions"
    )
    payment_attempt = models.OneToOneField(
        "commerce.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="stay_subscription",
    )
    status = models.CharField(
        max_length=24, choices=Status.choices, default=Status.PENDING_ACTIVATION
    )
    period = models.CharField(max_length=10, choices=Period.choices, default=Period.MONTHLY)
    #: What was charged: the plan's price for the period, and the GST on it. Zero for a trial.
    base_paise = models.PositiveBigIntegerField(default=0)
    gst_paise = models.PositiveBigIntegerField(default=0)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    grace_ends_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "id")
        constraints = [
            # Once per owner account, whatever happens to the trial afterwards.
            models.UniqueConstraint(
                fields=("host",), condition=models.Q(period="TRIAL"), name="stay_one_trial_per_host"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.host_id}:{self.plan_id}:{self.status}"


# ---------------------------------------------------------------------------------------------
# Monetisation: customers unlock an owner's contact; hosts pay for more listings and visibility.
# ---------------------------------------------------------------------------------------------


class StayMonetizationSettings(models.Model):
    """The few numbers Operations can change without a release. One row, created on first read.

    Prices of plans live on the plan rows themselves. Changing a value here never shortens what
    someone has already paid for: passes, subscriptions and slots carry their own end dates.
    """

    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    #: Unique owners a verified customer may unlock free, once per account.
    free_contacts = models.PositiveSmallIntegerField(default=2)
    daily_unlock_limit = models.PositiveSmallIntegerField(default=20)
    #: The permanent Free plan: what a host without a paid plan or trial may have live.
    free_property_limit = models.PositiveSmallIntegerField(default=1)
    free_room_limit = models.PositiveSmallIntegerField(default=2)
    grace_days = models.PositiveSmallIntegerField(default=0)
    #: The introductory trial: this plan, free, for these days, once per owner. Off when either
    #: is unset or zero.
    trial_plan = models.ForeignKey(
        StaySubscriptionPlan, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    trial_days = models.PositiveSmallIntegerField(default=30)
    #: GST added to every Stays purchase, in basis points (1800 = 18%). Set after CA review.
    gst_enabled = models.BooleanField(default=True)
    gst_rate_bps = models.PositiveSmallIntegerField(default=1800)
    #: The featured options a host can buy: 30 days and 7 days. Prices before GST. Set both
    #: the same and owners are offered a single option.
    featured_slot_price_paise = models.PositiveIntegerField(default=9900)
    featured_slot_days = models.PositiveSmallIntegerField(default=30)
    featured_short_price_paise = models.PositiveIntegerField(default=3900)
    featured_short_days = models.PositiveSmallIntegerField(default=7)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "stay monetization settings"
        constraints = [
            models.CheckConstraint(condition=models.Q(id=1), name="stay_monetization_singleton"),
            models.CheckConstraint(
                condition=models.Q(
                    featured_slot_price_paise__gt=0, featured_short_price_paise__gt=0
                ),
                name="stay_monetization_slot_price_positive",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    featured_slot_days__gt=0, featured_short_days__gt=0, grace_days__gte=0
                ),
                name="stay_monetization_days_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(gst_rate_bps__lte=5000), name="stay_monetization_gst_sane"
            ),
        ]

    def __str__(self) -> str:
        return "Stay monetization settings"


class StayContactPlan(models.Model):
    """What a customer can buy once the free contacts are used: N unlocks valid for D days."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.SlugField(max_length=60, unique=True)
    name = models.CharField(max_length=80)
    price_paise = models.PositiveIntegerField()
    credits = models.PositiveSmallIntegerField()
    validity_days = models.PositiveSmallIntegerField()
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "price_paise", "id")
        constraints = [
            models.CheckConstraint(
                condition=models.Q(price_paise__gt=0, credits__gt=0, validity_days__gt=0),
                name="stay_contact_plan_values_positive",
            ),
        ]

    def __str__(self) -> str:
        return self.name


class StayContactPass(models.Model):
    """Credits a customer holds. Bought with a plan, or granted by Operations (``plan`` null)."""

    class Status(models.TextChoices):
        PENDING = "PENDING", "Awaiting payment"
        ACTIVE = "ACTIVE", "Active"
        EXPIRED = "EXPIRED", "Expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="stay_contact_passes"
    )
    plan = models.ForeignKey(
        StayContactPlan, null=True, blank=True, on_delete=models.PROTECT, related_name="passes"
    )
    payment_attempt = models.OneToOneField(
        "commerce.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="stay_contact_pass",
    )
    #: The property the customer was looking at when they paid: unlocked on capture.
    unlock_property = models.ForeignKey(
        Property, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    credits_total = models.PositiveSmallIntegerField()
    #: What was charged, before and as GST. Zero for credits Operations granted.
    base_paise = models.PositiveIntegerField(default=0)
    gst_paise = models.PositiveIntegerField(default=0)
    credits_used = models.PositiveSmallIntegerField(default=0)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "id")
        constraints = [
            models.CheckConstraint(
                condition=models.Q(credits_used__lte=models.F("credits_total")),
                name="stay_contact_pass_credits_within_total",
            ),
            models.CheckConstraint(
                # No end date means the credits never run out (bought through Apple).
                condition=~models.Q(status="ACTIVE") | models.Q(starts_at__isnull=False),
                name="stay_contact_pass_active_has_start",
            ),
        ]
        indexes = [models.Index(fields=("customer", "status", "ends_at"))]

    def __str__(self) -> str:
        return f"{self.customer_id}:{self.credits_used}/{self.credits_total}"

    @property
    def credits_remaining(self) -> int:
        return max(0, int(self.credits_total) - int(self.credits_used))


class StayContactUnlock(models.Model):
    """A customer may see this property's owner, name, phone and address. Permanent."""

    class Source(models.TextChoices):
        FREE = "FREE", "Free contact"
        PLAN = "PLAN", "Plan credit"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="stay_contact_unlocks"
    )
    property = models.ForeignKey(Property, on_delete=models.PROTECT, related_name="contact_unlocks")
    source = models.CharField(max_length=8, choices=Source.choices)
    contact_pass = models.ForeignKey(
        StayContactPass, null=True, blank=True, on_delete=models.PROTECT, related_name="unlocks"
    )
    #: The customer said the number was wrong; Operations checks and may replace the credit.
    flagged_at = models.DateTimeField(null=True, blank=True)
    flag_reason = models.CharField(max_length=240, blank=True, default="")
    credit_replaced_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("customer", "property"), name="stay_contact_unlock_once"
            ),
            models.CheckConstraint(
                condition=models.Q(source="FREE", contact_pass__isnull=True)
                | models.Q(source="PLAN", contact_pass__isnull=False),
                name="stay_contact_unlock_source_matches_pass",
            ),
        ]
        indexes = [models.Index(fields=("customer", "created_at"))]

    def __str__(self) -> str:
        return f"{self.customer_id}:{self.property_id}"


class StayFeaturedSlot(models.Model):
    """One featured place in search, holding at most one of the host's properties.

    ``INCLUDED`` slots come with a host plan and end with it; ``PAID`` slots are bought one at a
    time and keep their own end date.
    """

    class Source(models.TextChoices):
        INCLUDED = "INCLUDED", "Included in plan"
        PAID = "PAID", "Purchased"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Awaiting payment"
        ACTIVE = "ACTIVE", "Active"
        EXPIRED = "EXPIRED", "Expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    host = models.ForeignKey(
        "partners.PartnerProfile", on_delete=models.PROTECT, related_name="stay_featured_slots"
    )
    source = models.CharField(max_length=10, choices=Source.choices)
    subscription = models.ForeignKey(
        StaySubscription,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="featured_slots",
    )
    payment_attempt = models.OneToOneField(
        "commerce.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="stay_featured_slot",
    )
    property = models.ForeignKey(
        Property, null=True, blank=True, on_delete=models.SET_NULL, related_name="featured_slots"
    )
    assigned_at = models.DateTimeField(null=True, blank=True)
    #: For a bought slot: how long it runs once paid, and what was charged before and as GST.
    days = models.PositiveSmallIntegerField(default=30)
    base_paise = models.PositiveIntegerField(default=0)
    gst_paise = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("ends_at", "created_at", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("property",),
                condition=models.Q(status="ACTIVE", property__isnull=False),
                name="stay_featured_slot_one_per_property",
            ),
            models.CheckConstraint(
                condition=models.Q(source="INCLUDED", subscription__isnull=False)
                | models.Q(source="PAID", payment_attempt__isnull=False),
                name="stay_featured_slot_source_valid",
            ),
            models.CheckConstraint(
                condition=~models.Q(status="ACTIVE")
                | models.Q(starts_at__isnull=False, ends_at__isnull=False),
                name="stay_featured_slot_active_has_window",
            ),
        ]
        indexes = [models.Index(fields=("host", "status", "ends_at"))]

    def __str__(self) -> str:
        return f"{self.host_id}:{self.source}:{self.status}"


class StayDocument(models.Model):
    class Kind(models.TextChoices):
        INVOICE = "INVOICE", "Invoice"
        CREDIT_NOTE = "CREDIT_NOTE", "Credit note"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    number = models.CharField(max_length=80, unique=True)
    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    partner = models.ForeignKey("partners.PartnerProfile", null=True, on_delete=models.PROTECT)
    buyer_name = models.CharField(max_length=255)
    buyer_gstin = models.CharField(max_length=20, blank=True)
    issuer = models.JSONField(default=dict)
    item_label = models.CharField(max_length=255)
    starts_at = models.DateTimeField(null=True)
    ends_at = models.DateTimeField(null=True)
    taxable_paise = models.PositiveBigIntegerField()
    cgst_paise = models.PositiveBigIntegerField()
    sgst_paise = models.PositiveBigIntegerField()
    total_paise = models.PositiveBigIntegerField()
    payment_attempt = models.ForeignKey("commerce.PaymentAttempt", on_delete=models.PROTECT)
    refund = models.OneToOneField("commerce.Refund", null=True, on_delete=models.PROTECT)
    issued_at = models.DateTimeField(default=timezone.now)
    is_test = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("payment_attempt",),
                condition=models.Q(kind="INVOICE"),
                name="stay_invoice_once_per_payment",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    total_paise=models.F("taxable_paise")
                    + models.F("cgst_paise")
                    + models.F("sgst_paise")
                ),
                name="stay_document_total_matches",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(kind="INVOICE", refund__isnull=True)
                    | models.Q(kind="CREDIT_NOTE", refund__isnull=False)
                ),
                name="stay_document_refund_kind",
            ),
        ]

    def __str__(self) -> str:
        return self.number

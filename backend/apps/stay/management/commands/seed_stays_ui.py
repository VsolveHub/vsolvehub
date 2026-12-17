"""Local Docker fixtures for manually reviewing the Stays portals.

Run with manage.py seed_stays_ui. Existing records are preserved. Synthetic payment
references begin DEMO-UI and never contact a payment provider or send notifications.
"""

from datetime import time, timedelta
from decimal import Decimal
from typing import Any
from uuid import NAMESPACE_URL, UUID, uuid5

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.utils import timezone

from apps.catalog.models import A9VariantConfiguration
from apps.commerce.models import PaymentAttempt
from apps.identity.models import Role, User, UserRole
from apps.partners.models import PartnerApplication, PartnerCapability, PartnerProfile
from apps.stay import bookings, inventory
from apps.stay.models import (
    Property,
    Room,
    StayContactPass,
    StayContactUnlock,
    StayEnquiry,
    StayFeaturedSlot,
    StayInventoryHold,
    StayManualBooking,
    StayReview,
    StaySubscription,
    StaySubscriptionPlan,
    StayVisit,
    VisitSlot,
)
from apps.stay.monetisation import get_settings, gst_breakup
from apps.stay.services import add_room, create_property, first_look, sync_unit_rooms


def key(label: str) -> UUID:
    return uuid5(NAMESPACE_URL, "vsolve/local-stays-ui/v1/" + label)


def demo_user(phone: str, name: str, role: str) -> User:
    user, _ = User.objects.get_or_create(
        phone_number=phone, defaults={"id": key(phone), "full_name": name}
    )
    if user.id != key(phone):
        raise CommandError("Demo phone already belongs to another user. No changes made.")
    UserRole.objects.get_or_create(user=user, role=Role.objects.get(code=role))
    return user


def seed_contacts() -> None:
    """Separate owners so the two free unlocks still leave a locked listing."""
    config = A9VariantConfiguration.objects.select_related("variant").get(
        status="ACTIVE", variant__service__name="PG"
    )
    schema = config.property_schema
    fields = {
        name: schema["properties"][name]["enum"][0]
        for name in schema.get("required", [])
        if "enum" in schema["properties"].get(name, {})
    }
    properties = []
    for i, area in enumerate(("Kondapur", "Miyapur", "Begumpet"), start=1):
        name = f"UI Demo {area} Residency"
        user = demo_user(f"+91990000781{i}", name, "partner")
        host, _ = PartnerProfile.objects.get_or_create(user=user, defaults={"display_name": name})
        PartnerApplication.objects.get_or_create(
            partner=host,
            defaults={"track": PartnerApplication.Track.STAY_HOST, "status": "APPROVED"},
        )
        prop = Property.objects.filter(host=host, title=name).first()
        if prop is None:
            prop = create_property(
                host=host,
                variant_id=config.variant_id,
                title=name,
                description="Local UI demo PG with furnished rooms and Wi-Fi.",
                location_text=f"{area}, Hyderabad",
                address=f"UI DEMO, Plot {i}, Garden Lane, {area}, Hyderabad",
                nightly_rate_paise=700000 + i * 50000,
                sharing_count=2,
                unit_name="Double sharing",
                structured_fields={**fields, "wifi": True},
                image_urls=[
                    "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=1200&fit=crop"
                ],
            )
            prop.moderation_status = "APPROVED"
            prop.listing_status = "LIVE"
            prop.save(update_fields=["moderation_status", "listing_status", "updated_at"])
            for weekday in range(7):
                VisitSlot.objects.create(
                    property=prop, weekday=weekday, start_time=time(10), end_time=time(12)
                )
        properties.append(prop)

    # Never reset a guest's progress on subsequent runs.
    demo_user("+919900007801", "UI Demo New Guest", "customer")
    exhausted = demo_user("+919900007802", "UI Demo Plan Guest", "customer")
    if not StayContactUnlock.objects.filter(customer=exhausted).exists():
        for prop in properties[: get_settings().free_contacts]:
            StayContactUnlock.objects.create(customer=exhausted, property=prop, source="FREE")


class Command(BaseCommand):
    help = "Add local Stays fixtures using dedicated demo customers."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--contacts-only", action="store_true", help="Skip booking fixtures.")

    @transaction.atomic
    def handle(self, *args: Any, **options: Any) -> None:  # noqa: PLR0912, PLR0915
        db = settings.DATABASES["default"]
        if (
            not settings.DEBUG
            or db["HOST"] not in ("127.0.0.1", "localhost")
            or str(db["PORT"]) != "15432"
        ):
            raise CommandError(
                "This seed is restricted to the local Docker PostgreSQL on port 15432."
            )
        seed_contacts()
        if options["contacts_only"]:
            self.stdout.write(self.style.SUCCESS("Local Stays contact fixtures ready."))
            return
        today, now = timezone.localdate(), timezone.now()
        host_ids = PartnerCapability.objects.filter(
            archetype="A9_STAY", status="APPROVED"
        ).values_list("partner_id", flat=True)
        approved = PartnerApplication.objects.filter(status="APPROVED").values_list(
            "partner_id", flat=True
        )
        hosts = list(
            PartnerProfile.objects.filter(id__in=host_ids)
            .filter(id__in=approved)
            .select_related("user")
        )
        customers = [demo_user("+919900007803", "UI Demo Booking Guest", "customer")]
        if not hosts:
            raise CommandError("An existing approved Stays host is required.")
        growth = StaySubscriptionPlan.objects.get(code="growth-host")
        configs = {
            name: A9VariantConfiguration.objects.filter(
                status="ACTIVE", variant__service__name=name
            )
            .select_related("variant")
            .first()
            for name in ("PG", "Co-living", "Hotel")
        }
        if not all(configs.values()):
            raise CommandError("Run the existing Stays catalog seed first.")
        totals = {
            "hosts": len(hosts),
            "customers": len(customers),
            "properties": 0,
            "customer_sets": 0,
        }

        def payment(label: str, purpose: str, base: int) -> tuple[PaymentAttempt, dict[str, int]]:
            money = gst_breakup(base)
            attempt, _ = PaymentAttempt.objects.get_or_create(
                id=key(label),
                defaults={
                    "purpose": purpose,
                    "idempotency_key": "DEMO-UI-" + label,
                    "provider": "fake",
                    "provider_order_id": "DEMO-UI-" + label,
                    "provider_payment_id": "DEMO-UI-" + label,
                    "amount_paise": money["total_paise"],
                    "status": "CAPTURED",
                    "reconciliation_state": "IN_SYNC",
                    "captured_at": now - timedelta(days=1),
                    "expires_at": now + timedelta(days=30),
                },
            )
            return attempt, money

        for host in hosts:
            hid = str(host.id)
            attempt, money = payment(hid + "-plan", "A9_STAY_SUBSCRIPTION", growth.price_paise)
            sub, _ = StaySubscription.objects.get_or_create(
                id=key(hid + "-subscription"),
                defaults={
                    "host": host,
                    "plan": growth,
                    "payment_attempt": attempt,
                    "status": "ACTIVE",
                    "period": "MONTHLY",
                    "base_paise": money["base_paise"],
                    "gst_paise": money["gst_paise"],
                    "starts_at": now - timedelta(days=1),
                    "ends_at": now + timedelta(days=60),
                    "grace_ends_at": now + timedelta(days=60),
                },
            )
            specs = [
                (
                    "PG",
                    "UI Demo Lakeview PG - Shared Rooms",
                    "Gachibowli, Hyderabad",
                    850000,
                    2,
                    "LIVE",
                ),
                (
                    "Co-living",
                    "UI Demo Cyber Towers Co-living - Private Room with Workstation",
                    "Madhapur, Hyderabad",
                    1600000,
                    1,
                    "LIVE",
                ),
                (
                    "Hotel",
                    "UI Demo Jubilee Hills Hotel",
                    "Jubilee Hills, Hyderabad",
                    350000,
                    1,
                    "LIVE",
                ),
                ("PG", "UI Demo Paused PG", "Kondapur, Hyderabad", 650000, 2, "PAUSED"),
                (
                    "PG",
                    "UI Demo Draft PG - Finish Setup",
                    "Kukatpally, Hyderabad",
                    550000,
                    2,
                    "DRAFT",
                ),
            ]
            props = []
            for kind, title, area, price, beds, state in specs:
                prop = Property.objects.filter(host=host, title=title).first()
                if prop is None:
                    config = configs[kind]
                    assert config is not None
                    schema = config.property_schema
                    fields = {
                        name: schema["properties"][name]["enum"][0]
                        for name in schema.get("required", [])
                        if "enum" in schema["properties"].get(name, {})
                    }
                    fields.update(
                        wifi=True,
                        parking=True,
                        power_backup=True,
                        attached_bathroom=True,
                        tenant_preference="ANYONE",
                    )
                    prop = create_property(
                        host=host,
                        variant_id=config.variant_id,
                        title=title,
                        description="Local UI demo listing with furnished rooms, Wi-Fi and a quiet study area.",
                        location_text=area,
                        address="UI DEMO, Plot 42, Lakeview Road, " + area,
                        nightly_rate_paise=price,
                        sharing_count=beds,
                        unit_name="Double sharing AC" if beds > 1 else "Private AC room",
                        structured_fields=fields,
                        pin=(Decimal("17.440100"), Decimal("78.348900")),
                        house_rules="Quiet hours after 10 PM. No smoking inside rooms.",
                        image_urls=[
                            "https://images.unsplash.com/photo-1555854877-bab0e564b8d5?w=1200&fit=crop",
                            "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=1200&fit=crop",
                        ],
                    )
                    prop.moderation_status = "DRAFT" if state == "DRAFT" else "APPROVED"
                    prop.listing_status = "PAUSED" if state == "PAUSED" else "LIVE"
                    prop.save(update_fields=["moderation_status", "listing_status", "updated_at"])
                for weekday in range(7):
                    VisitSlot.objects.get_or_create(
                        property=prop,
                        weekday=weekday,
                        start_time=time(10),
                        end_time=time(12),
                    )
                props.append(prop)
                totals["properties"] += 1
            pg, _coliving, hotel = props[:3]
            for i, prop in enumerate((pg, hotel)):
                StayFeaturedSlot.objects.get_or_create(
                    id=key(hid + "-included-" + str(i)),
                    defaults={
                        "host": host,
                        "source": "INCLUDED",
                        "subscription": sub,
                        "property": prop,
                        "assigned_at": now - timedelta(days=2),
                        "status": "ACTIVE",
                        "starts_at": now - timedelta(days=1),
                        "ends_at": sub.ends_at,
                    },
                )
            slot_attempt, slot_money = payment(hid + "-featured", "A9_STAY_FEATURED_SLOT", 9900)
            StayFeaturedSlot.objects.get_or_create(
                id=key(hid + "-paid-slot"),
                defaults={
                    "host": host,
                    "source": "PAID",
                    "payment_attempt": slot_attempt,
                    "status": "ACTIVE",
                    "days": 7,
                    "base_paise": slot_money["base_paise"],
                    "gst_paise": slot_money["gst_paise"],
                    "starts_at": now,
                    "ends_at": now + timedelta(days=7),
                },
            )
            unit = pg.units.earliest("created_at")
            for idx, customer in enumerate(customers):
                if customer.id == host.user.id:
                    continue
                uid = str(customer.id)
                totals["customer_sets"] += 1
                room, _ = Room.objects.get_or_create(
                    property=pg,
                    number="UI-" + uid[:8],
                    defaults={"unit": unit, "look": first_look(unit), "floor": "UI demo"},
                )
                StayContactUnlock.objects.get_or_create(
                    customer=customer, property=pg, defaults={"source": "FREE"}
                )
                StayContactPass.objects.get_or_create(
                    id=key(uid + "-credits"),
                    defaults={
                        "customer": customer,
                        "credits_total": 5,
                        "status": "ACTIVE",
                        "starts_at": now,
                        "ends_at": now + timedelta(days=30),
                    },
                )
                for suffix, prop, status in (
                    ("open", hotel, "SUBMITTED"),
                    ("booked", pg, "CONFIRMED"),
                    ("past", pg, "COMPLETED"),
                ):
                    past = suffix == "past"
                    start = today - timedelta(days=40) if past else today + timedelta(days=7)
                    end = (
                        today - timedelta(days=10)
                        if past
                        else start + timedelta(days=30 if prop == pg else 3)
                    )
                    enq, _ = StayEnquiry.objects.get_or_create(
                        id=key(uid + hid + suffix),
                        defaults={
                            "customer": customer,
                            "property": prop,
                            "unit": prop.units.first(),
                            "status": status,
                            "check_in": start,
                            "check_out": end,
                            "nights": (end - start).days,
                            "price_period": "MONTH" if prop == pg else "NIGHT",
                            "stay_length": 1 if prop == pg else 3,
                            "total_quote_paise": 850000 if prop == pg else 1050000,
                            "message": "UI DEMO - " + suffix + " enquiry",
                        },
                    )
                    if (
                        suffix != "open"
                        and not StayInventoryHold.objects.filter(enquiry=enq).exists()
                    ):
                        # Use inventory's lock and conflict checks even for local fixtures.
                        hold = inventory.hold_inventory(
                            room=room,
                            bed=1,
                            check_in=start,
                            check_out=end,
                            source="ENQUIRY",
                            enquiry=enq,
                            guest_name=customer.full_name or "UI demo guest",
                        )
                        if past:
                            inventory.release(hold, end=end)
                    if past and idx < 3:
                        StayReview.objects.get_or_create(
                            customer=customer,
                            enquiry=enq,
                            property=pg,
                            defaults={
                                "rating": 5 - idx % 2,
                                "body": "UI demo review. Clean rooms and helpful staff.",
                            },
                        )
                for offset, prop, status in ((2, hotel, "REQUESTED"), (3, pg, "ACCEPTED")):
                    day = today + timedelta(days=offset)
                    slot = prop.visit_slots.get(weekday=day.weekday(), start_time=time(10))
                    StayVisit.objects.get_or_create(
                        id=key(uid + hid + "-visit-" + status),
                        defaults={
                            "customer": customer,
                            "property": prop,
                            "unit": prop.units.first(),
                            "slot": slot,
                            "visit_date": day,
                            "start_time": time(10),
                            "end_time": time(12),
                            "status": status,
                            "message": "UI DEMO - " + status.lower() + " visit",
                        },
                    )
            # Manual bookings exercise ongoing, open-ended, upcoming and past cards.
            for i, (label, start, manual_end, outcome) in enumerate(
                [
                    (
                        "Ongoing guest",
                        today - timedelta(days=3),
                        today + timedelta(days=20),
                        "BOOKED",
                    ),
                    ("Open-ended guest", today - timedelta(days=2), None, "BOOKED"),
                    (
                        "Upcoming guest",
                        today + timedelta(days=4),
                        today + timedelta(days=34),
                        "BOOKED",
                    ),
                    (
                        "Past guest",
                        today - timedelta(days=50),
                        today - timedelta(days=20),
                        "COMPLETED",
                    ),
                ]
            ):
                marker = "UI DEMO - " + label
                if StayManualBooking.objects.filter(property=pg, note=marker).exists():
                    continue
                room = add_room(unit=unit, host=host, number="UI-M" + str(i + 1))
                hold = bookings.create_manual_booking(
                    prop=pg,
                    host=host,
                    guest_name="UI Demo " + label,
                    guest_phone="+919900000033",
                    room_id=room.id,
                    bed=1,
                    check_in=start,
                    check_out=manual_end,
                    note=marker,
                )
                if outcome == "COMPLETED":
                    inventory.release(hold, end=manual_end)
                    assert hold.manual is not None
                    hold.manual.status = outcome
                    hold.manual.save(update_fields=["status", "updated_at"])
            sync_unit_rooms(unit)
        self.stdout.write(self.style.SUCCESS("Local Docker Stays UI seed complete."))
        self.stdout.write(str(totals))
        self.stdout.write(
            "Synthetic payments use DEMO-UI references. No provider calls or notifications sent."
        )

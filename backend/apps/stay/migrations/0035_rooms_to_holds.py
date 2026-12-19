"""Booked rooms become dated holds (proposal 0034).

Before this, a booked room was a status with no dates. Each one becomes a whole-room hold: an
enquiry's own dates; a monthly stay with no dates runs open-ended from when it was booked; a
nightly stay with no dates gets one night and is flagged for the host to set the real dates. A
room marked booked by hand with no enquiry or visit becomes a manual booking. The rooms go back to
AVAILABLE: who has a room when now comes from holds.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.db import migrations
from django.utils import timezone


def _monthly(unit: Any, enquiry: Any) -> bool:
    if enquiry is not None and enquiry.price_period:
        return bool(enquiry.price_period == "MONTH")
    return any(isinstance(p, dict) and p.get("period") == "MONTH" for p in unit.prices or [])


def rooms_to_holds(apps: Any, _schema_editor: Any) -> None:
    room_model = apps.get_model("stay", "Room")
    hold_model = apps.get_model("stay", "StayInventoryHold")
    manual_model = apps.get_model("stay", "StayManualBooking")
    for room in room_model.objects.filter(status="BOOKED").select_related(
        "unit", "booked_enquiry", "booked_visit"
    ):
        enquiry, visit = room.booked_enquiry, room.booked_visit
        booked_on = timezone.localtime(room.booked_at or timezone.now()).date()
        monthly = _monthly(room.unit, enquiry)
        hold: dict[str, Any] = {
            "property_id": room.property_id,
            "unit_id": room.unit_id,
            "room_id": room.id,
            "guest_name": room.occupant_name,
        }
        if enquiry is not None:
            hold.update(
                source="ENQUIRY",
                enquiry=enquiry,
                check_in=enquiry.check_in,
                check_out=enquiry.check_out,
            )
        else:
            if visit is not None:
                hold.update(source="VISIT", visit=visit)
            else:
                manual = manual_model.objects.create(
                    property_id=room.property_id,
                    guest_name=room.occupant_name or "Guest",
                    guest_phone="",
                    note="Booked before dated bookings",
                )
                hold.update(source="MANUAL", manual=manual)
            hold.update(
                check_in=booked_on,
                check_out=None if monthly else booked_on + timedelta(days=1),
                needs_dates=not monthly,
            )
        hold_model.objects.create(**hold)
        room.status = "AVAILABLE"
        room.save(update_fields=("status",))


class Migration(migrations.Migration):
    dependencies = [("stay", "0034_booking_holds")]

    operations = [migrations.RunPython(rooms_to_holds, migrations.RunPython.noop)]

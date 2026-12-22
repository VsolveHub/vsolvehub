"""Floors become picks from one fixed list (``apps.stay.floors.FLOOR_NAMES``).

Saved floors that mean a listed floor ("Floor 1" -> "1st floor") are rewritten; any other
name ("Annexe") is cleared from its rooms and the property, so the host picks a real floor
on their next edit. Each property's floors are kept in building order.
"""

from django.db import migrations

from apps.stay.floors import in_building_order, listed_floor


def to_the_list(apps, schema_editor):
    Property = apps.get_model("stay", "Property")
    Room = apps.get_model("stay", "Room")
    for room in Room.objects.exclude(floor="").only("id", "floor").iterator():
        floor = listed_floor(room.floor) or ""
        if floor != room.floor:
            Room.objects.filter(id=room.id).update(floor=floor)
    for prop in Property.objects.exclude(managed_floors=[]).only("id", "managed_floors"):
        floors = in_building_order(
            list(dict.fromkeys(f for f in map(listed_floor, prop.managed_floors or []) if f))
        )
        if floors != prop.managed_floors:
            Property.objects.filter(id=prop.id).update(managed_floors=floors)


class Migration(migrations.Migration):
    dependencies = [("stay", "0044_standard_floor_names")]

    operations = [migrations.RunPython(to_the_list, migrations.RunPython.noop)]

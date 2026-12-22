"""Floors saved before names were standardised get their one spelling.

"Floor 1", "1 floor" and "1st floor" on one property become "1st floor": on its rooms and,
once each, in its list of floors (keeping the list's order).
"""

from django.db import migrations

from apps.stay.floors import standard_floor


def standardise(apps, schema_editor):
    Property = apps.get_model("stay", "Property")
    Room = apps.get_model("stay", "Room")
    for room in Room.objects.exclude(floor="").only("id", "floor").iterator():
        name = standard_floor(room.floor)
        if name != room.floor:
            Room.objects.filter(id=room.id).update(floor=name)
    for prop in Property.objects.exclude(managed_floors=[]).only("id", "managed_floors"):
        floors: list[str] = []
        for floor in prop.managed_floors or []:
            name = standard_floor(floor)
            if name and name not in floors:
                floors.append(name)
        if floors != prop.managed_floors:
            Property.objects.filter(id=prop.id).update(managed_floors=floors)


class Migration(migrations.Migration):
    dependencies = [("stay", "0043_furnishing_is_a_room_question")]

    operations = [migrations.RunPython(standardise, migrations.RunPython.noop)]

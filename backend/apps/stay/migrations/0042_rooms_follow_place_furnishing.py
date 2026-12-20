"""Rooms stop carrying furnishing where the place answers it for itself.

The room editor used to ask furnishing again (defaulting to "Furnished") even for types that
ask it once for the whole place, such as apartments. Those room copies could contradict the
host's real answer, so they are dropped; the place's answer is the one guests see and filter by.
"""

from django.db import migrations


def drop_room_furnishing(apps, schema_editor):
    Unit = apps.get_model("stay", "Unit")
    rooms = Unit.objects.filter(
        property__structured_fields__has_key="furnishing", attributes__has_key="furnishing"
    )
    for room in rooms.iterator():
        room.attributes.pop("furnishing", None)
        room.save(update_fields=["attributes"])


class Migration(migrations.Migration):
    dependencies = [("stay", "0041_merge_documents_and_featured_slots")]

    operations = [migrations.RunPython(drop_room_furnishing, migrations.RunPython.noop)]

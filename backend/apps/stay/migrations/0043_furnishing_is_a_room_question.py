"""Furnishing is asked per room now, never for the whole place.

Places that answered it for themselves (apartments) hand that answer to each room that has
not said, in the room editor's own words, so it survives the place's next save.
"""

from django.db import migrations

ROOM_WORDS = {
    "Fully furnished": "Furnished",
    "Furnished": "Furnished",
    "Semi furnished": "Semi-furnished",
    "Semi-furnished": "Semi-furnished",
    "Unfurnished": "Unfurnished",
}


def copy_place_furnishing_to_rooms(apps, schema_editor):
    Unit = apps.get_model("stay", "Unit")
    rooms = Unit.objects.filter(property__structured_fields__has_key="furnishing").select_related(
        "property"
    )
    for room in rooms.iterator():
        attributes = room.attributes if isinstance(room.attributes, dict) else {}
        word = ROOM_WORDS.get(room.property.structured_fields.get("furnishing"))
        if word and "furnishing" not in attributes:
            room.attributes = {**attributes, "furnishing": word}
            room.save(update_fields=["attributes"])


class Migration(migrations.Migration):
    dependencies = [("stay", "0042_rooms_follow_place_furnishing")]

    operations = [
        migrations.RunPython(copy_place_furnishing_to_rooms, migrations.RunPython.noop)
    ]

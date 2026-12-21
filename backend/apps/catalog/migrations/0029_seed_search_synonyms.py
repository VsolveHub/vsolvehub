"""Seed the synonym table with what the assistant already knew, plus the air-conditioner phrases.

The first block is the assistant's old in-code `_SYNONYMS` (Hindi and Telugu words written in
English letters included), copied here once so the table starts with the same behaviour. From now
on Operations edit the rows in Django admin; this file is not read again.
"""

from django.db import migrations

from common.search_text import normalise

#: phrase -> catalogue words it stands for.
ASSISTANT_SYNONYMS = {
    "plumber": "plumb",
    "plumbing": "plumb",
    "electrician": "electric",
    "electrical": "electric",
    "bijli": "electric",
    "current": "electric",
    "wireman": "electric wiring",
    "pankha": "fan",
    "pankhe": "fan",
    "nal": "tap",
    "nalka": "tap",
    "safai": "clean",
    "saaf": "clean",
    "cleaner": "clean",
    "cleaning": "clean",
    "maid": "clean maid",
    "painter": "paint",
    "painting": "paint",
    "rang": "paint",
    "carpenter": "carpent",
    "furniture": "furniture carpent",
    "fridge": "fridge refrigerat",
    "refrigerator": "fridge refrigerat",
    "aircon": "ac",
    "airconditioner": "ac",
    "geysar": "geyser",
    "heater": "geyser heater",
    "tv": "tv television",
    "television": "tv television",
    "cockroach": "pest",
    "cockroaches": "pest",
    "termite": "pest",
    "termites": "pest",
    "keede": "pest",
    "mosquito": "pest",
    "washing": "wash",
}
#: What this job adds. "a/c" is cleaned to "ac" before it is looked up, so its row is the
#: identity; it is seeded so the three spellings of the same thing are all visible in admin.
AIR_CONDITIONER_SYNONYMS = {
    "air conditioner": "ac",
    "air conditioning": "ac",
    "a/c": "ac",
}


def seed(apps, schema_editor):  # noqa: ARG001
    SearchSynonym = apps.get_model("catalog", "SearchSynonym")
    for phrase, means in {**ASSISTANT_SYNONYMS, **AIR_CONDITIONER_SYNONYMS}.items():
        SearchSynonym.objects.update_or_create(
            phrase=normalise(phrase),
            defaults={"means": normalise(means), "is_active": True},
        )


class Migration(migrations.Migration):
    dependencies = [
        ("catalog", "0028_search_synonym_and_query_log"),
    ]

    operations = [
        migrations.RunPython(seed, migrations.RunPython.noop),
    ]

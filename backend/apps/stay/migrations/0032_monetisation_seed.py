"""Launch values for stays monetisation, and slugs that no longer carry the property's name.

Plans and prices are launch defaults; Operations edits them afterwards. The earlier host plans
(basic / pro / business) were never sold and are switched off in favour of Growth Host.
"""

from __future__ import annotations

from typing import Any

from django.db import migrations
from django.utils.text import slugify

CONTACT_PLANS = (
    # code, name, price_paise, credits, validity_days, sort_order
    ("single-contact", "Single Contact", 2900, 1, 1, 1),
    ("smart-search", "Smart Search", 9900, 5, 30, 2),
    ("extended-search", "Extended Search", 24900, 20, 60, 3),
)


def seed(apps: Any, _schema_editor: Any) -> None:
    settings_model = apps.get_model("stay", "StayMonetizationSettings")
    settings_model.objects.get_or_create(id=1)

    contact_plan = apps.get_model("stay", "StayContactPlan")
    for code, name, price, credits, days, order in CONTACT_PLANS:
        contact_plan.objects.get_or_create(
            code=code,
            defaults={
                "name": name,
                "price_paise": price,
                "credits": credits,
                "validity_days": days,
                "sort_order": order,
            },
        )

    host_plan = apps.get_model("stay", "StaySubscriptionPlan")
    host_plan.objects.exclude(code="growth-host").update(is_active=False)
    host_plan.objects.get_or_create(
        code="growth-host",
        defaults={
            "name": "Growth Host",
            "price_paise": 49900,
            "duration_days": 30,
            "max_properties": 0,
            "included_featured_slots": 2,
            "details": "Unlimited properties and 2 featured slots.",
        },
    )


def public_slugs(apps: Any, _schema_editor: Any) -> None:
    from apps.stay.models import public_title  # noqa: PLC0415

    prop_model = apps.get_model("stay", "Property")
    rows = list(prop_model.objects.select_related("variant__service").order_by("created_at"))
    # Park every row on a temporary slug first so a new slug never meets an old one.
    for row in rows:
        prop_model.objects.filter(pk=row.pk).update(slug=f"tmp-{row.pk}")
    taken: set[str] = set()
    for row in rows:
        base = slugify(public_title(row))[:90].strip("-") or "stay"
        candidate, counter = base, 2
        while candidate in taken:
            candidate = f"{base}-{counter}"
            counter += 1
        taken.add(candidate)
        prop_model.objects.filter(pk=row.pk).update(slug=candidate)


class Migration(migrations.Migration):
    dependencies = [("stay", "0031_monetisation")]

    operations = [
        migrations.RunPython(seed, migrations.RunPython.noop),
        migrations.RunPython(public_slugs, migrations.RunPython.noop),
    ]

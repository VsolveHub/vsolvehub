from django.db import migrations, models

#: Owner decision, 17 December 2026: (plan, slots before, slots now).
SLOTS = (("growth", 0, 1), ("premium", 1, 3))


def apply_slots(apps, schema_editor):  # noqa: ARG001
    """Growth includes one featured slot and Premium three; an extra slot is ₹99 for 30 days.

    Values Operations already changed by hand are left alone. Running subscriptions get the new
    slots when they renew.
    """
    Plan = apps.get_model("stay", "StaySubscriptionPlan")
    Settings = apps.get_model("stay", "StayMonetizationSettings")
    for code, before, now in SLOTS:
        Plan.objects.filter(code=code, included_featured_slots=before).update(
            included_featured_slots=now
        )
    # The long and short options are the same, so owners are offered just one.
    Settings.objects.filter(
        featured_slot_price_paise=29900,
        featured_slot_days=30,
        featured_short_price_paise=9900,
        featured_short_days=7,
    ).update(featured_slot_price_paise=9900, featured_short_days=30)


class Migration(migrations.Migration):
    dependencies = [("stay", "0036_stay_pricing_v2")]

    operations = [
        migrations.AlterField(
            model_name="staymonetizationsettings",
            name="featured_slot_price_paise",
            field=models.PositiveIntegerField(default=9900),
        ),
        migrations.AlterField(
            model_name="staymonetizationsettings",
            name="featured_short_days",
            field=models.PositiveSmallIntegerField(default=30),
        ),
        migrations.RunPython(apply_slots, migrations.RunPython.noop),
    ]

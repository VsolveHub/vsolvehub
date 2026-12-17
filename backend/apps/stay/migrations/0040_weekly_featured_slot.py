from django.db import migrations, models


def offer_a_week(apps, schema_editor):  # noqa: ARG001
    """Owners can feature a property for 7 days at ₹39, or 30 days at ₹99, before GST.

    Owner decision, 17 December 2026. Options Operations already changed by hand are left alone.
    """
    apps.get_model("stay", "StayMonetizationSettings").objects.filter(
        featured_slot_price_paise=9900,
        featured_slot_days=30,
        featured_short_price_paise=9900,
        featured_short_days=30,
    ).update(featured_short_price_paise=3900, featured_short_days=7)


class Migration(migrations.Migration):
    dependencies = [("stay", "0039_end_free_trial_offer")]

    operations = [
        migrations.AlterField(
            model_name="staymonetizationsettings",
            name="featured_short_price_paise",
            field=models.PositiveIntegerField(default=3900),
        ),
        migrations.AlterField(
            model_name="staymonetizationsettings",
            name="featured_short_days",
            field=models.PositiveSmallIntegerField(default=7),
        ),
        migrations.RunPython(offer_a_week, migrations.RunPython.noop),
    ]

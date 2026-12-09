# One waiting period becomes two, counted in working days (owner decision, 9 December 2026):
# coins from a finished booking are usable at once (0), referral rewards wait 3 working days.

from django.db import migrations, models
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps


def apply_owner_hold_decision(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    """The existing settings row (if any) takes the new values; a missing row gets the defaults."""
    LoyaltySettings = apps.get_model("loyalty", "LoyaltySettings")
    LoyaltySettings.objects.filter(id=1).update(
        booking_coins_hold_working_days=0,
        referral_hold_working_days=3,
    )


class Migration(migrations.Migration):
    dependencies = [
        ("loyalty", "0003_referral_hold_review_settings"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="loyaltysettings",
            name="loyalty_settings_hold_days_range",
        ),
        migrations.RenameField(
            model_name="loyaltysettings",
            old_name="reward_hold_days",
            new_name="referral_hold_working_days",
        ),
        migrations.AlterField(
            model_name="loyaltysettings",
            name="referral_hold_working_days",
            field=models.PositiveSmallIntegerField(default=3),
        ),
        migrations.AddField(
            model_name="loyaltysettings",
            name="booking_coins_hold_working_days",
            field=models.PositiveSmallIntegerField(default=0),
        ),
        migrations.AddConstraint(
            model_name="loyaltysettings",
            constraint=models.CheckConstraint(
                condition=models.Q(booking_coins_hold_working_days__lte=90),
                name="loyalty_settings_booking_hold_range",
            ),
        ),
        migrations.AddConstraint(
            model_name="loyaltysettings",
            constraint=models.CheckConstraint(
                condition=models.Q(referral_hold_working_days__lte=90),
                name="loyalty_settings_referral_hold_range",
            ),
        ),
        migrations.RunPython(apply_owner_hold_decision, migrations.RunPython.noop),
    ]

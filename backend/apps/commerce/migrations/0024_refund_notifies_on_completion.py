"""Mark which refunds may send the "refund processed" notice.

Existing rows are filled with False, so no old refund ever sends one. The database default then
becomes True, so a refund written by the previous release while this one rolls out is not missed.
"""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("commerce", "0023_merge_coupons_and_stay_payments"),
    ]

    operations = [
        migrations.AddField(
            model_name="refund",
            name="notifies_on_completion",
            field=models.BooleanField(default=True, db_default=False),
        ),
        migrations.AlterField(
            model_name="refund",
            name="notifies_on_completion",
            field=models.BooleanField(default=True, db_default=True),
        ),
    ]

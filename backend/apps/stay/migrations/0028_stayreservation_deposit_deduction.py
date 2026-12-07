from typing import ClassVar

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies: ClassVar[list[tuple[str, str]]] = [
        ("stay", "0027_stayreservation_stay_allocated_booking_valid")
    ]

    operations: ClassVar[list[migrations.operations.base.Operation]] = [
        migrations.AddField(
            model_name="stayreservation",
            name="deposit_deduction_paise",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="stayreservation",
            name="deposit_deduction_reason",
            field=models.CharField(blank=True, max_length=240),
        ),
    ]

"""A driving licence no longer waits for an approval. The partner checks it at the handover."""

from typing import Any

from django.db import migrations, models


def settle(apps: Any, _schema_editor: Any) -> None:
    """One licence in use for each class: the newest. One that was rejected must be added again."""
    licences = apps.get_model("rental", "DrivingLicence").objects
    licences.filter(status="REJECTED").update(status="SUPERSEDED")
    seen = set()
    for licence in licences.filter(status__in=("PENDING", "APPROVED")).order_by("-created_at"):
        one = (licence.customer_id, licence.requested_class)
        licences.filter(pk=licence.pk).update(status="SUPERSEDED" if one in seen else "ACTIVE")
        seen.add(one)


class Migration(migrations.Migration):
    dependencies = [("rental", "0032_vehicle_after_rental")]

    operations = [
        migrations.RemoveConstraint("drivinglicence", "rental_licence_one_check_at_a_time"),
        migrations.RemoveConstraint("drivinglicence", "rental_licence_decision_has_reviewer"),
        migrations.RemoveConstraint("drivinglicence", "rental_licence_rejection_has_reason"),
        migrations.RemoveIndex("drivinglicence", "rental_licence_queue_idx"),
        migrations.AlterField(
            model_name="drivinglicence",
            name="status",
            field=models.CharField(
                choices=[
                    ("ACTIVE", "In use"),
                    ("SUPERSEDED", "Superseded"),
                    ("ERASED", "Erased"),
                ],
                default="ACTIVE",
                max_length=16,
            ),
        ),
        migrations.RunPython(settle, migrations.RunPython.noop),
        migrations.RenameField("drivinglicence", "requested_class", "licence_class"),
        migrations.RemoveField("drivinglicence", "classes"),
        migrations.RemoveField("drivinglicence", "reviewed_by"),
        migrations.RemoveField("drivinglicence", "reviewed_at"),
        migrations.RemoveField("drivinglicence", "review_reason"),
        migrations.AddConstraint(
            model_name="drivinglicence",
            constraint=models.UniqueConstraint(
                condition=models.Q(("status", "ACTIVE")),
                fields=("customer", "licence_class"),
                name="rental_licence_one_in_use_per_class",
            ),
        ),
    ]

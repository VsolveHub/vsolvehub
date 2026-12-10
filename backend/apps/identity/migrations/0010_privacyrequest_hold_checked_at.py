from typing import ClassVar

from django.db import migrations, models


def release_sweep_holds_from_operators(apps, schema_editor):
    """Holds the sweep placed on a request an operator had filed or released.

    They kept the operator's name, which means "waiting for that operator", so they were never
    retried. The sweep's notes start "On hold: "; an operator's own start "On hold by Operations:".
    """

    PrivacyRequest = apps.get_model("identity", "PrivacyRequest")
    PrivacyRequest.objects.using(schema_editor.connection.alias).filter(
        kind="ERASURE",
        status="IN_REVIEW",
        handled_by__isnull=False,
        notes__startswith="On hold: ",
    ).update(handled_by=None)


class Migration(migrations.Migration):
    dependencies: ClassVar[list[tuple[str, str]]] = [
        ("identity", "0009_separate_customer_and_partner_accounts"),
    ]

    operations: ClassVar[list[migrations.operations.base.Operation]] = [
        migrations.AddField(
            model_name="privacyrequest",
            name="hold_checked_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(release_sweep_holds_from_operators, migrations.RunPython.noop),
    ]

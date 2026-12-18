from django.db import migrations


def stop_offering_trial(apps, schema_editor):  # noqa: ARG001
    """No free trial of Starter (owner decision, 17 December 2026).

    Trials already running carry on to their end date. Operations can offer one again in settings.
    """
    apps.get_model("stay", "StayMonetizationSettings").objects.filter(
        trial_plan__code="starter"
    ).update(trial_plan=None)


class Migration(migrations.Migration):
    dependencies = [("stay", "0038_remove_retired_plans")]

    operations = [migrations.RunPython(stop_offering_trial, migrations.RunPython.noop)]

"""Follow two dashboard figures to their new names in the pins people saved."""

from django.db import migrations

RENAMED = {
    "collected_gmv_paise": "customer_paid_paise",
    "refunds_paise": "cash_refunded_paise",
}


def rename_pins(apps, _schema_editor):
    model = apps.get_model("ops_reports", "OpsDashboardPreference")
    for preference in model.objects.exclude(pinned_tiles=[]):
        pins = list(dict.fromkeys(RENAMED.get(pin, pin) for pin in preference.pinned_tiles))
        if pins != preference.pinned_tiles:
            preference.pinned_tiles = pins
            preference.save(update_fields=("pinned_tiles",))


class Migration(migrations.Migration):
    dependencies = [("ops_reports", "0001_initial")]

    operations = [migrations.RunPython(rename_pins, migrations.RunPython.noop)]

"""Remove the owner and contact plans retired by 0036, wherever nobody ever bought them.

A plan with a subscription or a contact pass stays, switched off: those people keep it until it
ends, and their payment history still names it.
"""

from django.db import migrations

OWNER_PLANS = ("growth-host",)
CONTACT_PLANS = ("single-contact", "smart-search", "extended-search")


def remove_retired(apps, schema_editor):  # noqa: ARG001
    Subscription = apps.get_model("stay", "StaySubscription")
    ContactPass = apps.get_model("stay", "StayContactPass")
    apps.get_model("stay", "StaySubscriptionPlan").objects.filter(
        code__in=OWNER_PLANS, is_active=False
    ).exclude(id__in=Subscription.objects.values("plan_id")).delete()
    apps.get_model("stay", "StayContactPlan").objects.filter(
        code__in=CONTACT_PLANS, is_active=False
    ).exclude(id__in=ContactPass.objects.filter(plan__isnull=False).values("plan_id")).delete()


class Migration(migrations.Migration):
    dependencies = [("stay", "0037_featured_slots_in_growth")]

    operations = [migrations.RunPython(remove_retired, migrations.RunPython.noop)]

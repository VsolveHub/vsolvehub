"""Remove the host plans from before 0033: Growth Host is the only paid host plan.

Basic / Pro / Business were never sold (nothing is live yet), but dev databases and the demo
seed carry them. A host still running one of them moves to Growth Host on the same dates, with
its included featured slots, so their properties stay live. Every other subscription on an old
plan, and the old plans themselves, are deleted. Payment attempts are left alone.
"""

from __future__ import annotations

from typing import Any

from django.db import migrations
from django.utils import timezone

GROWTH = "growth-host"
RUNNING = ("ACTIVE", "GRACE")


def remove_old_plans(apps: Any, _schema_editor: Any) -> None:
    plan_model = apps.get_model("stay", "StaySubscriptionPlan")
    sub_model = apps.get_model("stay", "StaySubscription")
    slot_model = apps.get_model("stay", "StayFeaturedSlot")

    growth = plan_model.objects.filter(code=GROWTH).first()
    if growth is None:
        return
    old_plans = plan_model.objects.exclude(code=GROWTH)
    old_subs = sub_model.objects.filter(plan__in=old_plans)

    now = timezone.now()
    for sub in old_subs.filter(status__in=RUNNING):
        sub.plan = growth
        sub.save(update_fields=("plan",))
        live = slot_model.objects.filter(subscription=sub, status="ACTIVE").count()
        for _ in range(max(0, growth.included_featured_slots - live)):
            slot_model.objects.create(
                host_id=sub.host_id,
                source="INCLUDED",
                subscription=sub,
                status="ACTIVE",
                starts_at=sub.starts_at or now,
                ends_at=sub.grace_ends_at or sub.ends_at,
            )

    leftover = sub_model.objects.filter(plan__in=old_plans)
    slot_model.objects.filter(subscription__in=leftover).delete()
    leftover.delete()
    old_plans.delete()


class Migration(migrations.Migration):
    dependencies = [("stay", "0032_monetisation_seed")]

    operations = [migrations.RunPython(remove_old_plans, migrations.RunPython.noop)]

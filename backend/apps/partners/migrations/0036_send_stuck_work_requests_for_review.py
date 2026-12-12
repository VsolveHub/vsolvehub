"""Send team and project requests that never reached Operations for review.

Until contract 1.138.0 the "Specialist work" screen saved a request as `REQUESTED` and no client
ever sent it on, so Operations, who review `UNDER_REVIEW`, never saw it. A request whose Partner's
application has already been sent (or approved) moves to `UNDER_REVIEW` now, with an audit row.
A request on a draft application stays `REQUESTED`: it goes into review with the application.
"""

from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps

_WORK_ARCHETYPES = ("A3_TIME_BLOCK", "A5_CUSTOM_PROJECT")
_SENT_APPLICATION_STATUSES = ("SUBMITTED", "UNDER_REVIEW", "APPROVED")


def send_stuck_requests(apps: StateApps, _schema_editor: BaseDatabaseSchemaEditor) -> None:
    capability_model = apps.get_model("partners", "PartnerCapability")
    transition_model = apps.get_model("partners", "PartnerCapabilityTransition")
    stuck = list(
        capability_model.objects.filter(
            status="REQUESTED",
            archetype__in=_WORK_ARCHETYPES,
            partner__application__status__in=_SENT_APPLICATION_STATUSES,
        ).only("id")
    )
    for capability in stuck:
        capability_model.objects.filter(pk=capability.pk, status="REQUESTED").update(
            status="UNDER_REVIEW"
        )
        transition_model.objects.create(
            capability_id=capability.pk,
            from_status="REQUESTED",
            to_status="UNDER_REVIEW",
            actor=None,
            reason_code="sent_for_review_on_upgrade",
            reason="Sent for review: requests made before 1.138.0 never reached Operations.",
        )


class Migration(migrations.Migration):
    dependencies = [
        ("partners", "0035_merge_ride_captain_documents"),
    ]

    operations = [
        migrations.RunPython(send_stuck_requests, migrations.RunPython.noop),
    ]

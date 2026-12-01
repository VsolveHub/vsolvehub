"""Notification health: is every notice actually reaching people, channel by channel?

Built after a production smoke test on 30 November 2026 found that no WhatsApp message had reached
anybody for four days — every one was held back as `whatsapp_not_opted_in` — and nothing on any
screen said so. This is the Operations answer to "are people being told?": for each notice and
channel over a window, how many were written, sent, held back (and why), failed (and with what
error) or still waiting, with the rows worth a look marked.

Read-only and aggregate. It names template codes, channels, reasons and provider error codes,
never a recipient, a phone number or a message's values.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Final

from django.db.models import Count, Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.partners.permissions import IsOperationsUser

from .models import NotificationDelivery, NotificationIntent

__all__ = [
    "ATTENTION_MIN_NOTICES",
    "ATTENTION_PROBLEM_SHARE",
    "NotificationHealthRow",
    "NotificationHealthView",
    "notification_health",
]

#: A row is marked for attention when at least this share of its notices failed or were held back…
ATTENTION_PROBLEM_SHARE: Final[float] = 0.2
#: …and it has at least this many notices, so one odd message does not light a row up.
ATTENTION_MIN_NOTICES: Final[int] = 5
MAX_WINDOW_HOURS: Final[int] = 24 * 14

_Status = NotificationIntent.Status
_PROBLEM_DELIVERIES = (
    NotificationDelivery.Status.FAILED,
    NotificationDelivery.Status.SKIPPED,
    NotificationDelivery.Status.BLOCKED,
    NotificationDelivery.Status.RATE_LIMITED,
)


@dataclass(slots=True)
class NotificationHealthRow:
    template_code: str
    channel: str
    total: int = 0
    sent: int = 0
    pending: int = 0
    failed: int = 0
    suppressed: int = 0
    #: Why notices were held back, most common first: `{"whatsapp_not_opted_in": 12}`.
    suppressed_reasons: dict[str, int] = field(default_factory=dict)
    #: Provider outcomes that were not a send, by `status:failure_code`.
    delivery_problems: dict[str, int] = field(default_factory=dict)

    @property
    def problem_share(self) -> float:
        return (self.failed + self.suppressed) / self.total if self.total else 0.0

    @property
    def needs_attention(self) -> bool:
        return self.total >= ATTENTION_MIN_NOTICES and self.problem_share >= ATTENTION_PROBLEM_SHARE


def notification_health(*, since: datetime) -> list[NotificationHealthRow]:
    """One row per (template code, channel) written since `since`, worst first."""

    rows: dict[tuple[str, str], NotificationHealthRow] = {}
    counts = (
        NotificationIntent.objects.filter(created_at__gte=since)
        .values("template_code", "channel")
        .annotate(
            total=Count("id"),
            sent=Count("id", filter=Q(status=_Status.SENT)),
            pending=Count("id", filter=Q(status=_Status.PENDING)),
            failed=Count("id", filter=Q(status=_Status.FAILED)),
            suppressed=Count("id", filter=Q(status=_Status.SUPPRESSED)),
        )
    )
    for entry in counts:
        key = (str(entry["template_code"]), str(entry["channel"]))
        rows[key] = NotificationHealthRow(
            template_code=key[0],
            channel=key[1],
            total=int(entry["total"]),
            sent=int(entry["sent"]),
            pending=int(entry["pending"]),
            failed=int(entry["failed"]),
            suppressed=int(entry["suppressed"]),
        )

    reasons: dict[tuple[str, str], dict[str, int]] = defaultdict(dict)
    for entry in (
        NotificationIntent.objects.filter(created_at__gte=since, status=_Status.SUPPRESSED)
        .values("template_code", "channel", "suppressed_reason")
        .annotate(count=Count("id"))
    ):
        reason = str(entry["suppressed_reason"] or "unspecified")
        reasons[(str(entry["template_code"]), str(entry["channel"]))][reason] = int(entry["count"])

    problems: dict[tuple[str, str], dict[str, int]] = defaultdict(dict)
    for entry in (
        NotificationDelivery.objects.filter(
            intent__created_at__gte=since, status__in=_PROBLEM_DELIVERIES
        )
        .values("intent__template_code", "intent__channel", "status", "failure_code")
        .annotate(count=Count("intent", distinct=True))
    ):
        label = f"{entry['status']}:{entry['failure_code'] or 'unspecified'}"
        problems[(str(entry["intent__template_code"]), str(entry["intent__channel"]))][label] = int(
            entry["count"]
        )

    for key, row in rows.items():
        row.suppressed_reasons = dict(
            sorted(reasons.get(key, {}).items(), key=lambda item: -item[1])
        )
        row.delivery_problems = dict(
            sorted(problems.get(key, {}).items(), key=lambda item: -item[1])
        )
    return sorted(
        rows.values(),
        key=lambda row: (
            not row.needs_attention,
            -row.problem_share,
            -row.total,
            row.template_code,
        ),
    )


class NotificationHealthRowSerializer(serializers.Serializer[NotificationHealthRow]):
    template_code = serializers.CharField()
    #: A plain string, not an enum: a second "channel" choice set would rename the published
    #: `ChannelEnum` that the preference screens are built against.
    channel = serializers.CharField()
    total = serializers.IntegerField()
    sent = serializers.IntegerField()
    pending = serializers.IntegerField()
    failed = serializers.IntegerField()
    suppressed = serializers.IntegerField()
    problem_share = serializers.FloatField()
    needs_attention = serializers.BooleanField()
    suppressed_reasons = serializers.DictField(child=serializers.IntegerField())
    delivery_problems = serializers.DictField(child=serializers.IntegerField())


class NotificationHealthSerializer(serializers.Serializer[dict[str, object]]):
    since = serializers.DateTimeField()
    rows = NotificationHealthRowSerializer(many=True)


class NotificationHealthView(APIView):
    """`GET /operations/notification-health/?hours=24` — Operations only."""

    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_notification_health",
        parameters=[
            OpenApiParameter(
                "hours",
                int,
                description=f"How far back to look, 1 to {MAX_WINDOW_HOURS}. Default 24.",
            )
        ],
        responses={200: NotificationHealthSerializer},
    )
    def get(self, request: Request) -> Response:
        try:
            hours = int(request.query_params.get("hours", "24"))
        except ValueError:
            hours = 24
        hours = max(1, min(hours, MAX_WINDOW_HOURS))
        since = timezone.now() - timedelta(hours=hours)
        return Response(
            NotificationHealthSerializer(
                {"since": since, "rows": notification_health(since=since)}
            ).data
        )

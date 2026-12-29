"""A customer reports a stay listing. Each report is a case for the safety team.

The case is about the host (cases have no stay subject), so the listing is named in its summary
and detail. Nothing is hidden by a report alone: Operations decides, on the Stays screen.
"""

from __future__ import annotations

from typing import Any

from django.db import models
from django.utils import timezone

from apps.cases.models import OperationsCase
from apps.cases.services import open_case
from apps.stay.models import Property

_TITLE_CHARS = 160


class StayReportReason(models.TextChoices):
    SCAM = "SCAM", "Scam, or asks for money before a visit"
    WRONG_DETAILS = "WRONG_DETAILS", "Wrong photos, price or details"
    OFFENSIVE_CONTENT = "OFFENSIVE_CONTENT", "Offensive words or photos"
    OFFENSIVE_REVIEW = "OFFENSIVE_REVIEW", "Offensive or fake guest review"
    UNSAFE = "UNSAFE", "Unsafe place or owner behaviour"
    OTHER = "OTHER", "Something else"


def report_stay(*, prop: Property, reporter: Any, reason: str, detail: str = "") -> OperationsCase:
    """Open one case: a customer reporting the same stay again that day adds no second one."""
    label = StayReportReason(reason).label
    lines = [f"Reason: {label}", f"Stay: {prop.title} ({prop.id})"]
    if detail.strip():
        lines.append(f"Customer wrote: {detail.strip()}")
    return open_case(
        kind=OperationsCase.Kind.LISTING_ABUSE,
        severity=(
            OperationsCase.Severity.HIGH
            if reason == StayReportReason.UNSAFE
            else OperationsCase.Severity.NORMAL
        ),
        partner_id=prop.host_id,
        summary=f"Stay reported: {prop.title[:_TITLE_CHARS]}",
        detail="\n".join(lines),
        opened_by=reporter,
        idempotency_key=f"stay-report:{prop.id}:{reporter.id}:{timezone.localdate():%Y%m%d}",
    )

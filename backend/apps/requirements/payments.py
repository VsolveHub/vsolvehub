"""Which payments belong to a request, whatever they bought: the one place that knows them all."""

from collections.abc import Collection
from uuid import UUID

from apps.requirements.models import (
    BookingFee,
    EngagementAmendment,
    EngagementStage,
    QuoteUnlock,
    VisitPlan,
)


def requirement_payment_ids(requirement_ids: Collection[UUID]) -> dict[UUID, list[UUID | None]]:
    """Fees, unlocks, visit plans, project stages and additional work, by request."""
    found: dict[UUID, list[UUID | None]] = {item: [] for item in requirement_ids}
    links = [
        model.objects.filter(
            requirement__in=requirement_ids, payment_attempt__isnull=False
        ).values_list("requirement_id", "payment_attempt_id")
        for model in (BookingFee, QuoteUnlock, VisitPlan)
    ] + [
        model.objects.filter(
            engagement__requirement__in=requirement_ids, payment_attempt__isnull=False
        ).values_list("engagement__requirement_id", "payment_attempt_id")
        for model in (EngagementStage, EngagementAmendment)
    ]
    for rows in links:
        for requirement_id, attempt_id in rows:
            found[requirement_id].append(attempt_id)
    return found


def visit_plan_payment_ids(plan: VisitPlan | None) -> list[UUID | None]:
    """The plan's own payment, and the quote unlock whose price was credited to it."""
    if plan is None:
        return []
    credited = plan.credit_unlock
    return [plan.payment_attempt_id, credited.payment_attempt_id if credited else None]

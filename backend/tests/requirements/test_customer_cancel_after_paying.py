"""A Customer who cancels a visit job after paying: cancelled at once, by fixed rules.

Owner decision, 21 Dec 2026 (docs/quote-flow-app-sync/owner-decisions.md, section 4):
- before the visit: cancelled at once, the visit fee comes back, the visit is removed;
- visit done, no estimate accepted: cancelled at once, the used visit is not refunded and the
  Partner keeps its visit fee;
- a project that has started keeps the Partner's Confirm or Dispute.
"""

import pytest
from django.utils import timezone

from apps.assignments.models import Reservation
from apps.foundation.models import OutboxEvent
from apps.notifications.templates_registry import render_notification
from apps.requirements import cancellations
from apps.requirements.models import (
    CustomerRequirement,
    RequirementCancellation,
    SiteVisit,
    VendorInvitation,
    VisitPlan,
    VisitPlanShare,
)
from apps.requirements.notifications import NOTIFICATION_ROUTES

from .conftest import M2World
from .test_customer_booked_visits import _choose_and_submit

pytestmark = pytest.mark.django_db

CUSTOMER = RequirementCancellation.ActorRole.CUSTOMER
PARTNER = RequirementCancellation.ActorRole.PARTNER


def _paid_booked_visit(world: M2World) -> tuple[CustomerRequirement, VisitPlanShare, SiteVisit]:
    """One paid visit plan with one Partner booked on the Customer's chosen time."""
    requirement = _choose_and_submit(world, size=1)
    share = requirement.visit_plan.shares.get()
    invitation = VendorInvitation.objects.get(requested_visit_share=share, partner=world.vendor)
    accepted = world.vendor_client.post(
        f"/api/v1/partner/enquiries/{invitation.id}/accept/",
        format="json",
        HTTP_IDEMPOTENCY_KEY="cancel-test-accept",
    )
    assert accepted.status_code == 200
    now = timezone.now()
    VisitPlan.objects.filter(pk=share.plan_id).update(
        status=VisitPlan.Status.ACTIVE, charged_at=now
    )
    VisitPlanShare.objects.filter(pk=share.pk).update(
        status=VisitPlanShare.Status.COMMITTED,
        matching_status=VisitPlanShare.MatchingStatus.BOOKED,
        committed_at=now,
        partner=world.vendor,
    )
    visit = SiteVisit.objects.get(plan_share=share)
    visit.status = SiteVisit.Status.SCHEDULED
    visit.scheduled_for = share.requested_start or now
    visit.save(update_fields=("status", "scheduled_for", "updated_at"))
    share.refresh_from_db()
    requirement.refresh_from_db()
    return requirement, share, visit


def _cancel(world: M2World, requirement: CustomerRequirement, role: str = CUSTOMER):
    return cancellations.evaluate_cancellation(
        requirement_id=requirement.id,
        actor=world.customer if role == CUSTOMER else world.vendor.user,
        actor_role=role,
        reason_code="changed_my_mind",
    )


def test_cancel_before_the_visit_runs_at_once_and_refunds_the_visit(world: M2World) -> None:
    requirement, share, visit = _paid_booked_visit(world)

    cancellation = _cancel(world, requirement)

    assert cancellation.status == RequirementCancellation.Status.EXECUTED
    assert cancellation.requires_counterparty_confirmation is False
    requirement.refresh_from_db()
    assert requirement.status == CustomerRequirement.Status.CLOSED_CANCELLED
    share.refresh_from_db()
    assert share.status == VisitPlanShare.Status.REFUNDED
    visit.refresh_from_db()
    assert visit.status == SiteVisit.Status.CANCELLED
    invitation = VendorInvitation.objects.get(requested_visit_share=share, partner=world.vendor)
    assert invitation.status == VendorInvitation.Status.WITHDRAWN
    assert not Reservation.objects.filter(
        site_visit=visit,
        status__in=(Reservation.Status.TENTATIVE, Reservation.Status.CONFIRMED),
    ).exists()


def test_cancel_after_the_visit_without_an_estimate_keeps_the_partner_fee(
    world: M2World,
) -> None:
    requirement, share, visit = _paid_booked_visit(world)
    SiteVisit.objects.filter(pk=visit.pk).update(
        status=SiteVisit.Status.COMPLETED, completed_at=timezone.now()
    )
    VisitPlanShare.objects.filter(pk=share.pk).update(
        matching_status=VisitPlanShare.MatchingStatus.VISITED
    )

    cancellation = _cancel(world, requirement)

    assert cancellation.status == RequirementCancellation.Status.EXECUTED
    share.refresh_from_db()
    assert share.status == VisitPlanShare.Status.EARNED
    assert share.partner == world.vendor
    assert share.refund_id is None
    plan = cancellation.remedy["products"]["visit_plan"]
    assert plan["refundable_paise"] == 0
    assert plan["earned_paise"] == share.amount_paise
    visit.refresh_from_db()
    assert visit.status == SiteVisit.Status.COMPLETED


def test_running_the_cancellation_twice_pays_the_partner_once(world: M2World) -> None:
    requirement, share, visit = _paid_booked_visit(world)
    SiteVisit.objects.filter(pk=visit.pk).update(
        status=SiteVisit.Status.COMPLETED, completed_at=timezone.now()
    )
    VisitPlanShare.objects.filter(pk=share.pk).update(
        matching_status=VisitPlanShare.MatchingStatus.VISITED
    )
    cancellation = _cancel(world, requirement)

    again = cancellations.execute_cancellation(
        cancellation_id=cancellation.id, actor=world.customer
    )

    assert again.status == RequirementCancellation.Status.EXECUTED
    share.refresh_from_db()
    assert share.ledger_entry is not None
    assert (
        type(share.ledger_entry)
        .objects.filter(idempotency_key=f"m2-visit-share:{share.id}")
        .count()
        == 1
    )


def test_a_closed_request_cannot_be_cancelled_again(world: M2World) -> None:
    requirement, _share, _visit = _paid_booked_visit(world)
    _cancel(world, requirement)

    with pytest.raises(Exception, match="already closed"):
        _cancel(world, requirement)


def test_the_partner_is_told_who_to_notify(world: M2World) -> None:
    requirement, _share, _visit = _paid_booked_visit(world)

    cancellation = _cancel(world, requirement)

    event = OutboxEvent.objects.get(
        event_type="m2.cancellation.executed",
        idempotency_key=f"cancellation-executed:{cancellation.id}",
    )
    invitation = VendorInvitation.objects.get(requirement=requirement, partner=world.vendor)
    assert event.payload["vendor_invitation_id"] == str(invitation.id)
    assert event.payload["actor_role"] == "CUSTOMER"


def test_the_partner_has_its_own_plain_words() -> None:
    route = next(r for r in NOTIFICATION_ROUTES if r.event_type == "m2.cancellation.executed")

    assert route.partner_template == "m2_cancellation_executed_partner"
    rendered = render_notification(template_code=route.partner_template, context={})
    title, body = rendered.title, rendered.body
    assert "cancelled" in title.lower()
    assert "visit fee" in body


def test_a_started_project_still_needs_the_partners_answer() -> None:
    funded = {"funded_total_paise": 500_000, "stages_in_progress": 0}
    visit_only = {"funded_total_paise": 0, "confirmed_visits": 1, "stages_in_progress": 0}

    assert cancellations._project_started(funded) is True
    assert cancellations._project_started(visit_only) is False


def test_a_partner_who_cancels_after_the_visit_is_booked_still_needs_the_customer(
    world: M2World,
) -> None:
    requirement, _share, _visit = _paid_booked_visit(world)

    cancellation = _cancel(world, requirement, role=PARTNER)

    assert cancellation.status == RequirementCancellation.Status.AWAITING_CONFIRMATION

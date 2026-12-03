"""Project completion is a Customer-held OTP, not evidence-upload theatre."""

from datetime import timedelta
from decimal import Decimal
from http import HTTPStatus

import pytest
from django.core.cache import cache
from django.db.models import F
from django.utils import timezone

from apps.requirements import engagements, proposals
from apps.requirements.models import (
    CustomerRequirement,
    Engagement,
    EngagementStage,
    ProjectCompletionOtp,
    Proposal,
)
from apps.requirements.projects.completion import (
    ProjectCompletionCodeInvalidError,
    confirm_project_completion_with_code,
    issue_project_completion_code,
)
from tests.requirements.conftest import M2World
from tests.requirements.test_overall_discount import _commercial_policy, _completed_visit

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture(autouse=True)
def _clear_completion_code_cache() -> None:
    cache.clear()


def _funded_project(world: M2World) -> Engagement:
    # A paid plan visit, then an itemised estimate under an active commercial policy: the same
    # setup the overall-discount tests keep in step with the estimate rules.
    _commercial_policy(world)
    _invitation, visit = _completed_visit(world)
    proposal = proposals.submit_proposal(
        invitation_id=visit.invitation_id,
        site_visit_id=visit.id,
        estimate_type=Proposal.EstimateType.ITEM_WISE,
        item_lines=[
            {
                "category": "Electrical",
                "title": "Rewire distribution board",
                "unit": "job",
                "quantity": Decimal("1.000"),
                "rate_paise": 100_000,
            }
        ],
        material_lines=[
            {
                "title": "Copper wire",
                "unit": "metre",
                "quantity": Decimal("10.000"),
                "rate_paise": 2_000,
            }
        ],
        other_charges=[
            {"code": "TRANSPORT", "label": "Material transport", "amount_paise": 10_000}
        ],
        stages=[
            {
                "title": "Installation",
                "deliverable": "Board rewired and tested",
                "amount_paise": 110_000,
            }
        ],
        valid_until=timezone.now() + timedelta(days=7),
    )
    selection = engagements.select_proposal(
        requirement_id=proposal.requirement_id,
        proposal_id=proposal.id,
        actor=world.customer,
    )
    engagement = engagements.reconfirm_selection(selection_id=selection.id)
    EngagementStage.objects.filter(engagement=engagement).update(
        funding_state=EngagementStage.FundingState.FUNDED,
        funded_paise=F("amount_paise"),
        funded_at=timezone.now(),
    )
    Engagement.objects.filter(pk=engagement.id).update(
        status=Engagement.Status.ACTIVE,
        funded_total_paise=F("staged_total_paise"),
        work_may_start_at=timezone.now(),
        contact_released_at=timezone.now(),
    )
    return Engagement.objects.get(pk=engagement.id)


def test_database_stores_only_a_hash_and_partner_cannot_read_the_code(world: M2World) -> None:
    engagement = _funded_project(world)

    issued = issue_project_completion_code(
        engagement_id=engagement.id,
        customer=world.customer,
    )

    challenge = ProjectCompletionOtp.objects.get(engagement=engagement)
    assert issued.digits is not None
    assert issued.digits not in challenge.code_hash
    response = world.vendor_client.get(f"/api/v1/engagements/{engagement.id}/completion-code/")
    assert response.status_code == HTTPStatus.NOT_FOUND


def test_wrong_code_spends_an_attempt_even_though_completion_is_refused(world: M2World) -> None:
    engagement = _funded_project(world)
    issue_project_completion_code(engagement_id=engagement.id, customer=world.customer)

    with pytest.raises(ProjectCompletionCodeInvalidError):
        confirm_project_completion_with_code(
            engagement_id=engagement.id,
            partner_user=world.vendor.user,
            code="000000",
        )

    assert ProjectCompletionOtp.objects.get(engagement=engagement).failed_attempts == 1


def test_completion_codes_are_four_digits_and_the_project_says_so(world: M2World) -> None:
    engagement = _funded_project(world)

    response = world.customer_client.post(f"/api/v1/engagements/{engagement.id}/completion-code/")

    assert response.status_code == HTTPStatus.CREATED
    body = response.json()
    assert len(body["code"]) == 4
    assert body["code_length"] == 4
    read = world.vendor_client.get(f"/api/v1/engagements/{engagement.id}/")
    assert read.status_code == HTTPStatus.OK
    assert read.json()["completion_code_length"] == 4


def test_a_wrong_completion_code_publishes_how_many_tries_are_left(world: M2World) -> None:
    engagement = _funded_project(world)
    issue_project_completion_code(engagement_id=engagement.id, customer=world.customer)
    max_attempts = ProjectCompletionOtp.objects.get(engagement=engagement).max_attempts

    response = world.vendor_client.post(
        f"/api/v1/partner/engagements/{engagement.id}/completion/",
        {"code": "99999"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="completion-tries-left",
    )

    assert response.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    error = response.json()["error"]
    assert error["code"] == "m2_project_completion_code_invalid"
    assert error["details"] == {"attempts_remaining": max_attempts - 1}
    # The regression: the spent guess used to roll back with the refusal, so over HTTP the
    # five-try limit never applied.
    assert ProjectCompletionOtp.objects.get(engagement=engagement).failed_attempts == 1

    # The same key may be used again for the corrected code: a refusal is not a stored answer.
    retry = world.vendor_client.post(
        f"/api/v1/partner/engagements/{engagement.id}/completion/",
        {"code": "99998"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="completion-tries-left",
    )
    assert retry.status_code == HTTPStatus.UNPROCESSABLE_ENTITY
    assert retry.json()["error"]["details"] == {"attempts_remaining": max_attempts - 2}
    assert ProjectCompletionOtp.objects.get(engagement=engagement).failed_attempts == 2


def test_customer_code_closes_all_stages_without_evidence(world: M2World) -> None:
    engagement = _funded_project(world)
    issued = issue_project_completion_code(
        engagement_id=engagement.id,
        customer=world.customer,
    )

    completed = confirm_project_completion_with_code(
        engagement_id=engagement.id,
        partner_user=world.vendor.user,
        code=issued.digits or "",
    )

    assert completed.status in (Engagement.Status.COMPLETED, Engagement.Status.WARRANTY)
    assert not completed.stages.exclude(status=EngagementStage.Status.RELEASED).exists()
    completed.requirement.refresh_from_db()
    assert completed.requirement.status == CustomerRequirement.Status.CLOSED_COMPLETE
    challenge = ProjectCompletionOtp.objects.get(engagement=engagement)
    assert challenge.consumed_at is not None
    assert challenge.consumed_by_id == world.vendor.user_id


def test_another_partner_cannot_complete_the_project(world: M2World) -> None:
    engagement = _funded_project(world)
    issued = issue_project_completion_code(
        engagement_id=engagement.id,
        customer=world.customer,
    )

    response = world.other_vendor_client.post(
        f"/api/v1/partner/engagements/{engagement.id}/completion/",
        {"code": issued.digits},
        format="json",
        HTTP_IDEMPOTENCY_KEY="foreign-partner-completion",
    )

    assert response.status_code == HTTPStatus.NOT_FOUND


def test_customer_cannot_bypass_the_partner_code_entry(world: M2World) -> None:
    engagement = _funded_project(world)

    response = world.customer_client.post(
        f"/api/v1/engagements/{engagement.id}/completion/",
        {},
        format="json",
        HTTP_IDEMPOTENCY_KEY="customer-project-completion-bypass",
    )

    assert response.status_code == HTTPStatus.CONFLICT
    # A5 projects close only through the Partner entering the code (EngagementCompletionView).
    assert response.json()["error"]["code"] == "m2_requirement_transition_not_allowed"

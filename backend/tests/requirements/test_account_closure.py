"""Open workforce and project requests block account deletion; finished ones do not."""

import pytest

from apps.identity import account_deletion
from apps.identity.account_deletion import AccountDeletionRefusedError, request_account_deletion
from apps.identity.models import AccountScope
from apps.requirements import services
from apps.requirements.models import CustomerRequirement, Engagement, Proposal
from tests.requirements.conftest import M2World, draft_requirement, submitted_requirement

pytestmark = pytest.mark.django_db

CUSTOMER_SIDE = frozenset({AccountScope.CUSTOMER})
PARTNER_SIDE = frozenset({AccountScope.PARTNER})


def _close(requirement: CustomerRequirement, status: str) -> None:
    services.close_requirement(requirement_id=requirement.id, status=status, reason_code="test")


def _engagement(world: M2World, requirement: CustomerRequirement, status: str) -> Engagement:
    return Engagement.objects.create(
        requirement=requirement,
        partner=world.vendor,
        customer=world.customer,
        archetype=requirement.archetype,
        commercial_mode=Engagement.CommercialMode.LEAD_ONLY,
        status=status,
        total_paise=960_000,
        tax_paise=0,
        tax_basis=Proposal.TaxBasis.INCLUSIVE,
        staged_total_paise=960_000,
    )


def test_an_open_request_blocks_the_customer_account(world: M2World) -> None:
    submitted_requirement(world=world)

    with pytest.raises(AccountDeletionRefusedError) as refused:
        request_account_deletion(user=world.customer, current_session_key=None, scope="CUSTOMER")

    assert refused.value.code == "account_deletion_open_work"


@pytest.mark.parametrize(
    "status",
    [CustomerRequirement.Status.CLOSED_COMPLETE, CustomerRequirement.Status.CLOSED_CANCELLED],
)
def test_a_closed_request_does_not_block(world: M2World, status: str) -> None:
    _close(submitted_requirement(world=world), status)

    assert account_deletion._open_booking_count(world.customer, CUSTOMER_SIDE) == 0


def test_a_draft_never_sent_does_not_block(world: M2World) -> None:
    draft_requirement(world=world)

    assert account_deletion._open_booking_count(world.customer, CUSTOMER_SIDE) == 0


@pytest.mark.parametrize(
    "status",
    [
        Engagement.Status.PENDING_START,
        Engagement.Status.ACTIVE,
        Engagement.Status.COMPLETING,
        Engagement.Status.DISPUTED,
    ],
)
def test_an_open_engagement_blocks_the_vendor(world: M2World, status: str) -> None:
    requirement = submitted_requirement(world=world)
    engagement = _engagement(world, requirement, Engagement.Status.ACTIVE)
    Engagement.objects.filter(pk=engagement.pk).update(
        status=status,
        disputed_at=engagement.created_at if status == Engagement.Status.DISPUTED else None,
    )

    assert account_deletion._open_booking_count(world.vendor.user, PARTNER_SIDE) == 1


def test_a_finished_or_warranty_engagement_does_not_block_the_vendor(world: M2World) -> None:
    requirement = submitted_requirement(world=world)
    engagement = _engagement(world, requirement, Engagement.Status.ACTIVE)
    _close(requirement, CustomerRequirement.Status.CLOSED_COMPLETE)
    Engagement.objects.filter(pk=engagement.pk).update(status=Engagement.Status.WARRANTY)

    assert account_deletion._open_booking_count(world.vendor.user, PARTNER_SIDE) == 0
    assert account_deletion._open_booking_count(world.customer, CUSTOMER_SIDE) == 0


def test_an_engagement_left_behind_by_a_cancelled_request_does_not_block(world: M2World) -> None:
    requirement = submitted_requirement(world=world)
    _engagement(world, requirement, Engagement.Status.ACTIVE)
    _close(requirement, CustomerRequirement.Status.CLOSED_CANCELLED)

    assert account_deletion._open_booking_count(world.vendor.user, PARTNER_SIDE) == 0

"""Operations' review of capability requests — the missing half of "crew lead approval".

Everything that moves a `PartnerCapability` through review already existed
(`capabilities.transition_capability`: the state machine, the note rules, the audit row and the
outbox events for approval and suspension). What did not exist was a way for a person in Operations
to reach it: only shell and seed scripts could move a request from `UNDER_REVIEW` to `APPROVED`.

This module is the thin seam between the Operations API and that command. It adds no rule of its
own beyond naming the five decisions and making each one idempotent by state.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from typing import Final

from django.db.models import Count, Q, QuerySet
from rest_framework.exceptions import NotFound

from apps.identity.models import User
from apps.partners.capabilities import transition_capability
from apps.partners.exceptions import CapabilityTransitionError
from apps.partners.models import (
    PartnerCapability,
    PartnerCrewMembership,
    PartnerServiceArea,
)

DECISION_APPROVE: Final = "approve"
DECISION_REQUEST_CHANGES: Final = "request_changes"
DECISION_REJECT: Final = "reject"
DECISION_SUSPEND: Final = "suspend"
DECISION_REINSTATE: Final = "reinstate"
DECISIONS: Final = (
    DECISION_APPROVE,
    DECISION_REQUEST_CHANGES,
    DECISION_REJECT,
    DECISION_SUSPEND,
    DECISION_REINSTATE,
)

#: Decisions that must carry a note saying why. The first two because the Partner's only next
#: action is to fix something or ask; suspension because it takes a livelihood away and the
#: Partner reads the note as the reason.
_NOTE_REQUIRED: Final = (DECISION_REQUEST_CHANGES, DECISION_REJECT, DECISION_SUSPEND)

_TARGET: Final[dict[str, str]] = {
    DECISION_APPROVE: PartnerCapability.Status.APPROVED,
    DECISION_REQUEST_CHANGES: PartnerCapability.Status.CHANGES_REQUIRED,
    DECISION_REJECT: PartnerCapability.Status.REJECTED,
    DECISION_SUSPEND: PartnerCapability.Status.SUSPENDED,
    DECISION_REINSTATE: PartnerCapability.Status.APPROVED,
}

_REASON_CODE: Final[dict[str, str]] = {
    DECISION_APPROVE: "operations_approved",
    DECISION_REQUEST_CHANGES: "operations_changes_requested",
    DECISION_REJECT: "operations_rejected",
    DECISION_SUSPEND: "operations_suspended",
    DECISION_REINSTATE: "operations_reinstated",
}

#: A list longer than this is a filter the reviewer forgot, not a queue.
LIST_LIMIT: Final = 200


@dataclass(frozen=True, slots=True)
class CapabilityRequestRow:
    capability: PartnerCapability
    areas: list[tuple[uuid.UUID, str]]
    crew_size: int


def capability_requests(
    *,
    status: str | None = None,
    archetypes: Collection[str] = (),
    partner_id: uuid.UUID | None = None,
    capability_id: uuid.UUID | None = None,
) -> list[CapabilityRequestRow]:
    """Capability requests, oldest waiting first, narrowed by status, archetypes and partner."""
    queryset: QuerySet[PartnerCapability] = (
        PartnerCapability.objects.select_related(
            "partner__application", "variant__service__subcategory__category"
        )
        .prefetch_related("service_areas")
        .annotate(
            crew_size=Count(
                "partner__crew_memberships",
                filter=Q(partner__crew_memberships__status=PartnerCrewMembership.Status.ACTIVE),
                distinct=True,
            )
        )
    )
    if status:
        queryset = queryset.filter(status=status)
    if archetypes:
        queryset = queryset.filter(archetype__in=tuple(archetypes))
    if partner_id is not None:
        queryset = queryset.filter(partner_id=partner_id)
    if capability_id is not None:
        queryset = queryset.filter(pk=capability_id)
    rows: list[CapabilityRequestRow] = []
    for capability in queryset.order_by("created_at", "id")[:LIST_LIMIT]:
        scoped = [(area.id, area.name) for area in capability.service_areas.all()]
        if scoped:
            areas = sorted(scoped, key=lambda item: item[1])
        else:
            # Empty means every area the partner serves (see `PartnerCapability.service_areas`).
            areas = sorted(
                (
                    (link.service_area_id, link.service_area.name)
                    for link in PartnerServiceArea.objects.filter(
                        partner=capability.partner, is_active=True
                    ).select_related("service_area")
                ),
                key=lambda item: item[1],
            )
        rows.append(
            CapabilityRequestRow(
                capability=capability,
                areas=areas,
                crew_size=int(getattr(capability, "crew_size", 0)),
            )
        )
    return rows


def decide_capability(
    *, capability_id: uuid.UUID, decision: str, note: str, actor: User
) -> PartnerCapability:
    """Apply one Operations decision through `transition_capability`.

    Idempotent by state: asking for a decision whose outcome is already the capability's status
    returns it untouched, so a double tap or a retry settles on one audit row. Everything else —
    the allowed moves, the note rule on changes and rejection, the audit row, the approval and
    suspension events — is `transition_capability`'s.
    """
    if decision not in DECISIONS:
        raise CapabilityTransitionError("That is not a decision Operations can take.")
    note = note.strip()
    if decision in _NOTE_REQUIRED and not note:
        raise CapabilityTransitionError("Say what the partner needs to know before sending this.")
    capability = PartnerCapability.objects.filter(pk=capability_id).first()
    if capability is None:
        raise NotFound("Capability request was not found.")
    target = _TARGET[decision]
    if capability.status == target:
        return capability
    if decision == DECISION_REINSTATE and capability.status != PartnerCapability.Status.SUSPENDED:
        raise CapabilityTransitionError("Only a suspended capability can be reinstated.")
    if decision == DECISION_APPROVE and capability.status == PartnerCapability.Status.SUSPENDED:
        raise CapabilityTransitionError("Reinstate a suspended capability instead of approving.")
    return transition_capability(
        capability_id=capability_id,
        to_status=target,
        actor=actor,
        reason_code=_REASON_CODE[decision],
        reason=note,
    )

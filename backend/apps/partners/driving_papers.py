"""Driving papers: the licence, car papers and permit of ride captains and shared-ride car owners.

Unlike the rest of an application these stop being valid while the partner works, so they can be
renewed after approval. The rule for "is this paper good on that day?" lives here, and the reviewer
types the last valid day when they approve it.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.partners.models import PartnerApplication, PartnerDocument, PartnerProfile

__all__ = [
    "APPROVED",
    "CHECKING",
    "EXPIRED",
    "EXPIRES_SOON",
    "MISSING",
    "PAPER_STATES",
    "REJECTED",
    "PaperState",
    "latest_papers",
    "paper_state",
    "valid_paper_filter",
    "waiting_renewals",
]

_Kind = PartnerDocument.Kind

MISSING: Final = "MISSING"
CHECKING: Final = "CHECKING"
APPROVED: Final = "APPROVED"
EXPIRES_SOON: Final = "EXPIRES_SOON"
EXPIRED: Final = "EXPIRED"
REJECTED: Final = "REJECTED"
PAPER_STATES: Final = (MISSING, CHECKING, APPROVED, EXPIRES_SOON, EXPIRED, REJECTED)


@dataclass(frozen=True, slots=True)
class PaperState:
    kind: str
    status: str
    #: The approved paper's last valid day, if it has one.
    expires_on: date | None
    #: A newer version is waiting for a check while the approved one still works.
    renewal_checking: bool
    document_id: str | None
    review_reason: str


def valid_paper_filter(kind: str, *, on_day: date) -> Q:
    """Approved papers of `kind` whose recorded last day is `on_day` or later.

    A paper with no recorded last day does not count: the reviewer is asked for one, and a permit
    or a policy nobody dated cannot be relied on.
    """
    return Q(kind=kind, status=PartnerDocument.Status.APPROVED, expires_on__gte=on_day)


def _state(kind: str, documents: list[PartnerDocument], day: date) -> PaperState:
    """`documents` is every version of one kind, newest first."""
    newest = documents[0] if documents else None
    approved = next((d for d in documents if d.status == PartnerDocument.Status.APPROVED), None)
    waiting = newest is not None and newest.status == PartnerDocument.Status.PENDING
    shown = approved or newest
    if approved is not None:
        if approved.expires_on is not None and approved.expires_on < day:
            status = CHECKING if waiting else EXPIRED
        elif approved.expires_on is not None and approved.expires_on <= day + timedelta(
            days=int(settings.DRIVING_PAPER_WARNING_DAYS)
        ):
            status = EXPIRES_SOON
        else:
            status = APPROVED
    elif waiting:
        status = CHECKING
    else:
        status = REJECTED if newest is not None else MISSING
    refused = newest is not None and newest.status == PartnerDocument.Status.REJECTED
    return PaperState(
        kind=kind,
        status=status,
        expires_on=approved.expires_on if approved is not None else None,
        renewal_checking=waiting and approved is not None,
        document_id=str(shown.id) if shown is not None else None,
        review_reason=newest.review_reason if newest is not None and refused else "",
    )


def latest_papers(partner: PartnerProfile, kinds: tuple[str, ...]) -> list[PaperState]:
    """Where each of these papers stands today, in the order asked for."""
    by_kind: dict[str, list[PartnerDocument]] = {kind: [] for kind in kinds}
    for document in PartnerDocument.objects.filter(
        application__partner=partner, kind__in=kinds
    ).order_by("-version"):
        by_kind[document.kind].append(document)
    day = timezone.localdate()
    return [_state(kind, by_kind[kind], day) for kind in kinds]


def paper_state(partner: PartnerProfile, kind: str) -> PaperState:
    return latest_papers(partner, (kind,))[0]


def waiting_renewals() -> models.QuerySet[PartnerDocument]:
    """Papers sent after approval that still need a check, longest waiting first."""
    return (
        PartnerDocument.objects.filter(
            status=PartnerDocument.Status.PENDING,
            application__status=PartnerApplication.Status.APPROVED,
            kind__in=PartnerApplication.RENEWABLE_DOCUMENT_KINDS,
        )
        .select_related("application__partner__user")
        .order_by("uploaded_at", "id")
    )

"""Shared eligibility for Partner accounts with an unfinished erasure request.

Deleting a Customer account does not touch the same person's Partner work.

Keep approval and listings intact during the grace period: cancelling deletion restores
eligibility without guessing which listings used to be published.
"""

import uuid

from django.db.models import QuerySet

from apps.identity.models import AccountScope, PrivacyRequest


def pending_deletion_user_ids() -> QuerySet[PrivacyRequest, uuid.UUID]:
    return PrivacyRequest.objects.filter(
        kind=PrivacyRequest.Kind.ERASURE,
        status__in=PrivacyRequest.OPEN_STATUSES,
        # Blank is a request filed before the accounts were separated.
        scope__in=(AccountScope.PARTNER, ""),
    ).values_list("user_id", flat=True)


def account_is_closing(user_id: uuid.UUID) -> bool:
    return pending_deletion_user_ids().filter(user_id=user_id).exists()

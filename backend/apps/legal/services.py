"""Recording that a user accepted the legal documents shown to them.

An acceptance is an `identity.ConsentReceipt`: one per user, document and version, kept with
where it happened (`source`). Recording the same acceptance again is a no-op, so a client may
send it on every sign-in or checkout without creating duplicates.

Only a client that showed the documents sends this. An older app that never showed the line
records nothing, rather than a receipt for wording its user never saw.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Final

from django.db import transaction

from apps.identity.models import ConsentReceipt, User
from apps.identity.services import record_consent
from apps.legal.registry import LegalDocument, get_published

ACCEPTANCE_SOURCES: Final = ("sign_in", "checkout", "booking", "enquiry", "application")


class UnknownLegalDocumentError(ValueError):
    def __init__(self, slugs: Sequence[str]) -> None:
        super().__init__(", ".join(slugs))
        self.slugs = tuple(slugs)


def record_acceptance(
    *, user: User, slugs: Sequence[str], source: str
) -> list[tuple[LegalDocument, ConsentReceipt]]:
    found = {slug: get_published(slug) for slug in dict.fromkeys(slugs)}
    missing = [slug for slug, document in found.items() if document is None]
    if missing:
        raise UnknownLegalDocumentError(missing)
    documents = [document for document in found.values() if document is not None]
    accepted: list[tuple[LegalDocument, ConsentReceipt]] = []
    with transaction.atomic():
        for document in documents:
            receipt = record_consent(
                user=user,
                purpose=document.consent_purpose,
                policy_version=document.version,
                source=source,
            )
            accepted.append((document, receipt))
    return accepted

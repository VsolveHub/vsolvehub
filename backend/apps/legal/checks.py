"""`manage.py check` (and so the deploy) stops on a legal document that cannot be published."""

from __future__ import annotations

from typing import Any

from django.core import checks

from apps.legal.booking_terms import (
    BOOKING_BASE_DOCUMENTS,
    SERVICE_TERMS_BY_CATEGORY,
    SERVICE_TERMS_BY_SUBCATEGORY,
)
from apps.legal.registry import LegalDocumentError, all_documents


@checks.register()
def legal_documents_load(**_kwargs: Any) -> list[checks.CheckMessage]:
    try:
        documents = all_documents()
    except (LegalDocumentError, OSError) as exc:
        return [
            checks.Error(
                f"A legal document cannot be published: {exc}",
                hint="Fix the file in apps/legal/documents/.",
                id="legal.E001",
            )
        ]
    named = {
        *BOOKING_BASE_DOCUMENTS,
        *SERVICE_TERMS_BY_CATEGORY.values(),
        *SERVICE_TERMS_BY_SUBCATEGORY.values(),
    }
    return [
        checks.Error(
            f"Booking terms name {slug!r}, which is not in apps/legal/documents/.",
            id="legal.E002",
        )
        for slug in sorted(named - documents.keys())
    ]

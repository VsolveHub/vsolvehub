"""Which documents a customer agrees to when they book: the platform terms and service terms.

Keyed by the catalog's category and subcategory slugs (`/api/v1/categories/`). A subcategory
adds its own terms on top of its category's: moving house is a home service and a packers and
movers job, so a Home Shifting booking names both. A category with no entry here gets the
platform documents only, never a guess.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Final

from apps.legal.registry import LegalDocument, get_published

# Always named at checkout, in this order.
BOOKING_BASE_DOCUMENTS: Final = ("terms", "privacy-policy", "cancellation-refund-policy")

SERVICE_TERMS_BY_CATEGORY: Final[dict[str, str]] = {
    "technician": "technician-terms",
    "electrician": "technician-terms",
    "plumber": "technician-terms",
    "ac-services": "technician-terms",
    "home-services": "home-services-terms",
    "beautician": "beauty-terms",
    "pet-services": "pet-care-terms",
    "construction": "construction-terms",
    "events": "events-media-terms",
    "manpower": "manpower-terms",
    "career-jobs": "jobs-terms",
    "rental-services": "rentals-terms",
    "self-drive-vehicles": "rentals-terms",
    "rooms-pg-hostel-hotels": "rooms-pg-terms",
}

SERVICE_TERMS_BY_SUBCATEGORY: Final[dict[str, str]] = {
    "home-shifting": "packers-movers-terms",
    "elder-care": "healthcare-terms",
    "construction-labour": "construction-labour-terms",
}


def booking_documents(
    *, categories: Iterable[str] = (), subcategories: Iterable[str] = ()
) -> list[LegalDocument]:
    slugs: list[str] = list(BOOKING_BASE_DOCUMENTS)
    slugs.extend(
        SERVICE_TERMS_BY_CATEGORY[category]
        for category in categories
        if category in SERVICE_TERMS_BY_CATEGORY
    )
    slugs.extend(
        SERVICE_TERMS_BY_SUBCATEGORY[subcategory]
        for subcategory in subcategories
        if subcategory in SERVICE_TERMS_BY_SUBCATEGORY
    )
    documents: list[LegalDocument] = []
    for slug in dict.fromkeys(slugs):
        document = get_published(slug)
        if document is not None:
            documents.append(document)
    return documents

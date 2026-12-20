"""The legal documents: every file publishes cleanly, and the API serves and records them.

The text was drafted in a chat assistant and cleaned before it was added. These tests keep the
leftovers out for good (chat lines, emoji, placeholders, the wrong company name) and pin the
contact details every page states.
"""

from __future__ import annotations

import re
from http import HTTPStatus

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.identity.models import ConsentReceipt, User
from apps.legal import company
from apps.legal.booking_terms import (
    SERVICE_TERMS_BY_CATEGORY,
    SERVICE_TERMS_BY_SUBCATEGORY,
    booking_documents,
)
from apps.legal.checks import legal_documents_load
from apps.legal.registry import (
    DOCUMENTS_DIR,
    LegalDocumentError,
    all_documents,
    parse_document,
    published_documents,
    tokens,
)

PUBLISHED = {
    "terms",
    "home-services-terms",
    "technician-terms",
    "construction-terms",
    "construction-labour-terms",
    "manpower-terms",
    "jobs-terms",
    "healthcare-terms",
    "rooms-pg-terms",
    "rentals-terms",
    "events-media-terms",
    "beauty-terms",
    "pet-care-terms",
    "packers-movers-terms",
    "privacy-policy",
    "cancellation-refund-policy",
    "payment-policy",
    "partner-policy",
    "kyc-verification-policy",
    "review-rating-policy",
    "vcoins-referral-policy",
    "safety-policy",
    "ai-policy",
    "prohibited-activities-policy",
    "intellectual-property-policy",
    "grievance-redressal-policy",
}
RIDES = {"ride-mobility-terms", "courier-delivery-terms"}


def _all_text(slug: str) -> str:
    document = all_documents()[slug]
    parts = [document.title, *document.summary]
    for block in document.blocks:
        parts.extend([block.text, *block.items, *(" ".join(row) for row in block.rows)])
    return "\n".join(parts)


def test_every_document_file_loads_and_the_system_check_is_clean() -> None:
    assert set(all_documents()) == PUBLISHED | RIDES
    assert legal_documents_load() == []


def test_drafts_for_services_not_offered_are_never_loaded() -> None:
    drafts = {path.stem for path in (DOCUMENTS_DIR / "drafts").glob("*.md")}
    assert drafts == {
        "property-terms",
        "education-terms",
        "stores-terms",
        "vehicle-care-terms",
        "vehicle-documents-terms",
    }
    assert not drafts & set(all_documents())


@pytest.mark.parametrize("slug", sorted(PUBLISHED | RIDES))
def test_no_chat_leftovers_placeholders_or_old_names(slug: str) -> None:
    text = _all_text(slug)
    assert "{{" not in text
    assert "[DD/MM/YYYY]" not in text
    assert "VSOLVEHUB PRIVATE LIMITED" not in text
    assert not re.search(r"\[[^\]]*(address|email|name|phone|hours|●)[^\]]*\]", text, re.I)
    assert not re.search(r"[\U0001F300-\U0001FAFF☀-➿]", text), "emoji"
    assert not re.search(r"\b(cheyy\w*|untundi|pettandi|kavali|Absolutely)\b", text, re.I)
    assert not re.search(r"\(Consumer Affairs\)|\(Ministry of", text)
    assert "Developer Implementation" not in text
    assert "CHECKBOX" not in text
    assert "@vsolvehub.com" not in text.replace(company.SUPPORT_EMAIL, "")


def test_contact_details_are_the_ones_the_owner_gave() -> None:
    grievance = _all_text("grievance-redressal-policy")
    for value in (
        "V SOLVE HUB PRIVATE LIMITED",
        "Hanumakonda Ramya",
        "support@vsolvehub.com",
        "+91 879 056 4634",
        "Jawahar Nagar, Khairatabad, Hyderabad, Telangana 500045, India",
    ):
        assert value in grievance
    assert "within 48 hours" in grievance
    assert "within one month" in grievance
    # The building number stays off the public pages.
    assert "8-3-228" not in "".join(_all_text(slug) for slug in all_documents())


def test_live_rules_are_filled_from_settings() -> None:
    with override_settings(M1_QUALITY_DISPUTE_WINDOW_HOURS=48, M1_RESCHEDULE_FREE_NOTICE_HOURS=6):
        summary = " ".join(all_documents()["cancellation-refund-policy"].summary)
    assert "within 48 hours of completion" in summary
    assert "up to 6 hours before" in summary
    assert tokens()["effective_date"] == "17 December 2026"


def test_an_unknown_token_breaks_loading_instead_of_publishing_braces() -> None:
    source = (
        "---\nslug: x\ntitle: X\ngroup: policy\nstatus: published\naudience: all\n---\n\n"
        "## 1. A\n\nCall {{nobody}}.\n"
    )
    with pytest.raises(LegalDocumentError, match="nobody"):
        parse_document(source, where="x.md", values=tokens())


def test_blocks_keep_headings_lists_and_tables() -> None:
    source = (
        "---\nslug: x\ntitle: X\ngroup: policy\nstatus: published\naudience: all\n"
        "summary:\n  - One.\n  - Two.\n---\n\n"
        "## 1. Scope\n\nIntro.\n\n- a\n- b\n\n### 1.1 Detail\n\n"
        "| H | I |\n|---|---|\n| c | d |\n\n## 2. Scope\n"
    )
    document = parse_document(source, where="x.md", values=tokens())
    assert document.summary == ("One.", "Two.")
    kinds = [block.type for block in document.blocks]
    assert kinds == ["heading", "paragraph", "list", "heading", "table", "heading"]
    assert document.blocks[2].items == ("a", "b")
    assert document.blocks[4].rows == (("H", "I"), ("c", "d"))
    # Two headings with the same text still get distinct link targets.
    assert document.blocks[0].anchor == "1-scope"
    assert document.blocks[5].anchor == "2-scope"


@override_settings(RIDES_ACCESS="off")
def test_rides_terms_stay_unpublished_until_rides_opens() -> None:
    assert {document.slug for document in published_documents()} == PUBLISHED
    response = APIClient().get("/api/v1/legal/documents/ride-mobility-terms/")
    assert response.status_code == HTTPStatus.NOT_FOUND


@override_settings(RIDES_ACCESS="everyone")
def test_rides_terms_are_published_with_the_launch() -> None:
    assert {document.slug for document in published_documents()} == PUBLISHED | RIDES


@override_settings(RIDES_ACCESS="off")
def test_list_endpoint_names_company_and_documents() -> None:
    response = APIClient().get("/api/v1/legal/documents/")

    assert response.status_code == HTTPStatus.OK
    body = response.json()
    assert body["effective_date"] == "2026-12-17"
    assert body["version"] == "2026-12-17"
    assert body["company"]["company_name"] == "V SOLVE HUB PRIVATE LIMITED"
    assert body["company"]["grievance_officer"] == "Hanumakonda Ramya"
    assert body["company"]["support_phone_e164"] == "+918790564634"
    assert {row["slug"] for row in body["documents"]} == PUBLISHED
    assert body["documents"][0]["slug"] == "terms"
    assert "public" in response["Cache-Control"]


def test_detail_endpoint_serves_blocks_and_summary() -> None:
    response = APIClient().get("/api/v1/legal/documents/terms/")

    assert response.status_code == HTTPStatus.OK
    body = response.json()
    assert body["title"] == "Terms & Conditions"
    assert body["summary"]
    first_heading = next(block for block in body["blocks"] if block["type"] == "heading")
    assert first_heading["level"] == 2
    assert first_heading["anchor"]


@pytest.mark.parametrize("slug", ["property-terms", "nothing-here"])
def test_detail_endpoint_refuses_drafts_and_unknown_documents(slug: str) -> None:
    response = APIClient().get(f"/api/v1/legal/documents/{slug}/")
    assert response.status_code == HTTPStatus.NOT_FOUND


def test_booking_terms_name_each_service_on_top_of_the_platform_documents() -> None:
    slugs = [
        document.slug
        for document in booking_documents(
            categories=["home-services", "electrician"], subcategories=["elder-care"]
        )
    ]
    assert slugs == [
        "terms",
        "privacy-policy",
        "cancellation-refund-policy",
        "home-services-terms",
        "technician-terms",
        "healthcare-terms",
    ]


def test_an_unmapped_category_gets_the_platform_documents_only() -> None:
    slugs = [document.slug for document in booking_documents(categories=["vehicle-services"])]
    assert slugs == ["terms", "privacy-policy", "cancellation-refund-policy"]


def test_every_mapped_service_term_is_published() -> None:
    mapped = {*SERVICE_TERMS_BY_CATEGORY.values(), *SERVICE_TERMS_BY_SUBCATEGORY.values()}
    assert mapped <= PUBLISHED


def test_booking_terms_endpoint_reads_repeated_parameters() -> None:
    response = APIClient().get(
        "/api/v1/legal/booking-terms/?category=home-services&subcategory=home-shifting"
    )
    assert response.status_code == HTTPStatus.OK
    slugs = [row["slug"] for row in response.json()["documents"]]
    assert slugs[-2:] == ["home-services-terms", "packers-movers-terms"]


@pytest.mark.django_db
def test_acceptance_records_one_receipt_per_document_and_repeats_are_no_ops() -> None:
    user = User.objects.create_user(phone_number="+919876543210")
    client = APIClient()
    client.force_authenticate(user)
    payload = {"documents": ["terms", "privacy-policy", "terms"], "shown_at": "sign_in"}

    first = client.post("/api/v1/legal/acceptances/", payload, format="json")
    second = client.post("/api/v1/legal/acceptances/", payload, format="json")

    assert first.status_code == HTTPStatus.CREATED
    assert second.status_code == HTTPStatus.CREATED
    assert [row["slug"] for row in first.json()["accepted"]] == ["terms", "privacy-policy"]
    receipts = ConsentReceipt.objects.filter(user=user).order_by("purpose")
    assert [(r.purpose, r.policy_version, r.source) for r in receipts] == [
        ("legal-privacy-policy", "2026-12-17", "sign_in"),
        ("legal-terms", "2026-12-17", "sign_in"),
    ]


@pytest.mark.django_db
def test_acceptance_refuses_a_document_that_is_not_published() -> None:
    user = User.objects.create_user(phone_number="+919876543210")
    client = APIClient()
    client.force_authenticate(user)

    response = client.post(
        "/api/v1/legal/acceptances/",
        {"documents": ["terms", "property-terms"], "shown_at": "checkout"},
        format="json",
    )

    assert response.status_code == HTTPStatus.BAD_REQUEST
    assert "property-terms" in str(response.json())
    assert not ConsentReceipt.objects.filter(user=user).exists()


@pytest.mark.django_db
def test_acceptance_needs_a_signed_in_user() -> None:
    response = APIClient().post(
        "/api/v1/legal/acceptances/", {"documents": ["terms"], "shown_at": "sign_in"}, format="json"
    )
    assert response.status_code in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN)

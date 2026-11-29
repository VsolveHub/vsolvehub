"""What a booking document calls itself, the published cancellation ladder, and the sample receipt.

Before GST registration a booking document is a **payment receipt**: it may not call itself a tax
invoice, itemise tax, or carry a GSTIN. Setting `DOCUMENT_ISSUER_GSTIN` is the one switch that turns
it into a tax invoice, and the published sample must follow the same switch.
"""

import re
from datetime import timedelta
from http import HTTPStatus
from pathlib import Path

import pytest
from django.conf import settings
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.commerce.documents import DocumentLine, DocumentSpec, render_pdf
from apps.commerce.documents.sources import (
    _line_name,
    booking_document_title,
    display_phone,
    sample_booking_receipt_spec,
)
from apps.commerce.models import TaxDocument
from apps.pricing.models import CancellationPolicy, CancellationPolicyBand

GSTIN = "36ABCDE1234F1Z5"


class TestBookingDocumentTitle:
    def test_without_a_gstin_a_booking_document_is_a_payment_receipt(self) -> None:
        with override_settings(DOCUMENT_ISSUER_GSTIN=""):
            assert booking_document_title(TaxDocument.Kind.INVOICE) == "Payment receipt"

    def test_a_gstin_turns_it_into_a_tax_invoice(self) -> None:
        with override_settings(DOCUMENT_ISSUER_GSTIN=GSTIN):
            assert booking_document_title(TaxDocument.Kind.INVOICE) == "Tax invoice"

    def test_a_credit_note_is_always_a_credit_note(self) -> None:
        for gstin in ("", GSTIN):
            with override_settings(DOCUMENT_ISSUER_GSTIN=gstin):
                assert booking_document_title(TaxDocument.Kind.CREDIT_NOTE) == "Credit note"


class TestDocumentLineName:
    """The renderer appends "x N" when N is not one; the stored label must not say it as well.

    Issued documents keep the label they were issued with: "Fan installation x 1" before
    `apps.carts.line_labels`, "Fan installation" or "Fan installation x 2" after. A quantity of 2
    used to print as "Fan installation x 2 x 2".
    """

    @pytest.mark.parametrize(
        ("label", "quantity", "expected"),
        [
            ("Fan installation x 1", 1, "Fan installation"),
            ("Fan installation x 2", 2, "Fan installation"),
            ("Fan installation", 1, "Fan installation"),
            ("Fan installation", 2, "Fan installation"),
            ("Fan installation X 3", 3, "Fan installation"),
            # A count that is not this line's quantity is part of the name, not a suffix.
            ("Pack of 2 x 1", 1, "Pack of 2"),
            ("Socket box 2", 2, "Socket box 2"),
            ("Platform fee", 1, "Platform fee"),
        ],
    )
    def test_the_count_is_said_once(self, label: str, quantity: int, expected: str) -> None:
        assert _line_name(label, quantity) == expected

    @pytest.mark.parametrize(
        ("label", "code", "expected"),
        [
            ("Allocated platform fee", "platform_fee_allocation", "Platform fee"),
            ("Platform fee", "platform_fee_allocation", "Platform fee"),
            ("Minimum visit charge top-up", "minimum_visit_topup", "Minimum visit charge"),
            (
                "Cupboard / Hinge Repair x 1",
                "task.cupboard-hinge-repair",
                "Cupboard / Hinge Repair",
            ),
        ],
    )
    def test_charges_are_named_as_the_receipt_screen_names_them(
        self, label: str, code: str, expected: str
    ) -> None:
        """The screen said "Platform fee" while the PDF of the same payment said "Allocated…"."""
        assert _line_name(label, 1, code) == expected


class TestBuyerPhone:
    """A Customer without a profile name is addressed by phone; it should read like a number."""

    @pytest.mark.parametrize(
        ("stored", "printed"),
        [
            ("+918790930575", "+91 879 093 0575"),
            # Anything else is printed as stored rather than regrouped by guesswork.
            ("+14155550100", "+14155550100"),
            ("+91879093057", "+91879093057"),
        ],
    )
    def test_an_indian_mobile_is_grouped_as_the_website_prints_numbers(
        self, stored: str, printed: str
    ) -> None:
        assert display_phone(stored) == printed


class TestSupportNumber:
    def test_the_pdf_prints_the_support_number_the_website_and_apps_publish(self) -> None:
        """The PDF printed +91 733 076 4634 while the website and apps said +91 879 056 4634.

        Compared against the shipped defaults (source text), not the running settings, so a local
        `.env` cannot make the check pass or fail.
        """
        repository = Path(settings.BASE_DIR).parent
        support_ts = repository / "frontend" / "apps" / "customer" / "lib" / "support.ts"
        if not support_ts.exists():
            pytest.skip("The frontend is not in this checkout.")
        published = re.search(
            r'DEFAULT_SUPPORT_PHONE = "(\+\d+)"', support_ts.read_text(encoding="utf-8")
        )
        settings_source = (Path(settings.BASE_DIR) / "config" / "settings" / "base.py").read_text(
            encoding="utf-8"
        )
        contact = re.search(r'"DOCUMENT_ISSUER_CONTACT",\s*default="([^"]+)"', settings_source)

        assert published is not None
        assert contact is not None
        assert published[1] in contact[1].replace(" ", "")


class TestSampleReceipt:
    def test_unregistered_sample_claims_no_tax(self) -> None:
        with override_settings(DOCUMENT_ISSUER_GSTIN="", DOCUMENT_ISSUER_ADDRESS=""):
            spec = sample_booking_receipt_spec()

        assert spec.title == "Payment receipt"
        assert spec.watermark == "SAMPLE"
        assert all(line.note == "" for line in spec.lines)
        assert "GSTIN" not in dict(spec.meta)
        assert "not a tax invoice" in spec.footnote
        # No placeholder address: an unset address is left off the page.
        assert spec.issuer_address == ""

    def test_registered_sample_carries_the_gstin_and_itemised_tax(self) -> None:
        with override_settings(DOCUMENT_ISSUER_GSTIN=GSTIN.lower()):
            spec = sample_booking_receipt_spec()

        assert spec.title == "Tax invoice"
        assert dict(spec.meta)["GSTIN"] == GSTIN
        assert any("tax" in line.note for line in spec.lines)

    def test_the_watermark_reaches_the_page(self) -> None:
        def spec(watermark: str) -> DocumentSpec:
            return DocumentSpec(
                title="Payment receipt",
                number="SAMPLE-0001",
                issued_on=timezone.now(),
                issuer_name="V Solve Hub",
                buyer_name="Sample Customer",
                lines=(DocumentLine(label="Visit", amount="₹100.00"),),
                total_label="Total paid",
                total_amount="₹100.00",
                watermark=watermark,
            )

        assert len(render_pdf(spec("SAMPLE"))) > len(render_pdf(spec("")))

    def test_the_sample_is_public_and_opens_in_the_browser(self) -> None:
        response = APIClient().get("/api/v1/legal/sample-receipt/")

        assert response.status_code == HTTPStatus.OK
        assert response["Content-Type"] == "application/pdf"
        assert response["Content-Disposition"].startswith("inline;")
        assert response.content.startswith(b"%PDF-")


@pytest.mark.django_db
class TestPublishedCancellationPolicy:
    def _policy(self) -> CancellationPolicy:
        policy = CancellationPolicy.objects.create(
            code="m1-scheduled-today",
            version=1,
            effective_from=timezone.now() - timedelta(days=1),
        )
        for order, (code, fee) in enumerate(
            (
                ("more-than-24-hours", 0),
                ("24-to-2-hours", 4_900),
                ("less-than-2-hours", 9_900),
                ("verified-arrival", 14_900),
            ),
            start=1,
        ):
            CancellationPolicyBand.objects.create(
                policy=policy,
                code=code,
                condition_text=f"Condition {order}",
                fee_paise=fee,
                display_order=order,
            )
        return policy

    def test_it_publishes_the_ladder_new_bookings_get(self) -> None:
        self._policy()

        response = APIClient().get("/api/v1/legal/cancellation-policy/")

        assert response.status_code == HTTPStatus.OK
        body = response.json()
        assert body["code"] == "m1-scheduled-today"
        assert [band["code"] for band in body["bands"]] == [
            "more-than-24-hours",
            "24-to-2-hours",
            "less-than-2-hours",
            "verified-arrival",
        ]
        assert body["bands"][1]["fee"] == {"amount_paise": 4_900, "currency": "INR"}
        assert body["reschedule_free_notice_hours"] == 4
        assert body["quality_dispute_window_hours"] == 72

    def test_an_unpublished_policy_is_a_404_not_an_empty_ladder(self) -> None:
        response = APIClient().get("/api/v1/legal/cancellation-policy/")

        assert response.status_code == HTTPStatus.NOT_FOUND

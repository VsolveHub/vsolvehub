"""The invoice and credit notes of a visit priced with GST on top, to the paisa.

The ₹499 row of the brief (docs/pricing-gst-revamp/README.md): the customer pays ₹576.13, of which
₹48.13 is tax (₹24.95 on the job, ₹23.18 on VSolveHub's part). A `less-than-2-hours` cancellation
keeps ₹99.00, which has ₹15.10 GST inside it, so the customer gets ₹477.13 back.
"""

from typing import Any

import pytest
from django.core.management import call_command
from django.db import transaction
from django.db.models import Sum
from freezegun import freeze_time

from apps.commerce.documents.sources import order_invoice_spec
from apps.commerce.models import Booking, TaxDocument, TaxDocumentLine
from apps.commerce.services.refunds import request_unit_refund, submit_refund
from apps.fulfilment.refunds import create_partial_refunds
from tests.carts.test_gst_on_top import (
    PLATFORM_TAX_PAISE,
    SERVICE_TAX_PAISE,
    TOTAL_PAISE,
    _switch_to_gst_on_top,
)
from tests.fulfilment import conftest as booked_helpers
from tests.fulfilment.conftest import BookedGroup, create_booked_group

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("partner_gates_open"),
]

KEPT_FEE_PAISE = 9_900
KEPT_FEE_GST_PAISE = 1_510
TOTAL_TAX_PAISE = SERVICE_TAX_PAISE + PLATFORM_TAX_PAISE


def _booked(key: str, monkeypatch: pytest.MonkeyPatch) -> BookedGroup:
    """A paid ₹499 booking. The helper re-seeds the catalog, so the switch is applied after it."""

    def seed_then_switch(*args: Any, **kwargs: Any) -> None:
        call_command(*args, **kwargs)
        _switch_to_gst_on_top()

    monkeypatch.setattr(booked_helpers, "call_command", seed_then_switch)
    return create_booked_group(key_prefix=key)


def _document(booked: BookedGroup, kind: str) -> TaxDocument:
    return TaxDocument.objects.filter(order=booked.order, kind=kind).get()


def test_the_invoice_puts_the_two_taxes_on_their_own_lines(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booked = _booked("gst-doc-invoice", monkeypatch)

    invoice = _document(booked, TaxDocument.Kind.INVOICE)

    assert invoice.total_paise == TOTAL_PAISE
    assert invoice.tax_snapshot["tax_paise"] == TOTAL_TAX_PAISE
    taxed = {
        line.code: line.tax_paise
        for line in TaxDocumentLine.objects.filter(document=invoice, tax_paise__gt=0)
    }
    assert taxed == {"tax.service_gst": SERVICE_TAX_PAISE, "tax.platform_gst": PLATFORM_TAX_PAISE}
    assert invoice.lines.aggregate(total=Sum("total_paise"))["total"] == TOTAL_PAISE


def test_a_full_refund_credit_note_reverses_the_whole_invoice_tax(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booked = _booked("gst-doc-full", monkeypatch)
    unit_ids = list(booked.group.units.values_list("id", flat=True))

    refund = request_unit_refund(
        order_id=booked.order.id,
        unit_ids=unit_ids,
        reason_code="ops_full_refund_cancel",
        idempotency_key="gst-doc-full-refund",
        requested_by_id=booked.customer.id,
    )
    submit_refund(refund_id=refund.id)

    credit = _document(booked, TaxDocument.Kind.CREDIT_NOTE)
    assert credit.total_paise == TOTAL_PAISE
    assert credit.tax_snapshot["tax_paise"] == TOTAL_TAX_PAISE


def test_a_credit_note_made_just_after_midnight_on_1_april_is_in_the_new_financial_year(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The year changes at midnight in India, five and a half hours before UTC gets there."""
    booked = _booked("gst-doc-april", monkeypatch)

    with freeze_time("2027-03-31 18:35:00"):  # 00:05 on 1 April in India
        refund = request_unit_refund(
            order_id=booked.order.id,
            unit_ids=list(booked.group.units.values_list("id", flat=True)),
            reason_code="ops_full_refund_cancel",
            idempotency_key="gst-doc-april-refund",
            requested_by_id=booked.customer.id,
        )
        submit_refund(refund_id=refund.id)

    credit = _document(booked, TaxDocument.Kind.CREDIT_NOTE)
    assert credit.financial_year == "2027-28"
    assert credit.series == "CRN-2027-28"


def test_a_refund_after_a_kept_fee_leaves_the_gst_inside_the_fee(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booked = _booked("gst-doc-kept", monkeypatch)
    booking = Booking.objects.get(order=booked.order)

    with transaction.atomic():
        refunds = create_partial_refunds(
            booking=booking,
            unit=booked.group.units.get(),
            refund_amount_paise=TOTAL_PAISE - KEPT_FEE_PAISE,
            reason_code="customer_cancellation",
            requested_by_id=booked.customer.id,
            idempotency_key="gst-doc-kept-refund",
        )
    for refund in refunds:
        submit_refund(refund_id=refund.id)

    credit = _document(booked, TaxDocument.Kind.CREDIT_NOTE)
    assert credit.total_paise == TOTAL_PAISE - KEPT_FEE_PAISE
    assert credit.tax_snapshot["tax_paise"] == TOTAL_TAX_PAISE - KEPT_FEE_GST_PAISE


def test_two_partial_refunds_reverse_the_invoice_tax_once_between_them(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booked = _booked("gst-doc-two", monkeypatch)
    booking = Booking.objects.get(order=booked.order)
    unit = booked.group.units.get()

    for key, amount in (
        ("gst-doc-two-a", TOTAL_PAISE - KEPT_FEE_PAISE),
        ("gst-doc-two-b", KEPT_FEE_PAISE),
    ):
        with transaction.atomic():
            refunds = create_partial_refunds(
                booking=booking,
                unit=unit,
                refund_amount_paise=amount,
                reason_code="ops_partial_refund",
                requested_by_id=booked.customer.id,
                idempotency_key=key,
            )
        for refund in refunds:
            submit_refund(refund_id=refund.id)

    credit_notes = TaxDocument.objects.filter(order=booked.order, kind=TaxDocument.Kind.CREDIT_NOTE)
    assert sorted(doc.total_paise for doc in credit_notes) == sorted(
        [TOTAL_PAISE - KEPT_FEE_PAISE, KEPT_FEE_PAISE]
    )
    assert sum(doc.tax_snapshot["tax_paise"] for doc in credit_notes) == TOTAL_TAX_PAISE


def test_the_invoice_prints_cgst_and_sgst_and_records_both_rates(
    monkeypatch: pytest.MonkeyPatch, settings: Any
) -> None:
    settings.DOCUMENT_ISSUER_GSTIN = "36AAAAA0000A1Z5"
    booked = _booked("gst-doc-print", monkeypatch)

    invoice = _document(booked, TaxDocument.Kind.INVOICE)
    notes = [line.note for line in order_invoice_spec(invoice).lines if line.note]

    assert notes == ["CGST ₹12.47 · SGST ₹12.48", "CGST ₹11.59 · SGST ₹11.59"]
    assert invoice.tax_snapshot["gst_rate_basis_points"] == 1_800
    assert invoice.tax_snapshot["service_gst_basis_points"] == 500

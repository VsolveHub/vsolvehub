"""Immutable Stays purchase invoices and cumulative refund credit notes."""

from typing import Any

from django.conf import settings
from django.db import transaction
from django.db.models import Sum

from apps.commerce.documents.money import format_money
from apps.commerce.documents.render import DocumentLine, DocumentSpec, render_pdf
from apps.commerce.documents.sources import issuer_address, issuer_contact, issuer_name
from apps.commerce.models import PaymentAttempt, Refund
from apps.commerce.providers import APPLE_PROVIDER_CODES
from apps.commerce.services.base import allocate_document_number
from apps.partners.models import PartnerBusinessProfile
from apps.pricing.tax import gst_kept_after_refund_paise, split_cgst_sgst
from apps.stay.models import StayContactPass, StayDocument


def _half_rate_label(document: StayDocument) -> str:
    """ "9%" for each of CGST and SGST when the GST was 18% of the taxable value."""
    if not document.taxable_paise:
        return ""
    rate = (document.cgst_paise + document.sgst_paise) * 100 / document.taxable_paise
    return f" {rate / 2:.4g}%" if rate else ""


def stay_document_pdf(document: StayDocument) -> bytes:
    credit = document.kind == "CREDIT_NOTE"
    return render_pdf(
        DocumentSpec(
            title="Credit note"
            if credit
            else ("Tax invoice" if document.issuer.get("gstin") else "Payment receipt"),
            number=document.number,
            issued_on=document.issued_at,
            issuer_name=document.issuer["name"],
            buyer_name=document.buyer_name,
            issuer_address=document.issuer.get("address", ""),
            issuer_contact=document.issuer.get("contact", ""),
            lines=(
                DocumentLine(document.item_label, format_money(document.taxable_paise)),
                DocumentLine(
                    f"CGST{_half_rate_label(document)}", format_money(document.cgst_paise)
                ),
                DocumentLine(
                    f"SGST{_half_rate_label(document)}", format_money(document.sgst_paise)
                ),
            ),
            total_label="Total refunded" if credit else "Total paid",
            total_amount=format_money(document.total_paise),
            is_draft=document.is_test,
            meta=tuple(
                (key, value)
                for key, value in (
                    ("GSTIN", document.issuer.get("gstin", "")),
                    ("Buyer GSTIN", document.buyer_gstin),
                    ("Payment reference", document.payment_attempt.provider_payment_id),
                    (
                        "Period",
                        f"{document.starts_at:%d %b %Y} - {document.ends_at:%d %b %Y}"
                        if document.starts_at and document.ends_at
                        else "",
                    ),
                )
                if value
            ),
        )
    )


@transaction.atomic
def issue_stay_invoice(purchase: Any) -> StayDocument | None:
    attempt = PaymentAttempt.objects.select_for_update().get(pk=purchase.payment_attempt_id)
    if attempt.provider in APPLE_PROVIDER_CODES:
        # Apple sold it and sends the buyer its own receipt; ours would be a second one.
        return None
    existing = StayDocument.objects.filter(payment_attempt=attempt, kind="INVOICE").first()
    if existing:
        return existing
    customer_purchase = isinstance(purchase, StayContactPass)
    partner = None if customer_purchase else purchase.host
    buyer = purchase.customer if customer_purchase else purchase.host.user
    profile = PartnerBusinessProfile.objects.filter(partner=partner).first() if partner else None
    gstin = profile.gstin if profile and profile.gstin_verified_at else ""
    label = purchase.plan.name if getattr(purchase, "plan", None) else "Featured listing"
    if getattr(purchase, "period", None):
        label += " · " + purchase.period.lower()
    series, sequence = allocate_document_number(kind="INVOICE", series_prefix="STY")
    cgst, sgst = split_cgst_sgst(purchase.gst_paise)
    return StayDocument.objects.create(
        kind="INVOICE",
        number=f"{series}-{sequence}",
        buyer=buyer,
        partner=partner,
        buyer_name=partner.display_name if partner else buyer.full_name,
        buyer_gstin=gstin,
        issuer={
            "name": issuer_name(),
            "address": issuer_address(),
            "contact": issuer_contact(),
            "gstin": settings.DOCUMENT_ISSUER_GSTIN,
        },
        item_label=label,
        starts_at=purchase.starts_at,
        ends_at=purchase.ends_at,
        taxable_paise=purchase.base_paise,
        cgst_paise=cgst,
        sgst_paise=sgst,
        total_paise=purchase.base_paise + purchase.gst_paise,
        payment_attempt=attempt,
        is_test=not settings.PAYMENT_LIVE_COLLECTIONS_APPROVED,
    )


@transaction.atomic
def issue_stay_credit_note(refund: Refund) -> StayDocument | None:
    if not refund.payment_attempt_id:
        return None
    PaymentAttempt.objects.select_for_update().get(pk=refund.payment_attempt_id)
    invoice = StayDocument.objects.filter(
        payment_attempt_id=refund.payment_attempt_id, kind="INVOICE"
    ).first()
    if invoice is None:
        return None
    existing = StayDocument.objects.filter(refund=refund).first()
    if existing:
        return existing
    previous = StayDocument.objects.filter(
        payment_attempt_id=refund.payment_attempt_id, kind="CREDIT_NOTE"
    )
    amounts = previous.aggregate(
        total=Sum("total_paise"), cgst=Sum("cgst_paise"), sgst=Sum("sgst_paise")
    )
    cumulative = (amounts["total"] or 0) + refund.amount_paise
    if cumulative > invoice.total_paise:
        raise ValueError("Stays refunds exceed the invoice total.")
    gst = invoice.cgst_paise + invoice.sgst_paise
    returned = gst - gst_kept_after_refund_paise(invoice.total_paise, cumulative, gst)
    cgst, sgst = split_cgst_sgst(returned)
    cgst -= amounts["cgst"] or 0
    sgst -= amounts["sgst"] or 0
    series, sequence = allocate_document_number(kind="CREDIT_NOTE", series_prefix="STY-CN")
    return StayDocument.objects.create(
        kind="CREDIT_NOTE",
        number=f"{series}-{sequence}",
        buyer=invoice.buyer,
        partner=invoice.partner,
        buyer_name=invoice.buyer_name,
        buyer_gstin=invoice.buyer_gstin,
        issuer=invoice.issuer,
        item_label=invoice.item_label,
        starts_at=invoice.starts_at,
        ends_at=invoice.ends_at,
        taxable_paise=refund.amount_paise - cgst - sgst,
        cgst_paise=cgst,
        sgst_paise=sgst,
        total_paise=refund.amount_paise,
        payment_attempt_id=refund.payment_attempt_id,
        refund=refund,
        is_test=invoice.is_test,
    )

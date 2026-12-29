"""Turn a stored financial record into a `DocumentSpec`.

One function per document this platform issues.

Kept apart from `render` so the renderer never learns what a `TaxDocument` is, and apart from the
views so the mapping can be tested without an HTTP request. Every amount is formatted here
once, through the package-local `money` helper — the renderer receives strings and does no
arithmetic at all.
"""

import re
from datetime import UTC, datetime
from uuid import UUID

from django.conf import settings

from apps.commerce.models import PaymentAttempt, Refund, TaxDocument, TaxDocumentLine
from apps.commerce.payment_split import payment_coupon
from apps.loyalty.models import CouponUse
from apps.pricing.tax import split_cgst_sgst

from .money import format_money
from .render import DocumentLine, DocumentSpec

#: Said on an M1 booking document once the issuer is GST-registered. Kept here rather than in the
#: renderer because it is a statement about *this* document, and the M2 receipt's equivalent says
#: something quite different.
INVOICE_FOOTNOTE = (
    "Issued by V Solve Hub for services booked through the platform. Quote the number above if "
    "you contact us about this payment."
)

#: The same document before GST registration. It must say what it is: a receipt that claimed to
#: be a tax invoice, or itemised tax, without a GSTIN behind it would be a claim nobody can make.
BOOKING_RECEIPT_FOOTNOTE = (
    "This is a receipt for money paid to V Solve Hub for services booked through the platform. "
    "It is <b>not a tax invoice</b>. Quote the number above if you contact us about this payment."
)

#: Said on every M2 access receipt. The distinction is not decoration: an access fee has no
#: `Order`, `TaxDocument.order` is not nullable, and GST treatment of these fees is an open owner
#: decision — so calling this an invoice would make a claim nobody has approved.
RECEIPT_FOOTNOTE = (
    "This is a receipt for money received by V Solve Hub. It is <b>not a tax invoice</b>. It does "
    "not cover money paid directly to the professional for the work itself, which is settled "
    "between you and them."
)


def _tax_note(line: TaxDocumentLine, *, registered: bool) -> str:
    """What a document line says about its tax: only a registered issuer itemises tax.

    A tax line of a quote with GST on top is the tax itself, so it shows its CGST and SGST
    halves. Any other taxed line has its GST inside the price.
    """

    if not registered or not line.tax_paise:
        return ""
    if line.snapshot.get("kind") == "TAX":
        cgst, sgst = split_cgst_sgst(line.tax_paise)
        return f"CGST {format_money(cgst)} · SGST {format_money(sgst)}"
    return f"includes {format_money(line.tax_paise)} tax"


def how_you_paid_lines(payment_attempt_id: UUID | None) -> tuple[DocumentLine, ...]:
    """Coupon, V Coins, wallet and the online part of one payment.

    Empty when the payment used none of the first three: "Paid online" alone would only repeat
    the total, and receipts from before coupons stay exactly as they were.
    """
    if payment_attempt_id is None:
        return ()
    attempt = PaymentAttempt.objects.filter(id=payment_attempt_id).first()
    if attempt is None or not (
        attempt.coupon_discount_paise
        or attempt.coin_discount_paise
        or attempt.wallet_reserved_paise
    ):
        return ()
    lines: list[DocumentLine] = []
    if attempt.coupon_discount_paise:
        use = CouponUse.objects.filter(payment_attempt_id=attempt.id).first()
        # The code as it was when the coupon was applied, not as the coupon reads today.
        code = str(use.rule_snapshot.get("code", "")) if use else ""
        lines.append(
            DocumentLine(
                label=f"Coupon {code}".strip(), amount=format_money(attempt.coupon_discount_paise)
            )
        )
    if attempt.coin_discount_paise:
        lines.append(
            DocumentLine(
                label=f"V Coins ({attempt.coins_burned:,})",
                amount=format_money(attempt.coin_discount_paise),
            )
        )
    lines.append(DocumentLine(label="Wallet", amount=format_money(attempt.wallet_reserved_paise)))
    lines.append(
        DocumentLine(label="Paid online", amount=format_money(attempt.gateway_amount_paise))
    )
    return tuple(lines)


def refund_destination_lines(refund_id: object) -> tuple[DocumentLine, ...]:
    """Where one refund went: online, wallet, V Coins given back, and any coupon share.

    Empty for a refund that was simply paid back online in full.
    """
    if not refund_id:
        return ()
    refund = Refund.objects.filter(id=str(refund_id)).first()
    if refund is None or not (
        refund.wallet_credit_paise or refund.coupon_share_paise or refund.coin_share_paise
    ):
        return ()
    online = refund.cash_paise - refund.wallet_credit_paise
    lines = [DocumentLine(label="Refunded online", amount=format_money(online))]
    if refund.wallet_credit_paise:
        lines.append(
            DocumentLine(
                label="Refunded to wallet", amount=format_money(refund.wallet_credit_paise)
            )
        )
    if refund.coin_share_paise:
        lines.append(
            DocumentLine(
                label="V Coins returned",
                amount=f"{refund.coins_returned:,} coins",
                note="Coins that had already expired are not returned.",
            )
        )
    if refund.coupon_share_paise:
        lines.append(
            DocumentLine(
                label="Coupon",
                amount=format_money(refund.coupon_share_paise),
                note="This part was paid by your coupon, so it is not paid back as money.",
            )
        )
    return tuple(lines)


def order_invoice_spec(document: TaxDocument) -> DocumentSpec:
    """An M1 booking invoice, from its `TaxDocument` and lines.

    The document is already numbered, already totalled and already has its lines — issuing it is
    `_issue_document`'s job at capture, and this only reads. That separation is why a re-download
    can never allocate a second number.
    """
    order = document.order
    gstin = _issuer_gstin()
    total_label = "Total paid"
    if document.kind == TaxDocument.Kind.CREDIT_NOTE:
        payment_heading = "Where your refund went"
        payment_lines = refund_destination_lines(document.tax_snapshot.get("refund_id"))
    else:
        payment_heading = "How you paid"
        payment_lines = how_you_paid_lines(document.payment_attempt_id)
        coupon_paise = payment_coupon(document.payment_attempt_id)[0]
        if coupon_paise:
            # The coupon does not lower the bill or its tax, so the bill is not what was paid.
            total_label = "Invoice total" if gstin else "Bill total"
            paid = format_money(document.total_paise - coupon_paise)
            payment_lines += (DocumentLine(label="Total paid", amount=paid),)
    lines = tuple(
        DocumentLine(
            label=_line_name(line.label, line.quantity, line.code),
            amount=format_money(line.total_paise),
            quantity=line.quantity,
            # Tax is itemised only by a registered issuer; see `BOOKING_RECEIPT_FOOTNOTE`.
            note=_tax_note(line, registered=bool(gstin)),
        )
        for line in document.lines.all()
        # A ₹0 line is not a charge. Documents issued before quotes stopped writing them carry a
        # "Minimum visit charge top-up ₹0" row; the total is the stored total either way.
        if line.total_paise != 0
    )

    return DocumentSpec(
        title=booking_document_title(document.kind),
        number=str(document),
        issued_on=document.issued_at or document.created_at,
        issuer_name=issuer_name(),
        buyer_name=_person(order.customer),
        lines=lines,
        total_label=total_label,
        total_amount=format_money(document.total_paise),
        payment_heading=payment_heading,
        payment_lines=payment_lines,
        issuer_address=issuer_address(),
        issuer_contact=issuer_contact(),
        footnote=INVOICE_FOOTNOTE if gstin else BOOKING_RECEIPT_FOOTNOTE,
        # The flag is the model's own. A test invoice that printed like a real one is a test
        # invoice somebody files with their accounts.
        is_draft=document.is_test,
        meta=(("Order", str(order.id)), *((("GSTIN", gstin),) if gstin else ())),
    )


def booking_document_title(kind: str) -> str:
    """What an M1 booking document is called: a tax invoice only once a GSTIN is configured."""
    if kind != TaxDocument.Kind.INVOICE:
        return "Credit note"
    return "Tax invoice" if _issuer_gstin() else "Payment receipt"


def sample_booking_receipt_spec() -> DocumentSpec:
    """The booking document as a customer receives it, filled with invented values.

    For anyone who has to see one before they have booked: Razorpay's activation review asks for
    exactly this. It goes through `booking_document_title` and the same issuer settings as a real
    one, so it can never show a layout or a claim the real document does not make, and the
    watermark says SAMPLE across the page so it can never be mistaken for one.
    """
    gstin = _issuer_gstin()

    def tax_note(tax_paise: int) -> str:
        return f"includes {format_money(tax_paise)} tax" if gstin else ""

    return DocumentSpec(
        title=booking_document_title(TaxDocument.Kind.INVOICE),
        number="SAMPLE-0001",
        issued_on=datetime(2026, 10, 1, 10, 30, tzinfo=UTC),
        issuer_name=issuer_name(),
        buyer_name="Sample Customer",
        lines=(
            DocumentLine(
                label="Fan installation (ceiling fan)",
                amount=format_money(29_900),
                quantity=1,
                note=tax_note(4_561),
            ),
            DocumentLine(
                label="Switch / socket repair",
                amount=format_money(13_800),
                quantity=2,
                note=tax_note(2_105),
            ),
            DocumentLine(label="Platform fee", amount=format_money(2_900), quantity=1),
        ),
        total_label="Total paid",
        total_amount=format_money(46_600),
        issuer_address=issuer_address(),
        issuer_contact=issuer_contact(),
        footnote=INVOICE_FOOTNOTE if gstin else BOOKING_RECEIPT_FOOTNOTE,
        watermark="SAMPLE",
        meta=(("Order", "SAMPLE"), *((("GSTIN", gstin),) if gstin else ())),
    )


def access_receipt_spec(
    *,
    number: str,
    purpose: str,
    amount_paise: int,
    paid_at: object,
    buyer_name: str,
    context_heading: str = "",
    context_lines: tuple[DocumentLine, ...] = (),
    tax_note: str = "",
    payment_attempt_id: UUID | None = None,
) -> DocumentSpec:
    """An M2 access-fee receipt: the booking fee, the A3 unlock or the A5 visit plan.

    Takes values rather than a model because the three live in three tables — `BookingFee`,
    `QuoteUnlock`, `VisitPlan` — and `requirements.selectors.access_receipt_for` has already done
    the work of deciding which one applies. A second resolver here would be a second answer to the
    same question.

    `tax_note` is the GST inside the fee (a visit plan has it). Like every tax statement here it is
    printed only by a registered issuer; without a GSTIN it would be a claim nobody can make.
    """
    total_label = "Paid to V Solve Hub"
    payment_lines = how_you_paid_lines(payment_attempt_id)
    coupon_paise = payment_coupon(payment_attempt_id)[0]
    if coupon_paise:
        paid = format_money(amount_paise - coupon_paise)
        payment_lines += (DocumentLine(label=total_label, amount=paid),)
        total_label = "Bill total"
    return DocumentSpec(
        title="Payment receipt",
        number=number,
        issued_on=paid_at,  # type: ignore[arg-type]
        issuer_name=issuer_name(),
        buyer_name=buyer_name,
        lines=(
            DocumentLine(
                label=purpose,
                amount=format_money(amount_paise),
                note=tax_note if _issuer_gstin() else "",
            ),
        ),
        total_label=total_label,
        total_amount=format_money(amount_paise),
        payment_heading="How you paid",
        payment_lines=payment_lines,
        issuer_address=issuer_address(),
        issuer_contact=issuer_contact(),
        context_heading=context_heading,
        context_lines=context_lines,
        footnote=RECEIPT_FOOTNOTE,
    )


def _person(user: object) -> str:
    """A readable name for the buyer, falling back to the phone number.

    `display_name` is blank on an account that never filled a profile in, and a document addressed
    to an empty string is worse than one addressed to a phone number the Customer recognises.
    """
    name = str(getattr(user, "display_name", "") or "").strip()
    if name:
        return name
    phone = str(getattr(user, "phone_number", "") or "")
    return display_phone(phone) if phone else "Customer"


def display_phone(e164: str) -> str:
    """`+918790930575` as `+91 879 093 0575`: the grouping the website prints its own number in.

    Only an Indian mobile number is regrouped; anything else is printed exactly as stored rather
    than guessed at.
    """
    match = re.fullmatch(r"\+91(\d{3})(\d{3})(\d{4})", e164.strip())
    return f"+91 {match[1]} {match[2]} {match[3]}" if match else e164


def issuer_name() -> str:
    return str(settings.DOCUMENT_ISSUER_NAME).strip() or "V SOLVE HUB PRIVATE LIMITED"


def issuer_address() -> str:
    return str(settings.DOCUMENT_ISSUER_ADDRESS).strip()


def _issuer_gstin() -> str:
    return str(settings.DOCUMENT_ISSUER_GSTIN).strip().upper()


#: Charge lines are named by what they are, as the receipt screen names them (the customer apps'
#: `linePresentationLabel`), so the screen and the PDF of one payment agree. Documents issued before
#: the quote stopped storing "Allocated platform fee" still say that in their stored label.
_CHARGE_NAMES = {
    "platform_fee_allocation": "Platform fee",
    "minimum_visit_topup": "Minimum visit charge",
}


def _line_name(label: str, quantity: int, code: str = "") -> str:
    """A document line's name without the count, which the renderer adds when it is not one.

    Service labels were stored as "Fan installation x 1" and are now stored as
    "Fan installation" (or "Fan installation x 2"; see `apps.carts.line_labels`). Issued documents
    keep the label they were issued with, so both shapes arrive here. Without this a quantity of 2
    printed as "Fan installation x 2 x 2" and a quantity of 1 as "... x 1".
    """
    if code in _CHARGE_NAMES:
        return _CHARGE_NAMES[code]
    return re.sub(rf"\s+x\s*{quantity}$", "", label.strip(), flags=re.IGNORECASE)


def issuer_contact() -> str:
    return str(settings.DOCUMENT_ISSUER_CONTACT).strip()

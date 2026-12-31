"""Primitives shared by every command in this package: money rules, numbering, documents.

The bottom layer. Everything here is read or called by more than one slice — the money-rule
constants, the exact-allocation split, the financial-year and document-series counters, the
financial-exception opener and the statutory `TaxDocument` writer. The boundary is one-way:
nothing in this module imports a sibling submodule, which is what keeps the package free of
an import cycle.
"""

from collections.abc import Iterable
from datetime import date
from typing import TYPE_CHECKING
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.db.models import Max, Sum
from django.utils import timezone

from apps.carts.models import FulfilmentUnit
from apps.commerce.models import (
    Booking,
    DocumentSequence,
    FinancialException,
    Order,
    PaymentAllocation,
    PaymentAttempt,
    Refund,
    TaxDocument,
    TaxDocumentLine,
)
from apps.pricing.tax import inclusive_gst_paise

PAYMENT_START_SAFETY_SECONDS = 30
FINANCIAL_YEAR_START_MONTH = 4
PAYMENT_FINAL_STATES = {
    PaymentAttempt.Status.CAPTURED,
    PaymentAttempt.Status.PARTIALLY_REFUNDED,
    PaymentAttempt.Status.REFUNDED,
}
#: A late capture whose wallet share or coins the Customer has since spent.
UNFUNDED_CAPTURE_CODE = "capture_after_funding_released"

if TYPE_CHECKING:
    from apps.payouts.models import PartnerLedgerEntry


def _allocate_exact(total: int, weights: list[int]) -> list[int]:
    """Split `total` across `weights` so the parts sum to exactly `total`.

    No part may exceed its own weight, and a weight of zero receives nothing. That is a
    correctness requirement, not a rounding preference: the only caller splits a Quote's
    tax across the invoice lines, and `commerce_document_line_tax_lte_total` refuses a
    line taxed above its own amount.

    The rounding remainder used to be handed out from index 0 regardless of basis. Every
    Quote carries a ₹0 `minimum_visit_topup` line — nothing is priced below the ₹49 floor
    any more, so the top-up is always zero — and once a cart held enough lines for the
    remainder to reach one, that ₹0 line was assigned a paise of tax. Postgres rejected
    the row, the `IntegrityError` escaped `_materialize_captured_group`, and the whole
    capture rolled back as a 500 on a payment the provider had already taken.
    """

    denominator = sum(weights)
    if total < 0 or not weights or denominator <= 0 or total > denominator:
        raise ValueError("A positive allocation basis at least as large as the total is required.")
    allocations = [total * weight // denominator for weight in weights]
    remainder = total - sum(allocations)
    for index, weight in enumerate(weights):
        if remainder == 0:
            break
        share = min(weight - allocations[index], remainder)
        allocations[index] += share
        remainder -= share
    return allocations


def _financial_year(on_date: date) -> str:
    start = on_date.year if on_date.month >= FINANCIAL_YEAR_START_MONTH else on_date.year - 1
    return f"{start}-{str(start + 1)[-2:]}"


def _open_exception(
    *,
    kind: str,
    code: str,
    attempt: PaymentAttempt | None = None,
    refund: Refund | None = None,
    context: dict[str, object] | None = None,
) -> FinancialException:
    exception, _created = FinancialException.objects.get_or_create(
        kind=kind,
        status=FinancialException.Status.OPEN,
        payment_attempt=attempt,
        refund=refund,
        code=code,
        defaults={"context": context or {}},
    )
    return exception


def _document_sequence(*, kind: str, issued_on: date) -> tuple[str, str, int]:
    financial_year = _financial_year(issued_on)
    prefix = "INV" if kind == TaxDocument.Kind.INVOICE else "CRN"
    series = f"{prefix}-{financial_year}"
    sequence, _created = DocumentSequence.objects.select_for_update().get_or_create(
        legal_entity_code=settings.PAYMENT_LEGAL_ENTITY_CODE,
        financial_year=financial_year,
        kind=kind,
        series=series,
    )
    # Never hand out a number a document in this series already carries, even if the counter row
    # fell behind (for example after the counter table was reset but the documents were kept).
    max_existing = TaxDocument.objects.filter(series=series).aggregate(m=Max("sequence"))["m"] or 0
    sequence.last_sequence = max(sequence.last_sequence, max_existing)
    sequence.last_sequence += 1
    sequence.save(update_fields=("last_sequence",))
    return financial_year, series, sequence.last_sequence


def _tax_on_top_allocations(
    *,
    order: Order,
    attempt: PaymentAttempt,
    kind: str,
    allocation_list: list[PaymentAllocation],
    line_amounts: list[int],
    tax_rate: int,
) -> list[int]:
    """The tax shown on each document line when the quote adds GST on top of the price.

    The quote already has its TAX lines, so an invoice does not spread tax over the other
    lines: a TAX line is all tax, every other line has none.

    A credit note reverses the tax in proportion to what the customer gets back, except that
    a cancellation fee the customer keeps stays a taxable sale with its GST inside the fee.
    So the tax reversed so far is the invoice tax minus the GST inside the amount still kept,
    and this credit note carries only what earlier credit notes have not reversed yet.
    """

    if kind == TaxDocument.Kind.INVOICE:
        return [
            amount if allocation.line_snapshot.get("kind") == "TAX" else 0
            for allocation, amount in zip(allocation_list, line_amounts, strict=True)
        ]
    # Every line of the unit(s) being refunded, not only the lines this refund touches: what is
    # kept and what is taxed are facts about the whole visit.
    unit_allocations = list(
        PaymentAllocation.objects.filter(
            payment_attempt=attempt,
            fulfilment_unit_id__in={
                allocation.fulfilment_unit_id for allocation in allocation_list
            },
        )
    )
    tax_allocation_ids = {
        allocation.id
        for allocation in unit_allocations
        if allocation.line_snapshot.get("kind") == "TAX"
    }
    tax_total = sum(
        allocation.amount_paise
        for allocation in unit_allocations
        if allocation.id in tax_allocation_ids
    )
    kept_paise = sum(
        allocation.amount_paise - allocation.refunded_paise for allocation in unit_allocations
    )
    # On every line of the visit: a credit note may put tax on a line that is not a TAX line.
    already_reversed = (
        TaxDocumentLine.objects.filter(
            document__order=order,
            document__kind=TaxDocument.Kind.CREDIT_NOTE,
            payment_allocation__in=unit_allocations,
        ).aggregate(total=Sum("tax_paise"))["total"]
        or 0
    )
    to_reverse = max(0, tax_total - inclusive_gst_paise(kept_paise, tax_rate) - already_reversed)
    # The tax goes on this refund's TAX lines first. A line cannot carry more tax than its own
    # amount, so a small refund (which gets only a sliver of each TAX line) puts what is left on
    # its other lines. Either way the credit notes together reverse the tax exactly once.
    tax_weights = [
        amount if allocation.id in tax_allocation_ids else 0
        for allocation, amount in zip(allocation_list, line_amounts, strict=True)
    ]
    other_weights = [
        0 if allocation.id in tax_allocation_ids else amount
        for allocation, amount in zip(allocation_list, line_amounts, strict=True)
    ]
    result = [0 for _ in allocation_list]
    on_tax_lines = min(to_reverse, sum(tax_weights))
    if on_tax_lines > 0:
        result = _allocate_exact(on_tax_lines, tax_weights)
    left = min(to_reverse - on_tax_lines, sum(other_weights))
    if left > 0:
        spill = _allocate_exact(left, other_weights)
        result = [first + second for first, second in zip(result, spill, strict=True)]
    return result


def _tax_included_reversal(*, order: Order, allocation_list: list[PaymentAllocation]) -> list[int]:
    """The tax a credit note reverses on each line when the price already includes GST.

    Worked out from running totals: the share of the line's invoiced tax that belongs to
    everything refunded so far, less what earlier credit notes already reversed. So part refunds
    never reverse more than their own amount, and the last one reverses exactly the rest.
    """
    tax_lines = TaxDocumentLine.objects.filter(
        document__order=order, payment_allocation__in=allocation_list
    )
    invoiced = dict(
        tax_lines.filter(document__kind=TaxDocument.Kind.INVOICE).values_list(
            "payment_allocation_id", "tax_paise"
        )
    )
    reversed_before = dict(
        tax_lines.filter(document__kind=TaxDocument.Kind.CREDIT_NOTE)
        .order_by()
        .values_list("payment_allocation_id")
        .annotate(total=Sum("tax_paise"))
    )
    return [
        max(
            0,
            invoiced.get(allocation.id, 0) * allocation.refunded_paise // allocation.amount_paise
            - reversed_before.get(allocation.id, 0),
        )
        for allocation in allocation_list
    ]


def _issue_document(
    *,
    order: Order,
    attempt: PaymentAttempt,
    kind: str,
    allocations: Iterable[PaymentAllocation],
    total_paise: int,
    allocation_amounts: dict[UUID, int] | None = None,
    refund_id: UUID | None = None,
) -> TaxDocument:
    now = timezone.now()
    financial_year, series, sequence = _document_sequence(
        kind=kind, issued_on=timezone.localdate(now)
    )
    quote = order.quote
    # The rate frozen on the quote, not the live policy: a later policy change must not
    # change the tax printed on an invoice that was priced earlier.
    tax_rate = int(
        quote.pricing_policy_snapshot.get(
            "gst_rate_basis_points", quote.pricing_policy.gst_rate_basis_points
        )
    )
    allocation_list = list(allocations)
    line_amounts = [
        allocation.amount_paise if allocation_amounts is None else allocation_amounts[allocation.id]
        for allocation in allocation_list
    ]
    if sum(line_amounts) != total_paise:
        raise ValueError("Financial document lines do not reconcile to the document total.")
    if not quote.tax_inclusive:
        tax_allocations = _tax_on_top_allocations(
            order=order,
            attempt=attempt,
            kind=kind,
            allocation_list=allocation_list,
            line_amounts=line_amounts,
            tax_rate=tax_rate,
        )
    elif kind == TaxDocument.Kind.INVOICE:
        tax_allocations = _allocate_exact(quote.tax_paise, line_amounts)
    else:
        tax_allocations = _tax_included_reversal(order=order, allocation_list=allocation_list)
    tax_total = sum(tax_allocations)
    document = TaxDocument.objects.create(
        order=order,
        payment_attempt=attempt,
        booking_group=order.booking_group,
        kind=kind,
        legal_entity_code=settings.PAYMENT_LEGAL_ENTITY_CODE,
        financial_year=financial_year,
        series=series,
        sequence=sequence,
        total_paise=total_paise,
        tax_snapshot={
            "gst_rate_basis_points": tax_rate,
            # The rate on the job itself (5%), only when GST is added on top of the price.
            **(
                {}
                if quote.tax_inclusive
                else {
                    "service_gst_basis_points": int(
                        quote.pricing_policy_snapshot.get("service_gst_basis_points", 0)
                    )
                }
            ),
            "tax_paise": tax_total,
            "currency": order.currency,
            "legal_review_approved": settings.PAYMENT_LIVE_COLLECTIONS_APPROVED,
            # A credit note names its refund, so its PDF can say where the money went.
            **({"refund_id": str(refund_id)} if refund_id else {}),
        },
        is_test=not settings.PAYMENT_LIVE_COLLECTIONS_APPROVED,
        issued_at=now,
    )
    for position, (allocation, line_amount, tax_paise) in enumerate(
        zip(allocation_list, line_amounts, tax_allocations, strict=True),
        start=1,
    ):
        snapshot = allocation.line_snapshot
        TaxDocumentLine.objects.create(
            document=document,
            payment_allocation=allocation,
            position=position,
            code=str(snapshot.get("code", "service")),
            label=str(snapshot.get("label", "Service")),
            quantity=int(snapshot.get("quantity", 1)),
            total_paise=line_amount,
            tax_paise=tax_paise,
            currency=allocation.currency,
            snapshot=snapshot,
        )
    return document


def allocate_document_number(
    *, kind: str, issued_on: date | None = None, series_prefix: str = "M2A"
) -> tuple[str, int]:
    """Take the next number in one document series, for a record that is not a `TaxDocument`.

    M2 access fees need a durable, gapless receipt reference (`M2-BE-415`) and have no `Order`, so
    they cannot be `TaxDocument` rows — that model's `order` is not nullable, and making it
    nullable would weaken the invariant every M1 invoice depends on. Reusing `DocumentSequence`
    keeps one numbering authority instead of a second counter that could collide with it.
    """
    financial_year = _financial_year(issued_on or timezone.localdate())
    series = f"{series_prefix}-{financial_year}"
    sequence, _created = DocumentSequence.objects.select_for_update().get_or_create(
        legal_entity_code=settings.PAYMENT_LEGAL_ENTITY_CODE,
        financial_year=financial_year,
        kind=kind,
        series=series,
    )
    sequence.last_sequence += 1
    sequence.save(update_fields=("last_sequence",))
    return series, sequence.last_sequence


def _cancel_domain_booking_on_refund(*, attempt: PaymentAttempt, refund: Refund) -> None:
    """Cancel linked bookings / release capacity after a payment is fully refunded.

    Fail-closed and purpose-aware. Does not create a second Refund — customer cancel
    entry points already request refunds; calling them here would loop.
    """
    if attempt.purpose in (
        PaymentAttempt.Purpose.A7_RENTAL_BOOKING,
        PaymentAttempt.Purpose.A7_RENTAL_DEPOSIT,
    ):
        from apps.rental.services import (  # noqa: PLC0415 - avoids a module import cycle
            cancel_booking_on_refund,
        )

        cancel_booking_on_refund(payment_attempt_id=attempt.id)
        return

    if attempt.purpose == PaymentAttempt.Purpose.A9_STAY_RESERVATION:
        from apps.stay.services import (  # noqa: PLC0415 - avoids a module import cycle
            cancel_reservation_on_refund,
        )

        cancel_reservation_on_refund(payment_attempt_id=attempt.id)
        return

    if attempt.purpose != PaymentAttempt.Purpose.BOOKING_GROUP:
        return
    if (
        Order.objects.filter(booking_group_id=attempt.booking_group_id)
        .exclude(payment_attempt=attempt)
        .exists()
    ):
        # A duplicate payment went back. The payment that booked these visits still stands.
        return

    from apps.fulfilment.services import (  # noqa: PLC0415 - avoids a module import cycle
        cancel_booking_group_on_refund,
    )
    from apps.payouts.services import (  # noqa: PLC0415 - avoids a module import cycle
        reverse_booking_earning_for_refund,
    )

    cancel_booking_group_on_refund(payment_attempt=attempt, refund=refund)

    unit_ids = list(attempt.allocations.values_list("fulfilment_unit_id", flat=True))
    if not unit_ids:
        group_id = attempt.booking_group_id
        if group_id is None and refund.order is not None:
            group_id = refund.order.booking_group_id
        if group_id is not None:
            unit_ids = list(
                FulfilmentUnit.objects.filter(booking_group_id=group_id).values_list(
                    "id", flat=True
                )
            )

    booking_ids = Booking.objects.filter(fulfilment_unit_id__in=unit_ids).values_list(
        "id", flat=True
    )
    for booking_id in set(booking_ids):
        reversal = reverse_booking_earning_for_refund(
            booking_id=booking_id,
            refund_id=refund.id,
            actor=refund.requested_by,
        )
        if reversal is not None:
            _alert_if_partner_already_paid(reversal=reversal, booking_id=booking_id, refund=refund)


#: A refund took back an earning the Partner had already been paid, or was being paid.
REFUND_AFTER_PARTNER_PAID_CODE = "refund_after_partner_paid"


@transaction.atomic
def _alert_if_partner_already_paid(
    *, reversal: "PartnerLedgerEntry", booking_id: UUID, refund: Refund
) -> None:
    """Put a refund that reaches back past a payout in front of Operations.

    The reversal is right — the Partner keeps no money for a refunded job — but the money left
    with an earlier payout, so it is recovered from the Partner's next earnings and the balance
    can show below zero. Nobody should find that out from a negative number.
    """
    from apps.payouts.models import PartnerLedgerEntry  # noqa: PLC0415 - payouts imports commerce
    from apps.payouts.selectors import partner_balance  # noqa: PLC0415

    earning = reversal.corrects
    if earning is None or earning.status not in (
        PartnerLedgerEntry.Status.PAID,
        PartnerLedgerEntry.Status.RESERVED,
    ):
        return
    balance = partner_balance(partner_id=reversal.partner_id, now=timezone.now())
    Refund.objects.select_for_update().get(pk=refund.pk)
    exception, _ = FinancialException.objects.select_for_update().get_or_create(
        kind=FinancialException.Kind.RECONCILIATION_MISMATCH,
        code=REFUND_AFTER_PARTNER_PAID_CODE,
        payment_attempt=refund.payment_attempt,
        refund=refund,
        defaults={"context": {"bookings": [], "reversed_paise": 0}},
    )
    bookings = exception.context.get("bookings", [])
    if any(row.get("reversal_id") == str(reversal.id) for row in bookings):
        return
    bookings.append(
        {
            "reversal_id": str(reversal.id),
            "partner_id": str(reversal.partner_id),
            "booking_id": str(booking_id),
            "reversed_paise": -reversal.net_paise,
            "partner_available_paise": balance.available_paise,
        }
    )
    exception.context = {
        "bookings": bookings,
        "reversed_paise": sum(row["reversed_paise"] for row in bookings),
    }
    exception.save(update_fields=("context",))

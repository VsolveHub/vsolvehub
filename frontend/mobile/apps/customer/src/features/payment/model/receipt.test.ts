// Ported from frontend/apps/customer/features/payment/model/receipt.test.ts
import type { Schemas } from "@vsolve/api-client";

import { money, paidSummary, unit, unitLine } from "@/features/bookings/fixtures";

import {
  documentTitle,
  hasTestDocument,
  isTaxInvoice,
  paymentDocument,
  pdfFileName,
  receiptLineLabel,
  receiptLines,
} from "./receipt";

function taxDocument(overrides: Partial<Schemas["TaxDocument"]> = {}): Schemas["TaxDocument"] {
  return {
    id: "doc-1",
    kind: "INVOICE",
    title: "Payment receipt",
    number: "INV-2026-27-25",
    legal_entity_code: "VSH",
    financial_year: "2026-27",
    is_test: false,
    issued_at: "2026-11-29T15:24:00Z",
    total: money(32800),
    tax_snapshot: {},
    lines: [],
    ...overrides,
  };
}

function order(documents: Schemas["TaxDocument"][]): Schemas["Order"] {
  return {
    id: "order-1",
    checkout_id: "checkout-1",
    booking_group_id: "group-1",
    quote_id: "quote-1",
    status: "CONFIRMED",
    version: 1,
    total: money(32800),
    payment_summary: paidSummary(),
    bookings: [],
    tax_documents: documents,
    created_at: "2026-11-29T15:24:00Z",
    updated_at: "2026-11-29T15:24:00Z",
  };
}

describe("receiptLineLabel", () => {
  it("names one of a service by its name, even when an older label said x 1", () => {
    expect(receiptLineLabel(unitLine({ label: "Cupboard / Hinge Repair x 1", quantity: 1 }))).toBe(
      "Cupboard / Hinge Repair",
    );
    expect(receiptLineLabel(unitLine({ label: "Cupboard / Hinge Repair", quantity: 1 }))).toBe(
      "Cupboard / Hinge Repair",
    );
  });

  it("says how many once when more than one was booked", () => {
    expect(receiptLineLabel(unitLine({ label: "Fan installation x 2", quantity: 2 }))).toBe("Fan installation × 2");
    expect(receiptLineLabel(unitLine({ label: "Fan installation", quantity: 2 }))).toBe("Fan installation × 2");
  });

  it("names charge rows by kind, not by the stored wording", () => {
    expect(
      receiptLineLabel(unitLine({ kind: "PLATFORM_FEE_ALLOCATION", label: "Allocated platform fee" })),
    ).toBe("Platform fee");
    expect(
      receiptLineLabel(unitLine({ kind: "MINIMUM_VISIT_ADJUSTMENT", label: "Minimum visit charge top-up" })),
    ).toBe("Minimum visit charge");
  });
});

describe("receiptLines", () => {
  it("leaves out a charge of nothing and keeps everything charged", () => {
    const lines = receiptLines(
      unit({
        lines: [
          unitLine({ id: "service", label: "Cupboard / Hinge Repair x 1", amount: money(29900) }),
          unitLine({ id: "top-up", kind: "MINIMUM_VISIT_ADJUSTMENT", label: "Minimum visit charge top-up", amount: money(0) }),
          unitLine({ id: "fee", kind: "PLATFORM_FEE_ALLOCATION", label: "Allocated platform fee", amount: money(2900) }),
        ],
      }),
    );

    expect(lines).toEqual([
      { id: "service", label: "Cupboard / Hinge Repair", amount: money(29900) },
      { id: "fee", label: "Platform fee", amount: money(2900) },
    ]);
  });

  it("keeps a charged top-up", () => {
    const lines = receiptLines(
      unit({ lines: [unitLine({ id: "top-up", kind: "MINIMUM_VISIT_ADJUSTMENT", amount: money(2000) })] }),
    );
    expect(lines.map((line) => line.label)).toEqual(["Minimum visit charge"]);
  });
});

describe("the document", () => {
  it("is the invoice-kind document, never a credit note", () => {
    const receipt = taxDocument();
    const credit = taxDocument({ id: "doc-2", kind: "CREDIT_NOTE", title: "Credit note", number: "CRN-2026-27-3" });
    expect(paymentDocument(order([credit, receipt]))).toBe(receipt);
    expect(paymentDocument(order([]))).toBeNull();
  });

  it("is called what the server calls it", () => {
    expect(documentTitle(taxDocument())).toBe("Payment receipt");
    expect(documentTitle(taxDocument({ title: "Tax invoice" }))).toBe("Tax invoice");
    expect(documentTitle(null)).toBe("Payment receipt");
    expect(isTaxInvoice(taxDocument())).toBe(false);
    expect(isTaxInvoice(taxDocument({ title: "Tax invoice" }))).toBe(true);
  });

  it("is flagged when any document on the order is a test one", () => {
    expect(hasTestDocument(order([taxDocument()]))).toBe(false);
    expect(hasTestDocument(order([taxDocument(), taxDocument({ id: "doc-2", is_test: true })]))).toBe(true);
  });

  it("downloads under its title and number", () => {
    expect(pdfFileName(taxDocument())).toBe("payment-receipt-INV-2026-27-25.pdf");
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { withI18n } from "@/i18n/test-utils";
import { PlanPayments } from "./plan-payments";

vi.mock("../plan-queries", () => ({
  HOST_PAYMENTS_KEY: ["host-payments"],
  fetchHostPayments: async () => [{
    id: "purchase", kind: "PLAN", item: "Starter", detail: "", reference: "pay_test",
    amount_paise: 23482, base_paise: 19900, gst_paise: 3582, refunded_paise: 23482,
    paid_at: "2026-12-17T10:00:00Z", starts_at: null, ends_at: null,
    invoice_number: "STY-2026-27-1", document_id: "invoice",
    credit_notes: [{ id: "credit", number: "STY-CN-2026-27-1", total_paise: 23482 }],
  }],
}));

it("shows GST and downloads for the invoice and refunded credit note", async () => {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(withI18n(<QueryClientProvider client={cache}><PlanPayments /></QueryClientProvider>));
  expect(await screen.findByRole("link", { name: /Download invoice/ })).toHaveAttribute(
    "href", expect.stringContaining("/partner/stays/documents/invoice/pdf"),
  );
  expect(screen.getByRole("link", { name: /Download credit note/ })).toHaveAttribute(
    "href", expect.stringContaining("/partner/stays/documents/credit/pdf"),
  );
  expect(screen.getByText(/\+ GST/)).toHaveTextContent("199");
});

import type { Schemas } from "@vsolve/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { group, money, unit, unitLine } from "@/features/bookings/fixtures";

import { noRefundDue, processedRefund, refundDetail, refundSummary } from "../refund-fixtures";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { Receipt } = await import("./receipt");

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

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

function order(overrides: Partial<Schemas["Order"]> = {}): Schemas["Order"] {
  return {
    id: "order-456",
    checkout_id: "checkout-1",
    booking_group_id: "group-123",
    quote_id: "quote-1",
    status: "CONFIRMED",
    version: 1,
    total: money(32800),
    payment_split: null,
    bookings: [],
    tax_documents: [taxDocument()],
    created_at: "2026-11-29T15:24:00Z",
    updated_at: "2026-11-29T15:24:00Z",
    ...overrides,
  };
}

/** The booking from the screenshot that started this: one hinge repair, a ₹0 top-up, a fee. */
const paidGroup = group({
  id: "group-123",
  status: "BOOKED",
  order_id: "order-456",
  units: [
    unit({
      id: "unit-1",
      status: "BOOKED",
      starts_at: "2026-11-30T04:30:00Z",
      professional: { display_name: "Ravi K.", headline: "Carpenter", experience_band: "", experience_years: 6 },
      lines: [
        unitLine({ id: "service", label: "Cupboard / Hinge Repair x 1", amount: money(29900) }),
        unitLine({ id: "top-up", kind: "MINIMUM_VISIT_ADJUSTMENT", label: "Minimum visit charge top-up", amount: money(0) }),
        unitLine({ id: "fee", kind: "PLATFORM_FEE_ALLOCATION", label: "Allocated platform fee", amount: money(2900) }),
      ],
      total: money(32800),
    }),
  ],
});

const cancelledGroup = group({
  ...paidGroup,
  status: "CANCELLED",
  units: paidGroup.units.map((item) => ({ ...item, status: "CANCELLED", booking_status: "CANCELLED" })),
});

function serve(
  groupBody: Schemas["BookingGroup"],
  orderBody: Schemas["Order"] | null,
  refunds: Schemas["RefundSummary"] = refundSummary(...groupBody.units.map((item) => noRefundDue(item.id))),
) {
  client.GET.mockImplementation((url: string) => {
    if (url.endsWith("/refund-summary/")) return Promise.resolve(ok(refunds));
    if (url.includes("/booking-groups/")) return Promise.resolve(ok(groupBody));
    if (url.includes("/orders/") && orderBody !== null) return Promise.resolve(ok(orderBody));
    return Promise.reject(new Error(`Unexpected URL: ${url}`));
  });
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function renderReceipt(groupId = "group-123") {
  return render(<Receipt groupId={groupId} />, { wrapper });
}

beforeEach(() => {
  window.sessionStorage.clear();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const method of Object.values(client)) method.mockReset();
});

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "canShare");
  Reflect.deleteProperty(navigator, "share");
});

describe("Receipt", () => {
  it("leads with the amount and its status, then the bill without noise", async () => {
    serve(paidGroup, order());
    renderReceipt();

    expect(await screen.findByRole("heading", { name: "Your receipt" })).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByText("INV-2026-27-25")).toBeInTheDocument();
    expect(screen.getByText("With Ravi K.")).toBeInTheDocument();

    // One name per service, no ₹0 rows, charges named for a customer.
    expect(screen.getByText("Cupboard / Hinge Repair")).toBeInTheDocument();
    expect(screen.queryByText(/x 1/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Minimum visit charge/)).not.toBeInTheDocument();
    expect(screen.getByText("Platform fee")).toBeInTheDocument();
    expect(screen.getByText("Total paid")).toBeInTheDocument();
    expect(screen.getAllByText("₹328").length).toBeGreaterThan(0);
  });

  it("shows the wallet money and the online payment behind the total", async () => {
    serve(
      paidGroup,
      order({
        payment_split: {
          coins_used: 0,
          coin_discount: money(0),
          wallet: money(10000),
          coupon: money(0),
          online: money(22800),
          paid: money(32800),
        },
      }),
    );
    renderReceipt();

    expect(await screen.findByRole("heading", { name: "How you paid" })).toBeInTheDocument();
    expect(screen.getByText("From your wallet").nextElementSibling).toHaveTextContent("₹100");
    expect(screen.getByText("Paid online").nextElementSibling).toHaveTextContent("₹228");
    expect(screen.getByText("Total paid").nextElementSibling).toHaveTextContent("₹328");
    expect(screen.queryByText(/V Coins/)).not.toBeInTheDocument();
  });

  it("counts V Coins as a discount, never as money paid", async () => {
    serve(
      paidGroup,
      order({
        payment_split: {
          coins_used: 100,
          coin_discount: money(1000),
          wallet: money(31800),
          coupon: money(0),
          online: money(0),
          paid: money(31800),
        },
      }),
    );
    renderReceipt();

    expect((await screen.findByText("Total paid")).nextElementSibling).toHaveTextContent("₹328");
    expect(screen.getByText("V Coins (100 coins)").nextElementSibling).toHaveTextContent("₹10");
    expect(screen.queryByText("Bill total")).not.toBeInTheDocument();
    expect(screen.queryByText("Paid online")).not.toBeInTheDocument();
  });

  it("adds no split to a plain online payment", async () => {
    serve(
      paidGroup,
      order({
        payment_split: {
          coins_used: 0,
          coin_discount: money(0),
          wallet: money(0),
          coupon: money(0),
          online: money(32800),
          paid: money(32800),
        },
      }),
    );
    renderReceipt();

    expect(await screen.findByText("Total paid")).toBeInTheDocument();
    expect(screen.queryByText("How you paid")).not.toBeInTheDocument();
  });

  it("claims nothing the issuer cannot: no legal entity, address, GST or tax invoice", async () => {
    serve(paidGroup, order());
    renderReceipt();

    expect(
      await screen.findByText("This is a receipt for your payment to V Solve Hub. It is not a tax invoice."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Pvt\. Ltd\./)).not.toBeInTheDocument();
    expect(screen.queryByText(/GST/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Test document/)).not.toBeInTheDocument();
  });

  it("says tax invoice only when the server's document is one", async () => {
    serve(paidGroup, order({ tax_documents: [taxDocument({ title: "Tax invoice" })] }));
    renderReceipt();

    expect(
      await screen.findByText("This is a computer-generated tax invoice. The downloadable PDF is the formal copy."),
    ).toBeInTheDocument();
  });

  it("marks a test-mode document across the top, so it cannot pass for a real receipt", async () => {
    serve(paidGroup, order({ tax_documents: [taxDocument({ is_test: true })] }));
    renderReceipt();

    expect(await screen.findByText(/Test document\./)).toBeInTheDocument();
    expect(screen.getByText(/not valid for accounts or reimbursement/)).toBeInTheDocument();
  });

  it("lists the receipt and its credit note once a refund is issued", async () => {
    serve(
      cancelledGroup,
      order({
        status: "REFUNDED",
        tax_documents: [
          taxDocument(),
          taxDocument({ id: "doc-2", kind: "CREDIT_NOTE", title: "Credit note", number: "CRN-2026-27-3" }),
        ],
      }),
      refundSummary(processedRefund({ fulfilment_unit_id: "unit-1" })),
    );
    renderReceipt();

    // The status line, and the refund card's own heading.
    expect(await screen.findAllByText("Refund processed")).toHaveLength(2);
    expect(screen.getByText("VSH-RF-3F9A2C71")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy Refund ID" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Documents" })).toBeInTheDocument();
    expect(screen.getByText("CRN-2026-27-3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download credit note CRN-2026-27-3" })).toBeInTheDocument();
  });

  it("shows a refund on its way instead of Paid, with the fee that was kept", async () => {
    serve(
      cancelledGroup,
      order({ status: "REFUNDING" }),
      refundSummary(refundDetail({ fulfilment_unit_id: "unit-1" })),
    );
    renderReceipt();

    expect(await screen.findByText("Usually takes 5–7 working days.")).toBeInTheDocument();
    expect(screen.queryByText("Paid")).not.toBeInTheDocument();
    expect(screen.getByText("₹229")).toBeInTheDocument();
    expect(screen.getByText("₹99")).toBeInTheDocument();
  });

  it.each(["INSTANT", "SCHEDULED"] as const)("takes the coupon off the total paid on an %s booking", async (mode) => {
    serve(
      { ...paidGroup, booking_mode: mode, checkout_coupon_code: "NEW100" },
      order({
        total: money(25033),
        payment_split: {
          coins_used: 0,
          coin_discount: money(0),
          wallet: money(0),
          coupon: money(10000),
          online: money(15033),
          paid: money(15033),
        },
      }),
    );
    renderReceipt();

    expect((await screen.findByText("Total paid")).nextElementSibling).toHaveTextContent("₹150.33");
    expect(screen.getByText("Bill total").nextElementSibling).toHaveTextContent("₹250.33");
    expect(screen.getByText("Coupon NEW100").nextElementSibling).toHaveTextContent("−₹100");
    // The large amount at the top and the total are what was paid; the bill appears once.
    expect(screen.getAllByText("₹150.33")).toHaveLength(2);
    expect(screen.getAllByText("₹250.33")).toHaveLength(1);
  });

  it("shows the refund of a payment that arrived after the booking closed", async () => {
    serve(group({ id: "group-999", status: "EXPIRED", order_id: null }), null, {
      ...refundSummary(noRefundDue("fu-1")),
      status: "IN_PROGRESS",
      unassigned: refundDetail({ fulfilment_unit_id: null, kept: money(0), kept_reason: null }),
    });
    renderReceipt("group-999");

    expect(await screen.findByRole("heading", { name: "Your refund" })).toBeInTheDocument();
    expect(screen.queryByText(/You have not been charged/)).not.toBeInTheDocument();
  });

  it("offers Download only where the browser cannot share files", async () => {
    serve(paidGroup, order());
    renderReceipt();

    expect(await screen.findByRole("button", { name: /Download PDF/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Share/ })).not.toBeInTheDocument();
  });

  it("hands the PDF itself to the share sheet, not a sentence about it", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const fetchPdf = vi.fn().mockResolvedValue(new Response("%PDF-1.4", { status: 200 }));
    vi.stubGlobal("fetch", fetchPdf);
    serve(paidGroup, order());
    renderReceipt();

    fireEvent.click(await screen.findByRole("button", { name: /^Share/ }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(fetchPdf).toHaveBeenCalledWith(expect.stringContaining("/api/v1/tax-documents/doc-1/download/"), {
      credentials: "include",
    });
    const [{ files }] = share.mock.calls[0] as [{ files: File[] }];
    expect(files).toHaveLength(1);
    expect(files[0]?.name).toBe("payment-receipt-INV-2026-27-25.pdf");
    expect(files[0]?.type).toBe("application/pdf");
  });

  it("asks for a second tap when the browser refused the first share after the download", async () => {
    const refused = Object.assign(new Error("not allowed"), { name: "NotAllowedError" });
    const share = vi.fn().mockRejectedValueOnce(refused).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const fetchPdf = vi.fn().mockResolvedValue(new Response("%PDF-1.4", { status: 200 }));
    vi.stubGlobal("fetch", fetchPdf);
    serve(paidGroup, order());
    renderReceipt();

    fireEvent.click(await screen.findByRole("button", { name: /^Share/ }));
    expect(await screen.findByText("Your PDF is ready. Tap Share again to send it.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Share/ }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    // The second tap shares the file already fetched.
    expect(fetchPdf).toHaveBeenCalledTimes(1);
  });

  it("says there is no receipt for a booking that has not been paid for", async () => {
    serve(group({ id: "group-999", order_id: null }), null);
    renderReceipt("group-999");

    expect(await screen.findByText(/There is no receipt yet/i)).toBeInTheDocument();
  });
});

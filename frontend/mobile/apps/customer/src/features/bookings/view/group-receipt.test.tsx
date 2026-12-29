import type { Schemas } from "@vsolve/api-client";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";

import { processedRefund, refundDetail, refundSummary, tracking } from "@/features/payment/refund-fixtures";
import { sharePdf } from "@/lib/pdf-document";

import { group, money, unit, unitLine } from "../fixtures";
import { GroupReceipt } from "./group-receipt";

/**
 * The receipt on a phone. It used to share a sentence with a raw booking id ("Payment receipt for
 * booking 5d0c…") instead of the document, called itself a tax invoice with GST included, and
 * printed a company address and a ₹0 row. These pin the opposite.
 */

let mockGroupQuery: Record<string, unknown> = {};
let mockOrderQuery: Record<string, unknown> = {};
const mockGet = jest.fn();
let mockRefunds = tracking();

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ GET: mockGet }) }));
jest.mock("@vsolve/api-client", () => ({
  ...jest.requireActual("@vsolve/api-client"),
  request: async (call: () => Promise<{ data: unknown }>) => (await call()).data,
}));

jest.mock("@/lib/pdf-document", () => {
  class SharingUnavailableError extends Error {}
  return { SharingUnavailableError, sharePdf: jest.fn(() => Promise.resolve()) };
});

jest.mock("@/features/payment/refund-queries", () => ({ useBookingRefunds: () => mockRefunds }));
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  useBookingGroup: () => mockGroupQuery,
}));
jest.mock("@/features/payment/queries", () => ({
  ...jest.requireActual("@/features/payment/queries"),
  useOrder: () => mockOrderQuery,
}));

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
    id: "146b08df-6402-423d-8fab-ab15152576ca",
    checkout_id: "checkout-1",
    booking_group_id: "5d0cf87d-3843-4031-b019-07f858e96c5e",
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

/** The booking from the screenshot: one hinge repair, a ₹0 top-up, a platform fee. */
const paidGroup = group({
  id: "5d0cf87d-3843-4031-b019-07f858e96c5e",
  status: "BOOKED",
  order_id: "146b08df-6402-423d-8fab-ab15152576ca",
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

function showing(groupBody: Schemas["BookingGroup"], orderBody: Schemas["Order"] | null) {
  mockGroupQuery = { data: groupBody, isPending: false, isError: false, error: null, refetch: jest.fn() };
  mockOrderQuery =
    orderBody === null
      ? { data: undefined, isPending: false, isError: false, error: null, refetch: jest.fn() }
      : { data: orderBody, isPending: false, isError: false, error: null, refetch: jest.fn() };
  return render(<GroupReceipt groupId={groupBody.id} />);
}

const cancelledGroup = group({
  ...paidGroup,
  status: "CANCELLED",
  units: paidGroup.units.map((item) => ({ ...item, status: "CANCELLED", booking_status: "CANCELLED" })),
});

beforeEach(() => {
  mockRefunds = tracking();
  mockGet.mockReset();
  mockGet.mockResolvedValue({ data: new ArrayBuffer(8), error: undefined });
  jest.mocked(sharePdf).mockReset();
  jest.mocked(sharePdf).mockResolvedValue(undefined);
  jest.mocked(Clipboard.setStringAsync).mockClear();
});

test("leads with the amount and its status, then the bill without noise", async () => {
  const view = await showing(paidGroup, order());

  expect(view.getByRole("header", { name: "Your receipt" })).toBeTruthy();
  expect(view.getByText("Paid")).toBeTruthy();
  expect(view.getByText("INV-2026-27-25")).toBeTruthy();
  expect(view.getByText("With Ravi K.")).toBeTruthy();
  expect(view.getByText("Cupboard / Hinge Repair")).toBeTruthy();
  expect(view.queryByText(/x 1/)).toBeNull();
  expect(view.queryByText(/Minimum visit charge/)).toBeNull();
  expect(view.getByText("Platform fee")).toBeTruthy();
  expect(view.getByText("Total paid")).toBeTruthy();
  expect(view.getAllByText("₹328").length).toBeGreaterThan(0);
});

test("claims nothing the issuer cannot: no company address, GST or tax invoice", async () => {
  const view = await showing(paidGroup, order());

  expect(view.getByText("This is a receipt for your payment to V Solve Hub. It is not a tax invoice.")).toBeTruthy();
  expect(view.queryByText(/Pvt\. Ltd\./)).toBeNull();
  expect(view.queryByText(/Hitech City/)).toBeNull();
  expect(view.queryByText(/GST/)).toBeNull();
  expect(view.queryByText(/Test document/)).toBeNull();
});

test("says tax invoice only when the server's document is one", async () => {
  const view = await showing(paidGroup, order({ tax_documents: [taxDocument({ title: "Tax invoice" })] }));

  expect(view.getByText("This is a computer-generated tax invoice. The PDF is the formal copy.")).toBeTruthy();
});

test("marks a test-mode document across the top", async () => {
  const view = await showing(paidGroup, order({ tax_documents: [taxDocument({ is_test: true })] }));

  expect(view.getByText("Test document.")).toBeTruthy();
  expect(view.getByText(/not valid for accounts or reimbursement/)).toBeTruthy();
});

test("shares the PDF file itself, fetched through the signed-in API client", async () => {
  const view = await showing(paidGroup, order());

  await fireEvent.press(view.getByText("Share or save PDF"));

  await waitFor(() => expect(sharePdf).toHaveBeenCalledTimes(1));
  expect(mockGet).toHaveBeenCalledWith("/api/v1/tax-documents/{document_id}/download/", {
    params: { path: { document_id: "doc-1" } },
    parseAs: "arrayBuffer",
  });
  expect(sharePdf).toHaveBeenCalledWith(
    expect.any(ArrayBuffer),
    "payment-receipt-INV-2026-27-25.pdf",
    "Payment receipt INV-2026-27-25",
  );
});

test("says so when the PDF could not be prepared", async () => {
  jest.mocked(sharePdf).mockRejectedValueOnce(new Error("disk full"));
  const view = await showing(paidGroup, order());

  await fireEvent.press(view.getByText("Share or save PDF"));

  expect(await view.findByText("The PDF could not be prepared. Try again.")).toBeTruthy();
});

test("shows a refund on its way instead of Paid, with the fee that was kept", async () => {
  mockRefunds = tracking({ summary: refundSummary(refundDetail({ fulfilment_unit_id: "unit-1" })) });
  const view = await showing(cancelledGroup, order({ status: "REFUNDING" }));

  // The status line, and the refund card's own heading.
  expect(view.getAllByText("Refund in progress")).toHaveLength(2);
  expect(view.getByText("Usually takes 5–7 working days.")).toBeTruthy();
  expect(view.queryByText("Paid")).toBeNull();
  expect(view.getByText("₹229")).toBeTruthy();
  expect(view.getByText("₹99")).toBeTruthy();
});

test("shows the refund of a payment that arrived after the booking closed", async () => {
  mockRefunds = tracking({
    summary: {
      ...refundSummary(),
      status: "IN_PROGRESS",
      unassigned: refundDetail({ fulfilment_unit_id: null, kept: money(0), kept_reason: null }),
    },
  });
  const view = await showing(group({ id: "group-999", status: "EXPIRED", order_id: null }), null);

  expect(view.getByText("Refund in progress")).toBeTruthy();
  expect(view.queryByText(/You have not been charged/)).toBeNull();
});

test("lists the receipt and its credit note once a refund is issued", async () => {
  mockRefunds = tracking({ summary: refundSummary(processedRefund({ fulfilment_unit_id: "unit-1" })) });
  const view = await showing(
    cancelledGroup,
    order({
      status: "REFUNDED",
      tax_documents: [
        taxDocument(),
        taxDocument({ id: "doc-2", kind: "CREDIT_NOTE", title: "Credit note", number: "CRN-2026-27-3" }),
      ],
    }),
  );

  expect(view.getAllByText("Refund processed")).toHaveLength(2);
  await fireEvent.press(view.getByLabelText("Copy Refund ID"));
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith("VSH-RF-3F9A2C71");
  expect(view.getByRole("header", { name: "Documents" })).toBeTruthy();
  expect(view.getByText("CRN-2026-27-3")).toBeTruthy();

  await fireEvent.press(view.getByLabelText("Share credit note CRN-2026-27-3"));
  await waitFor(() =>
    expect(sharePdf).toHaveBeenCalledWith(
      expect.any(ArrayBuffer),
      "credit-note-CRN-2026-27-3.pdf",
      "Credit note CRN-2026-27-3",
    ),
  );
});

test("folds the IDs away for support, and copies one on request", async () => {
  const view = await showing(paidGroup, order());

  expect(view.queryByText("5d0cf87d-3843-4031-b019-07f858e96c5e")).toBeNull();
  await fireEvent.press(view.getByText("Booking and order IDs"));
  expect(view.getByText("5d0cf87d-3843-4031-b019-07f858e96c5e")).toBeTruthy();
  expect(view.getByText("146b08df-6402-423d-8fab-ab15152576ca")).toBeTruthy();

  await fireEvent.press(view.getByLabelText("Copy Booking ID"));
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith("5d0cf87d-3843-4031-b019-07f858e96c5e");
});

test("says there is no receipt for a booking that has not been paid for", async () => {
  const view = await showing(group({ id: "group-999", order_id: null }), null);

  expect(view.getByText("There is no receipt yet")).toBeTruthy();
});

test("shows the wallet money and the online payment behind the total", async () => {
  const view = await showing(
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

  expect(view.getByText("How you paid")).toBeTruthy();
  expect(view.getByText("From your wallet")).toBeTruthy();
  expect(view.getByText("₹100")).toBeTruthy();
  expect(view.getByText("Paid online")).toBeTruthy();
  expect(view.getByText("₹228")).toBeTruthy();
  expect(view.queryByText(/V Coins/)).toBeNull();
});

test("lists V Coins as a way of paying, not as a discount", async () => {
  const view = await showing(
    paidGroup,
    order({
      payment_split: {
        coins_used: 100,
        coin_discount: money(1000),
        wallet: money(0),
        coupon: money(0),
        online: money(31800),
        paid: money(31800),
      },
    }),
  );

  expect(view.getByText("How you paid")).toBeTruthy();
  expect(view.getByText("V Coins (100 coins)")).toBeTruthy();
  expect(view.getByText("Paid online")).toBeTruthy();
  expect(view.queryByText(/discount/i)).toBeNull();
});

test.each(["INSTANT", "SCHEDULED"] as const)("takes the coupon off the total paid on an %s booking", async (mode) => {
  const view = await showing(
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

  expect(view.getByText("Bill total")).toBeTruthy();
  expect(view.getByText("Coupon NEW100")).toBeTruthy();
  // The large amount at the top and the total are what was paid; the bill appears once.
  expect(view.getAllByText("₹150.33")).toHaveLength(2);
  expect(view.getAllByText("₹250.33")).toHaveLength(1);
});

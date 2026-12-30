import { render } from "@testing-library/react-native";

import { paidSummary } from "@/features/bookings/fixtures";

import { Receipt } from "./receipt";

/**
 * The website's receipt on a phone: the document on the receipt route and the inline card on
 * the booking. The receipt states only the money Vsolve collected; crew payments sit beside it
 * as acknowledged activity, never relabelled as a receipt.
 */

const mockEngagement = { current: null as unknown };

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({}) }));

jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  useAuthGuard: () => ({ user: { phone_number: "+919876543210" } }),
}));

jest.mock("../queries", () => ({
  useEngagement: () => ({
    isPending: false,
    data: mockEngagement.current ?? undefined,
    error: null,
    refetch: jest.fn(),
  }),
}));

// The adapter is exercised by its own tests; here the screen reads a finished view.
jest.mock("../adapters", () => ({
  toEngagementView: (view: unknown) => view,
}));

const RECEIPT = {
  number: "RCPT-0042",
  purpose: "Booking fee for Event staff",
  payment: paidSummary({
    bill_paise: 5_000,
    coupon_code: "",
    coupon_discount_paise: 0,
    online_paise: 5_000,
    customer_paid_paise: 5_000,
  }),
  paidLabel: "₹50",
  paidOn: "29 Nov 2026",
};

function view(overrides: Record<string, unknown> = {}) {
  return {
    engagementId: "abcd1234-0000-4000-8000-000000000000",
    accessReceipt: RECEIPT,
    crewTerms: null,
    stages: [],
    ...overrides,
  };
}

beforeEach(() => {
  mockEngagement.current = null;
});

test("the document receipt states the Vsolve payment and its references", async () => {
  mockEngagement.current = view();
  const screen = await render(<Receipt engagementId="abcd1234-0000-4000-8000-000000000000" variant="document" />);

  expect(screen.getByText("Payment receipt")).toBeTruthy();
  expect(screen.getByText("Vsolve payment received")).toBeTruthy();
  expect(screen.getAllByText("RCPT-0042").length).toBeGreaterThan(0);
  expect(screen.getByText("VSH-ABCD1234")).toBeTruthy();
  expect(screen.getByText("+919876543210")).toBeTruthy();
  expect(screen.getByText("Total paid to V Solve Hub")).toBeTruthy();
  expect(screen.getByText("This is a receipt, not a tax invoice.")).toBeTruthy();
  expect(screen.getByText("Back to this booking")).toBeTruthy();
});

test("a crew booking's record keeps direct crew payments apart from the receipt", async () => {
  mockEngagement.current = view({
    crewTerms: { totalCustomerLabel: "₹1,850", leadReceiptLabel: "₹1,800" },
    stages: [
      {
        stageId: "day-1",
        label: "Day 1",
        status: "COMPLETED",
        shiftSummary: { settlementStatus: "SETTLED", chip: { label: "Paid" } },
      },
    ],
  });
  const screen = await render(<Receipt engagementId="abcd1234-0000-4000-8000-000000000000" variant="document" />);

  expect(screen.getByText("Booking payment record")).toBeTruthy();
  expect(screen.getByText("All payments confirmed")).toBeTruthy();
  expect(screen.getByText("Entire booking")).toBeTruthy();
  expect(screen.getByText("Paid directly to crew")).toBeTruthy();
  expect(screen.getAllByText("Confirmed paid")).toHaveLength(2);
  expect(screen.getByText("Only the V Solve Hub payment above is a receipt.")).toBeTruthy();
});

test("the inline card links to the full record", async () => {
  mockEngagement.current = view({
    crewTerms: { totalCustomerLabel: "₹1,850", leadReceiptLabel: "₹1,800" },
  });
  const screen = await render(<Receipt engagementId="abcd1234-0000-4000-8000-000000000000" variant="inline" />);

  expect(screen.getByText("Booking payments")).toBeTruthy();
  expect(screen.getByText("Total booking price ₹1,850")).toBeTruthy();
  expect(screen.getByText("V Solve Hub booking fee")).toBeTruthy();
  expect(screen.getByText("View payment record")).toBeTruthy();
});

test("a booking with nothing charged says so instead of inventing a receipt", async () => {
  mockEngagement.current = view({ accessReceipt: null });
  const screen = await render(<Receipt engagementId="abcd1234-0000-4000-8000-000000000000" variant="document" />);

  expect(screen.getByText(/There is no receipt on this booking yet/)).toBeTruthy();
});

test.each(["document", "inline"] as const)("the %s receipt shows what was paid after a coupon", async (variant) => {
  mockEngagement.current = view({
    accessReceipt: {
      ...RECEIPT,
      payment: paidSummary(),
      paidLabel: "₹258.93",
    },
  });
  const screen = await render(<Receipt engagementId="abcd1234-0000-4000-8000-000000000000" variant={variant} />);

  expect(screen.getAllByText("₹258.93").length).toBeGreaterThan(0);
  if (variant === "inline") {
    expect(screen.getByText("₹358.93 less Coupon · SAVE100 (−₹100)")).toBeTruthy();
  } else {
    expect(screen.getByText("Bill total")).toBeTruthy();
    expect(screen.getByText("₹358.93")).toBeTruthy();
    expect(screen.getByText("Coupon · SAVE100")).toBeTruthy();
  }
});

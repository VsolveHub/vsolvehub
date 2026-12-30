import { fireEvent, render, waitFor } from "@testing-library/react-native";

import type { ScopeAmendment } from "../queries";
import { ScopeAmendmentSection } from "./visit-panel";

const mockApprove = { mutateAsync: jest.fn(), isPending: false, isError: false, error: null };
const mockDecline = { mutate: jest.fn(), isPending: false, isError: false };
const mockCheckout = jest.fn();
const mockRefresh = jest.fn();
const mockReference = jest.fn();
const mockFunding = { coupon_code: "SAVE100", coin_burn_amount: 20, expected_to_pay_paise: 38000 };
let mockBox: { preview: { to_pay_paise: number } | null; funding: typeof mockFunding | null };

jest.mock("../queries", () => ({
  useApproveAmendment: () => mockApprove,
  useDeclineAmendment: () => mockDecline,
}));

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({}),
  useCompleteOrOpenCheckout: () => mockCheckout,
}));

jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  usePaymentBox: (_client: unknown, reference: unknown) => {
    mockReference(reference);
    return { ...mockBox, refresh: mockRefresh };
  },
}));

jest.mock("@/features/payment/view/pay-box", () => ({
  PayBox: () => null,
  AmountChangedNotice: () => null,
}));

jest.mock("@/features/account/view/coins-earned", () => ({}));
jest.mock("@/features/account/view/coins-reward-row", () => ({}));
jest.mock("@/features/bookings/queries", () => ({}));
jest.mock("@/features/bookings/view/booking-format", () => ({}));
jest.mock("@/features/bookings/view/mock-professional-card", () => ({}));
jest.mock("@/features/bookings/view/paid-visit-cards", () => ({}));
jest.mock("@/features/bookings/view/professional-card", () => ({}));
jest.mock("@/features/bookings/view/visit-start-code", () => ({}));
jest.mock("@/features/payment/view/refund-card", () => ({}));
jest.mock("@/features/payment/view/money", () => ({}));
jest.mock("@/features/ratings/view/completion-rating", () => ({}));
jest.mock("@/features/ratings/view/visit-feedback-form", () => ({}));
jest.mock("@/features/support/view/booking-support", () => ({}));
jest.mock("./completion-decision", () => ({}));
jest.mock("./thanks-for-confirming", () => ({}));
jest.mock("./visit-actions", () => ({}));
jest.mock("./visit-hero", () => ({}));

const amendment = {
  id: "amend-1",
  status: "PROPOSED",
  reason: "A second tap needs replacing",
  total_paise: 50000,
  lines: [],
} as unknown as ScopeAmendment;

beforeEach(() => {
  jest.clearAllMocks();
  mockBox = { preview: { to_pay_paise: 38000 }, funding: mockFunding };
  mockApprove.mutateAsync.mockResolvedValue({ payment_attempt_id: "attempt-1" });
});

describe("ScopeAmendmentSection", () => {
  it("sends the coupon, coins and total the Customer was shown", async () => {
    const view = await render(<ScopeAmendmentSection onSettled={() => undefined} amendment={amendment} bookingId="b-1" />);

    expect(mockReference).toHaveBeenCalledWith({
      kind: "SCOPE_AMENDMENT",
      reference_id: "amend-1",
    });
    fireEvent.press(view.getByText(/^Approve and pay/));

    await waitFor(() => {
      expect(mockApprove.mutateAsync).toHaveBeenCalledWith({
        amendmentId: "amend-1",
        bookingId: "b-1",
        funding: mockFunding,
        needsNewPayment: false,
      });
      expect(mockCheckout).toHaveBeenCalledWith("attempt-1");
    });
  });

  it("asks to confirm when nothing is left to pay", async () => {
    mockBox = { preview: { to_pay_paise: 0 }, funding: { ...mockFunding, expected_to_pay_paise: 0 } };
    const view = await render(<ScopeAmendmentSection onSettled={() => undefined} amendment={amendment} bookingId="b-1" />);

    expect(view.getByText("Approve and confirm")).toBeTruthy();
  });

  it("does not approve before the total has loaded", async () => {
    mockBox = { preview: null, funding: null };
    const view = await render(<ScopeAmendmentSection onSettled={() => undefined} amendment={amendment} bookingId="b-1" />);

    fireEvent.press(view.getByText("Approve and pay"));

    expect(mockApprove.mutateAsync).not.toHaveBeenCalled();
  });
});

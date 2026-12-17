import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { RequestAccessPanel } from "./request-access-panel";

/** The quote unlock takes V Coins, and is charged at the server's To pay. */

const mockUnlock = jest.fn();
let mockToPay = 4900;
let mockFunding: unknown = null;

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({}),
  useCompleteOrOpenCheckout: () => jest.fn(),
}));

jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  unlockPhase: () => "purchasable",
  usePaymentBox: () => ({
    preview: { to_pay_paise: mockToPay },
    funding: mockFunding,
    refresh: jest.fn(),
  }),
}));

jest.mock("expo-router", () => ({ Link: () => null }));

jest.mock("@/features/payment/view/pay-box", () => ({
  PayBox: () => null,
  AmountChangedNotice: () => null,
}));

jest.mock("@/features/account/view/profile-completion-dialog", () => ({
  useProfileCompletionGate: () => ({ run: (action: () => void) => action(), dialog: null }),
}));

jest.mock("@/features/crew/queries", () => ({
  useRateCardState: () => ({ data: undefined, isPending: false }),
}));
jest.mock("@/features/crew/view/crew-dispatch-panel", () => ({ CrewDispatchPanel: () => null }));
jest.mock("@/features/quotes/adapters", () => ({}));
jest.mock("@/features/quotes/queries", () => ({}));
jest.mock("@/features/quotes/view/quote-card", () => ({}));
jest.mock("./access-refusal", () => ({ AccessRefusal: () => null }));
jest.mock("./visit-plan-checkout", () => ({}));
jest.mock("./visit-tracker", () => ({}));

jest.mock("../adapters", () => ({
  toTeaserListView: () => ({ teasers: [], usableQuoteCount: 1 }),
  unlockPriceLabel: () => "₹99",
}));

jest.mock("../queries", () => ({
  useQuoteTeasers: () => ({ data: {}, isPending: false, error: null, refetch: jest.fn() }),
  useUnlockState: () => ({
    data: { price_paise: 9900, usable_quote_count: 1 },
    isPending: false,
    error: null,
    refetch: jest.fn(),
  }),
  useStartUnlockCheckout: () => ({ mutateAsync: mockUnlock, isPending: false, error: null }),
}));

const show = () => render(<RequestAccessPanel requirementId="req-1" archetype="A3_TIME_BLOCK" />);

beforeEach(() => {
  mockUnlock.mockReset();
  mockUnlock.mockResolvedValue({ payment_attempt_id: "attempt-1" });
  mockToPay = 4900;
  mockFunding = { coupon_code: "", coin_burn_amount: 500, expected_to_pay_paise: 4900 };
});

test("the button names the server's To pay and the unlock is sent the V Coins", async () => {
  const view = await show();

  await fireEvent.press(view.getByText("Unlock the quotes for ₹49"));

  await waitFor(() =>
    expect(mockUnlock).toHaveBeenCalledWith({
      requirementId: "req-1",
      isRetryAfterFailure: false,
      funding: mockFunding,
    }),
  );
});

test("nothing is sent until the server has priced the unlock", async () => {
  mockFunding = null;
  const view = await show();

  await fireEvent.press(view.getByText("Unlock the quotes for ₹49"));

  expect(mockUnlock).not.toHaveBeenCalled();
});

test("it says Confirm when V Coins cover the whole price", async () => {
  mockToPay = 0;
  const view = await show();

  expect(view.getByText("Confirm")).toBeTruthy();
});

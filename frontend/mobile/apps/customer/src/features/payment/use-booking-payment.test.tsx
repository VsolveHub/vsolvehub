import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { group } from "@/features/bookings/fixtures";
import { useBookingPayment } from "./use-booking-payment";

const mockStart = jest.fn();
const mockCompleteOrOpen = jest.fn();
let mockExistingAttempt: unknown = undefined;

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({}),
  useCompleteOrOpenCheckout: () => mockCompleteOrOpen,
}));

const mockRefreshBox = jest.fn();
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  usePaymentBox: () => ({
    preview: { wallet: { applied_paise: 5000 } },
    funding: { coupon_code: "FLAT50", coin_burn_amount: 100, expected_to_pay_paise: 26800 },
    ready: true,
    refresh: mockRefreshBox,
  }),
}));

jest.mock("@/features/account/view/profile-completion-dialog", () => ({
  useProfileCompletionGate: () => ({ run: (action: () => void) => action(), dialog: null }),
}));

jest.mock("./queries", () => ({
  ...jest.requireActual("./queries"),
  useCheckoutPayment: () => ({ data: mockExistingAttempt }),
  useStartPayment: () => ({ mutateAsync: mockStart, isPending: false, data: undefined }),
}));

function attempt(overrides: Record<string, unknown> = {}) {
  return {
    id: "attempt-1",
    checkout_id: "checkout-1",
    status: "CREATED",
    reconciliation_state: "OK",
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    provider: "razorpay",
    provider_public_key: "rzp_test_key",
    provider_order_id: "order_1",
    amount: { amount_paise: 32800, currency: "INR" },
    allocations: [],
    ...overrides,
  };
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

const payable = () => group({ status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED" });

beforeEach(() => {
  mockStart.mockReset();
  mockCompleteOrOpen.mockReset();
  mockExistingAttempt = undefined;
});

test("one tap starts the payment and opens Razorpay; paying there turns into confirming", async () => {
  mockStart.mockResolvedValue(attempt());
  mockCompleteOrOpen.mockResolvedValue({ mode: "checkout", ended: "paid", attempt: attempt() });

  const { result } = await renderHook(() => useBookingPayment(payable()), { wrapper });
  expect(result.current.state).toBe("ready");

  await act(async () => {
    result.current.handlePay();
  });

  await waitFor(() => expect(result.current.state).toBe("confirming"));
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(mockStart.mock.calls[0]![0]).toMatchObject({
    checkoutId: "checkout-1",
    expectedCheckoutVersion: 1,
    walletAmountPaise: 5000,
    coinBurnAmount: 100,
    couponCode: "FLAT50",
    expectedToPayPaise: 26800,
  });
  expect(mockCompleteOrOpen).toHaveBeenCalledWith("attempt-1");
});

test("an open payment is reused, not started again", async () => {
  mockExistingAttempt = attempt();
  mockCompleteOrOpen.mockResolvedValue({ mode: "checkout", ended: "dismissed", attempt: attempt() });

  const { result } = await renderHook(() => useBookingPayment(payable()), { wrapper });
  await act(async () => {
    result.current.handlePay();
  });

  await waitFor(() => expect(mockCompleteOrOpen).toHaveBeenCalledWith("attempt-1"));
  expect(mockStart).not.toHaveBeenCalled();
  // Closed without paying: Pay is offered again.
  expect(result.current.state).toBe("ready");
});

test("a payment the server already captured is confirming, and is never paid again", async () => {
  mockExistingAttempt = attempt({ status: "CAPTURED" });

  const { result } = await renderHook(() => useBookingPayment(payable()), { wrapper });
  await waitFor(() => expect(result.current.state).toBe("confirming"));

  await act(async () => {
    result.current.handlePay();
  });
  expect(mockStart).not.toHaveBeenCalled();
  expect(mockCompleteOrOpen).not.toHaveBeenCalled();
});

test("a failed payment says so, and Pay starts a new one", async () => {
  mockExistingAttempt = attempt({ status: "FAILED" });
  mockStart.mockResolvedValue(attempt({ id: "attempt-2" }));
  mockCompleteOrOpen.mockResolvedValue({ mode: "checkout", ended: "dismissed", attempt: attempt({ id: "attempt-2" }) });

  const { result } = await renderHook(() => useBookingPayment(payable()), { wrapper });
  expect(result.current.state).toBe("not-charged");

  await act(async () => {
    result.current.handlePay();
  });
  await waitFor(() => expect(mockCompleteOrOpen).toHaveBeenCalledWith("attempt-2"));
  expect(mockStart).toHaveBeenCalledTimes(1);
});

test("an unclear outcome asks the customer to check, not to pay again", async () => {
  mockExistingAttempt = attempt({ status: "AUTHORIZED" });

  const { result } = await renderHook(() => useBookingPayment(payable()), { wrapper });

  expect(result.current.state).toBe("check");
});

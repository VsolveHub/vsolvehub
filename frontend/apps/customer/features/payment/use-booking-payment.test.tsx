import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { group } from "@/features/bookings/fixtures";

/**
 * Paying from the booking page in one click. What these prevent: a second payment page in the
 * way, starting a new payment when one is already open, and — the dangerous one — offering Pay
 * again while a payment Razorpay already took is still being confirmed.
 */

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  waitForHandoff: vi.fn(),
  openCheckout: vi.fn(),
  refreshBox: vi.fn(),
  existing: undefined as unknown,
}));

vi.mock("@/features/account/view/profile-completion-dialog", () => ({
  useProfileCompletionGate: () => ({ run: (action: () => void) => action(), dialog: null }),
}));
vi.mock("@vsolve/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vsolve/query")>()),
  usePaymentBox: () => ({
    preview: { wallet: { applied_paise: 0 } },
    funding: { coupon_code: "", coin_burn_amount: 0, expected_to_pay_paise: 32800 },
    ready: true,
    refresh: mocks.refreshBox,
  }),
}));
vi.mock("./standalone-handoff", () => ({ waitForPaymentHandoff: mocks.waitForHandoff }));
vi.mock("./model/provider-handoff", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./model/provider-handoff")>()),
  openProviderCheckout: mocks.openCheckout,
}));
vi.mock("./queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./queries")>()),
  useCheckoutPayment: () => ({ data: mocks.existing }),
  useStartPayment: () => ({ mutateAsync: mocks.start, isPending: false, data: undefined }),
}));

const { useBookingPayment } = await import("./use-booking-payment");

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
  mocks.start.mockReset();
  mocks.waitForHandoff.mockReset();
  mocks.openCheckout.mockReset();
  mocks.existing = undefined;
});

describe("useBookingPayment", () => {
  it("starts the payment and opens Razorpay in one click; paying there turns into confirming", async () => {
    mocks.start.mockResolvedValue(attempt());
    mocks.waitForHandoff.mockResolvedValue(attempt());
    mocks.openCheckout.mockResolvedValue("paid");

    const { result } = renderHook(() => useBookingPayment(payable()), { wrapper });
    expect(result.current.state).toBe("ready");

    await act(async () => {
      result.current.handlePay();
    });

    await waitFor(() => expect(result.current.state).toBe("confirming"));
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.openCheckout).toHaveBeenCalledTimes(1);
  });

  it("reuses an open payment, and offers Pay again when Razorpay is closed without paying", async () => {
    mocks.existing = attempt();
    mocks.waitForHandoff.mockResolvedValue(attempt());
    mocks.openCheckout.mockResolvedValue("closed");

    const { result } = renderHook(() => useBookingPayment(payable()), { wrapper });
    await act(async () => {
      result.current.handlePay();
    });

    await waitFor(() => expect(mocks.openCheckout).toHaveBeenCalledTimes(1));
    expect(mocks.start).not.toHaveBeenCalled();
    expect(result.current.state).toBe("ready");
  });

  it("never pays again for a payment the server already captured", async () => {
    mocks.existing = attempt({ status: "CAPTURED" });

    const { result } = renderHook(() => useBookingPayment(payable()), { wrapper });
    await waitFor(() => expect(result.current.state).toBe("confirming"));

    await act(async () => {
      result.current.handlePay();
    });
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.openCheckout).not.toHaveBeenCalled();
  });

  it("offers another try after a failed payment, and starts a new one on Pay", async () => {
    mocks.existing = attempt({ status: "FAILED" });
    mocks.start.mockResolvedValue(attempt({ id: "attempt-2" }));
    mocks.waitForHandoff.mockResolvedValue(attempt({ id: "attempt-2" }));
    mocks.openCheckout.mockResolvedValue("closed");

    const { result } = renderHook(() => useBookingPayment(payable()), { wrapper });
    expect(result.current.state).toBe("not-charged");

    await act(async () => {
      result.current.handlePay();
    });
    await waitFor(() => expect(mocks.openCheckout).toHaveBeenCalledTimes(1));
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });

  it("asks to check, not to pay again, when the outcome is unclear", () => {
    mocks.existing = attempt({ status: "AUTHORIZED" });

    const { result } = renderHook(() => useBookingPayment(payable()), { wrapper });

    expect(result.current.state).toBe("check");
  });
});

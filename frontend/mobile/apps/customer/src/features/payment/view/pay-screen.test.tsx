// Ported from frontend/apps/customer/features/payment/view/payment-workspace.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { group, unit } from "@/features/bookings/fixtures";

import { PayScreen } from "./pay-screen";

const mockClient = {
  GET: jest.fn(),
  POST: jest.fn(),
  PATCH: jest.fn(),
  PUT: jest.fn(),
  DELETE: jest.fn(),
};

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => mockClient,
  useCompleteOrOpenCheckout: () => mockCheckout,
}));

const mockCheckout = jest.fn();

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: () => true,
};

jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
}));

jest.mock("@/features/account/view/profile-completion-dialog", () => ({
  useProfileCompletionGate: () => ({
    run: (cb: () => void) => cb(),
    dialog: null,
  }),
}));

function ok<T>(data: T, status = 200) {
  return { data, error: undefined, response: new Response(null, { status }) };
}

function notFound() {
  return {
    data: undefined,
    error: {
      error: {
        code: "not_found",
        message: "No payment attempt exists for this checkout.",
        details: null,
        retryable: false,
        request_id: "req_1",
      },
    },
    response: new Response(null, { status: 404 }),
  };
}

const mockGroup = group({
  id: "group-1",
  status: "PAYMENT_PENDING",
  checkout_id: "checkout-1",
  checkout_version: 1,
  recovery_action: "PAYMENT_REQUIRED",
  order_id: null,
  units: [unit({ status: "PAYMENT_PENDING" })],
});

const mockAttempt = {
  id: "attempt-1",
  checkout_id: "checkout-1",
  booking_group_id: "group-1",
  quote_id: "quote-1",
  purpose: "BOOKING_GROUP",
  provider: "razorpay",
  provider_public_key: "rzp_test_key",
  provider_order_id: "order_abc",
  status: "CREATED",
  reconciliation_state: "PENDING",
  failure_code: "",
  version: 1,
  amount: { amount_paise: 50000, currency: "INR" },
  wallet_reserved_paise: 5000,
  coins_burned: 50,
  coin_discount_paise: 5000,
  razorpay_amount_paise: 40000,
  expires_at: null,
  allocations: [],
  created_at: "2026-08-04T11:55:00.000Z",
  updated_at: "2026-08-04T11:55:00.000Z",
};

const mockPreview = {
  amount_paise: 50000,
  price_paise: 50000,
  taxes_and_fee_paise: 0,
  deposit_paise: 0,
  lines: [],
  payment_attempt_id: null,
  coupon: null,
  coupon_error: null,
  coins: {
    allowed: true,
    usable_coins: 0,
    saving_paise: 0,
    applied_coins: 0,
    discount_paise: 0,
    spendable_coins: 0,
    pending_coins: 0,
    next_unlock_coins: 0,
    next_unlock_at: null,
  },
  wallet: { allowed: true, balance_paise: 0, applied_paise: 0 },
  to_pay_paise: 50000,
};

describe("PayScreen", () => {
  let queryClient: QueryClient;

  function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  });

  afterEach(() => {
    cleanup();
    queryClient.clear();
  });

  it("starts the payment with what the server's preview showed", async () => {
    mockClient.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(mockGroup));
      if (path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(notFound());
      if (path === "/api/v1/customer/wallet/")
        return Promise.resolve(ok({ available_balance_paise: 10000 }));
      if (path === "/api/v1/customer/coins/")
        return Promise.resolve(ok({ spendable_coins: 100 }));
      return Promise.resolve(notFound());
    });

    mockClient.POST.mockImplementation((path: string) => {
      if (path === "/api/v1/payment-attempts/") return Promise.resolve(ok(mockAttempt, 202));
      if (path === "/api/v1/customer/payment-preview/") return Promise.resolve(ok(mockPreview));
      return Promise.resolve(notFound());
    });

    const view = await render(<PayScreen groupId="group-1" />, { wrapper: QueryWrapper });

    expect(await view.findByText("Pay for your booking")).toBeTruthy();
    expect(await view.findByText("To pay")).toBeTruthy();

    await fireEvent.press(view.getByText("Continue to payment"));

    await waitFor(() => {
      expect(mockClient.POST).toHaveBeenCalledWith(
        "/api/v1/payment-attempts/",
        expect.objectContaining({
          body: {
            checkout_id: "checkout-1",
            expected_checkout_version: 1,
            wallet_amount_paise: 0,
            coin_burn_amount: 0,
            coupon_code: "",
            expected_to_pay_paise: 50000,
          },
        }),
      );
    });
  });

  function serve(attempt: Record<string, unknown> | null, preview: Record<string, unknown> = mockPreview) {
    mockClient.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(mockGroup));
      if (attempt !== null && path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(ok(attempt));
      return Promise.resolve(notFound());
    });
    mockClient.POST.mockImplementation((path: string) =>
      Promise.resolve(path === "/api/v1/customer/payment-preview/" ? ok(preview) : notFound()),
    );
  }

  it("lists the server's bill lines and asks for the amount after the coupon", async () => {
    serve(null, {
      ...mockPreview,
      amount_paise: 35_893,
      lines: [
        { code: "service", label: "Service", amount_paise: 29_900 },
        { code: "platform_fee", label: "Platform fee", amount_paise: 2_900 },
        { code: "tax_service", label: "GST on the service", amount_paise: 1_495 },
        { code: "tax_platform", label: "GST on platform services", amount_paise: 1_598 },
      ],
      coupon: { code: "SAVE100", discount_paise: 10_000 },
      to_pay_paise: 25_893,
    });
    const view = await render(<PayScreen groupId="group-1" />, { wrapper: QueryWrapper });

    expect(await view.findByText("₹258.93")).toBeTruthy();
    expect(view.getByText("GST on the service")).toBeTruthy();
    expect(view.getByText("₹14.95")).toBeTruthy();
    expect(view.getByText("GST on platform services")).toBeTruthy();
    expect(view.getByText("₹15.98")).toBeTruthy();
  });

  it("takes the coins and wallet off, and pays only the rest online", async () => {
    serve(null, {
      ...mockPreview,
      amount_paise: 35_893,
      coupon: { code: "SAVE100", discount_paise: 10_000 },
      coins: { ...mockPreview.coins, usable_coins: 100, saving_paise: 1_000, applied_coins: 100, discount_paise: 1_000 },
      wallet: { allowed: true, balance_paise: 5_000, applied_paise: 5_000 },
      to_pay_paise: 19_893,
    });
    const view = await render(<PayScreen groupId="group-1" />, { wrapper: QueryWrapper });

    expect(await view.findByText("₹198.93")).toBeTruthy();
    expect(view.getAllByText(/−₹100/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/−₹10(?!0)/).length).toBeGreaterThan(0);
    expect(view.getAllByText(/−₹50/).length).toBeGreaterThan(0);
  });

  it("confirms without a payment page when a coupon covers the bill", async () => {
    serve(null, { ...mockPreview, to_pay_paise: 0 });
    const view = await render(<PayScreen groupId="group-1" />, { wrapper: QueryWrapper });

    expect(await view.findByText("Confirm")).toBeTruthy();
  });

  it("offers another try after a failed payment, without claiming no money moved", async () => {
    serve({ ...mockAttempt, status: "FAILED" });
    const view = await render(<PayScreen groupId="group-1" />, { wrapper: QueryWrapper });

    expect(await view.findByText("Try payment again")).toBeTruthy();
    expect(view.queryByText(/not been charged/i)).toBeNull();
  });

  it("offers no Pay button while a payment is being confirmed", async () => {
    serve({ ...mockAttempt, status: "CAPTURED" });
    const view = await render(<PayScreen groupId="group-1" />, { wrapper: QueryWrapper });

    expect(await view.findByText("Confirming your payment…")).toBeTruthy();
    expect(view.queryByText("Continue to payment")).toBeNull();
  });
});

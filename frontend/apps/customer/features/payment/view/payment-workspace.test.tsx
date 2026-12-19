import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Schemas } from "@vsolve/api-client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { group, money, unit, unitLine } from "@/features/bookings/fixtures";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
const router = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
}));

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
}));

/** Razorpay Checkout itself; the screen's job is to hand the attempt to it. */
const checkout = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("../model/provider-handoff", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../model/provider-handoff")>()),
  handoffTarget: () => ({ providerOrderId: "order_1", publicKey: "rzp_test_key" }),
  openProviderCheckout: checkout.open,
}));

const { PaymentWorkspace } = await import("./payment-workspace");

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

function paymentAttempt(
  overrides: Partial<Schemas["PaymentAttempt"]> = {},
): Schemas["PaymentAttempt"] {
  return {
    id: "attempt-1",
    checkout_id: "checkout-1",
    booking_group_id: "group-1",
    quote_id: "quote-1",
    purpose: "BOOKING_GROUP",
    provider: "fake",
    provider_public_key: null,
    provider_order_id: "fake_order_attempt_1",
    status: "CREATED",
    reconciliation_state: "PENDING",
    failure_code: "",
    version: 1,
    amount: money(250000),
    wallet_reserved_paise: 0,
    coins_burned: 0,
    coupon_discount_paise: 0,
    coin_discount_paise: 0,
    razorpay_amount_paise: 250000,
    expires_at: null,
    allocations: [],
    created_at: "2026-08-04T11:55:00.000Z",
    updated_at: "2026-08-04T11:55:00.000Z",
    ...overrides,
  };
}

function preview(): Schemas["PaymentPreview"] {
  return {
    amount_paise: 250000,
    price_paise: 250000,
    taxes_and_fee_paise: 0,
    deposit_paise: 0,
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
    to_pay_paise: 250000,
  };
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  window.sessionStorage.clear();
  router.replace.mockReset();
  router.push.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const method of Object.values(client)) method.mockReset();
});

afterEach(() => {
  queryClient.clear();
});

describe("PaymentWorkspace payment", () => {
  it("starts the payment and opens Razorpay Checkout, never a hand capture", async () => {
    // Regression: a development "Mark as paid" captured the charge without any provider.
    checkout.open.mockResolvedValue("closed");
    const payableGroup = group({
      status: "PAYMENT_PENDING",
      recovery_action: "PAYMENT_REQUIRED",
      checkout_id: "checkout-1",
      checkout_version: 7,
      units: [unit({ status: "PAYMENT_PENDING" })],
    });
    const created = paymentAttempt();

    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/identity/session/" || path === "/api/v1/auth/session/") {
        return Promise.resolve(
          ok({
            user_id: "u1",
            full_name: "Test User",
            phone_number: "+919876543210",
            roles: ["customer"],
            user: {
              id: "u1",
              full_name: "Test User",
              phone_number: "+919876543210",
            },
            active_role: "customer",
          }),
        );
      }
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(payableGroup));
      if (path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(notFound());
      if (path === "/api/v1/payment-attempts/{attempt_id}/") return Promise.resolve(ok(created));
      return Promise.resolve(notFound());
    });
    client.POST.mockImplementation((path: string) => {
      if (path === "/api/v1/payment-attempts/") return Promise.resolve(ok(created, 202));
      if (path === "/api/v1/customer/payment-preview/") return Promise.resolve(ok(preview()));
      return Promise.resolve(notFound());
    });

    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    // Pay waits for the server's amount.
    await screen.findByText("To pay");
    const pay = screen.getByRole("button", { name: "Continue to payment" });
    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.click(pay);

    await waitFor(() => expect(checkout.open).toHaveBeenCalledTimes(1));
    const starts = client.POST.mock.calls.filter(([path]) => path === "/api/v1/payment-attempts/");
    expect(starts).toHaveLength(1);
    expect(starts[0]?.[1]).toEqual(
      expect.objectContaining({
        body: expect.objectContaining({
          checkout_id: "checkout-1",
          expected_checkout_version: 7,
          expected_to_pay_paise: 250000,
        }),
      }),
    );
  });

  it("names amount lines from the booking, not visit positions", async () => {
    const payableGroup = group({
      status: "PAYMENT_PENDING",
      recovery_action: "PAYMENT_REQUIRED",
      checkout_id: "checkout-1",
      checkout_version: 7,
      units: [
        unit({
          status: "PAYMENT_PENDING",
          lines: [
            unitLine({
              id: "line-service",
              position: 1,
              kind: "SERVICE",
              label: "Decorative Light Installation",
              amount: money(49900),
            }),
            unitLine({
              id: "line-minimum",
              position: 2,
              kind: "MINIMUM_VISIT_ADJUSTMENT",
              code: "minimum_visit_topup",
              label: "Minimum visit charge top-up",
              amount: money(0),
            }),
            unitLine({
              id: "line-fee",
              position: 3,
              kind: "PLATFORM_FEE_ALLOCATION",
              code: "platform_fee_allocation",
              label: "Allocated platform fee",
              amount: money(2900),
            }),
          ],
          total: money(52800),
        }),
      ],
    });
    const created = paymentAttempt({
      status: "CREATED",
      amount: money(52800),
      allocations: [
        {
          id: "alloc-service",
          fulfilment_unit_id: "fu-1",
          fulfilment_line_id: "line-service",
          position: 1,
          amount: money(49900),
          refunded: money(0),
        },
        {
          id: "alloc-minimum",
          fulfilment_unit_id: "fu-1",
          fulfilment_line_id: "line-minimum",
          position: 2,
          amount: money(0),
          refunded: money(0),
        },
        {
          id: "alloc-fee",
          fulfilment_unit_id: "fu-1",
          fulfilment_line_id: "line-fee",
          position: 3,
          amount: money(2900),
          refunded: money(0),
        },
      ],
    });

    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(payableGroup));
      if (path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(ok(created));
      return Promise.resolve(notFound());
    });

    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect(await screen.findByText("Pay for your booking")).toBeInTheDocument();
    expect(screen.getByText("Service")).toBeInTheDocument();
    // A minimum-visit top-up, not tax (it was mislabelled "Tax").
    expect(screen.getByText("Minimum visit charge")).toBeInTheDocument();
    expect(screen.queryByText("Tax")).not.toBeInTheDocument();
    expect(screen.getByText("Platform fee")).toBeInTheDocument();
    expect(screen.queryByText("Visit 2")).not.toBeInTheDocument();
    expect(screen.queryByText("Visit 3")).not.toBeInTheDocument();
    expect(screen.queryByText("Visit 4")).not.toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("says what the wallet covers and what is left to pay online", async () => {
    const payableGroup = group({
      status: "PAYMENT_PENDING",
      recovery_action: "PAYMENT_REQUIRED",
      checkout_id: "checkout-1",
      checkout_version: 7,
      units: [unit({ status: "PAYMENT_PENDING" })],
    });
    const split = paymentAttempt({ wallet_reserved_paise: 10000, razorpay_amount_paise: 240000 });
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(payableGroup));
      if (path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(ok(split));
      if (path === "/api/v1/payment-attempts/{attempt_id}/") return Promise.resolve(ok(split));
      return Promise.resolve(notFound());
    });

    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect((await screen.findByText("From your wallet")).nextElementSibling).toHaveTextContent("−₹100");
    expect(screen.getByText("Left to pay online").nextElementSibling).toHaveTextContent("₹2,400");
    expect(screen.queryByText("V Coins discount")).not.toBeInTheDocument();
  });

  it("shows V Coins as a way to pay, never as a discount", async () => {
    const payableGroup = group({
      status: "PAYMENT_PENDING",
      recovery_action: "PAYMENT_REQUIRED",
      checkout_id: "checkout-1",
      checkout_version: 7,
      units: [unit({ status: "PAYMENT_PENDING" })],
    });
    const split = paymentAttempt({ coin_discount_paise: 1000, razorpay_amount_paise: 31800 });
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(payableGroup));
      if (path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(ok(split));
      if (path === "/api/v1/payment-attempts/{attempt_id}/") return Promise.resolve(ok(split));
      return Promise.resolve(notFound());
    });

    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect((await screen.findByText("Paid with V Coins")).nextElementSibling).toHaveTextContent("₹10");
    expect(screen.getByText("Left to pay online").nextElementSibling).toHaveTextContent("₹318");
    expect(screen.queryByText(/V Coins discount/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Coin discount/i)).not.toBeInTheDocument();
  });

  it("returns to the booking page once payment is captured", async () => {
    const payableGroup = group({
      status: "PAYMENT_PENDING",
      recovery_action: "PAYMENT_REQUIRED",
      checkout_id: "checkout-1",
      checkout_version: 7,
      units: [unit({ status: "PAYMENT_PENDING" })],
    });
    const captured = paymentAttempt({
      status: "CAPTURED",
      reconciliation_state: "IN_SYNC",
    });

    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(payableGroup));
      if (path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(ok(captured));
      return Promise.resolve(notFound());
    });

    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/bookings/group-1"));
    expect(screen.queryByText("Your booking is paid for")).not.toBeInTheDocument();
    expect(screen.queryByText("Pay for your booking")).not.toBeInTheDocument();
  });
});

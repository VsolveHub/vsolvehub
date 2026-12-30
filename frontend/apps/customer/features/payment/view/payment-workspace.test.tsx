import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Schemas } from "@vsolve/api-client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { group, money, unit } from "@/features/bookings/fixtures";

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

  const payable = group({
    status: "PAYMENT_PENDING",
    recovery_action: "PAYMENT_REQUIRED",
    checkout_id: "checkout-1",
    checkout_version: 7,
    units: [unit({ status: "PAYMENT_PENDING" })],
  });

  function serve(
    attempt: Schemas["PaymentAttempt"] | null,
    price: Schemas["PaymentPreview"] = preview(),
    booking: Schemas["BookingGroup"] = payable,
  ) {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(booking));
      if (attempt !== null && path === "/api/v1/checkouts/{checkout_id}/payment/") return Promise.resolve(ok(attempt));
      if (attempt !== null && path === "/api/v1/payment-attempts/{attempt_id}/") return Promise.resolve(ok(attempt));
      return Promise.resolve(notFound());
    });
    client.POST.mockImplementation((path: string) =>
      Promise.resolve(path === "/api/v1/customer/payment-preview/" ? ok(price) : notFound()),
    );
  }

  it("lists the server's bill lines and asks for the amount after the coupon", async () => {
    serve(null, {
      ...preview(),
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

    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect((await screen.findByText("To pay")).nextElementSibling).toHaveTextContent("₹258.93");
    expect(screen.getByText("Service").nextElementSibling).toHaveTextContent("₹299");
    expect(screen.getByText("GST on the service").nextElementSibling).toHaveTextContent("₹14.95");
    expect(screen.getByText("GST on platform services").nextElementSibling).toHaveTextContent("₹15.98");
    expect(screen.queryByText("Tax")).not.toBeInTheDocument();
  });

  it("takes the coins and wallet off, and pays only the rest online", async () => {
    serve(null, {
      ...preview(),
      amount_paise: 35_893,
      coupon: { code: "SAVE100", discount_paise: 10_000 },
      coins: { ...preview().coins, usable_coins: 100, saving_paise: 1_000, applied_coins: 100, discount_paise: 1_000 },
      wallet: { allowed: true, balance_paise: 5_000, applied_paise: 5_000 },
      to_pay_paise: 19_893,
    });
    const { container } = render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect((await screen.findByText("To pay")).nextElementSibling).toHaveTextContent("₹198.93");
    expect(container).toHaveTextContent("₹100");
    expect(container).toHaveTextContent("Use 100 · save ₹10");
    expect(container).toHaveTextContent("Available ₹50");
  });

  it("confirms without a payment page when a coupon covers the bill", async () => {
    serve(null, { ...preview(), to_pay_paise: 0 });
    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect(await screen.findByRole("button", { name: "Confirm" })).toBeInTheDocument();
  });

  it("offers another try after a failed payment, without claiming no money moved", async () => {
    serve(paymentAttempt({ status: "FAILED" }));
    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect(await screen.findByRole("button", { name: "Try payment again" })).toBeInTheDocument();
    expect(
      screen.getByText("That payment did not go through. If money left your account, it will be returned to you."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/not been charged/i)).not.toBeInTheDocument();
  });

  it("offers no Pay button while a payment is being confirmed", async () => {
    serve(paymentAttempt({ status: "CAPTURED", reconciliation_state: "IN_SYNC" }));
    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    expect(await screen.findByText("Confirming your payment…")).toBeInTheDocument();
    expect(screen.getByText(/Do not pay again/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /payment/ })).not.toBeInTheDocument();
  });

  it("returns to the booking page once the booking is paid", async () => {
    serve(null, preview(), { ...payable, status: "BOOKED", recovery_action: "NONE", order_id: "order-1" });
    render(<PaymentWorkspace groupId="group-1" />, { wrapper });

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/bookings/group-1"));
    expect(screen.queryByText("Pay for your booking")).not.toBeInTheDocument();
  });
});

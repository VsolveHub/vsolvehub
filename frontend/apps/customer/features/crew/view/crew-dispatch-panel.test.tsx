import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Schemas } from "@vsolve/api-client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paymentSummary } from "@/features/bookings/fixtures";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

/** Razorpay Checkout handoff; the panel's job is to hand the attempt to it. */
const handoff = vi.hoisted(() => ({ complete: vi.fn() }));
vi.mock("@/features/payment/standalone-handoff", () => ({
  completeOrOpenCheckout: handoff.complete,
}));

const { CrewDispatchPanel } = await import("./crew-dispatch-panel");

function ok<T>(data: T, status = 200) {
  return { data, error: undefined, response: new Response(null, { status }) };
}

function booking(): Schemas["RateCardBooking"] {
  return {
    id: "booking-1",
    status: "OFFER_HELD",
    headcount: 3,
    days: 1,
    day_rate_paise: 90_000,
    total_customer_paise: 270_000,
    lead_receipt_paise: 255_000,
    lead_day_receipt_paise: 255_000,
    booking_fee_paise: 15_000,
    standard_day_hours: 8,
    overtime_hourly_paise: 15_000,
    add_on_rates: {},
    inclusions: [],
    wave: 1,
    hold_expires_at: "2099-01-01T00:00:00.000Z",
    fallback_reason_code: "",
    fell_back_at: null,
    confirmed_at: null,
    created_at: "2026-09-02T06:00:00.000Z",
  };
}

function fee(
  status: Schemas["BookingFee"]["status"],
  overrides: Partial<Schemas["BookingFee"]> = {},
): Schemas["BookingFee"] {
  return {
    id: "fee-1",
    status,
    amount_paise: 15_000,
    travel_compensation_paise: 0,
    platform_share_paise: 0,
    receipt_series: "",
    receipt_sequence: null,
    settlement_reason_code: "",
    failure_code: "",
    payment_attempt_id: null,
    activated_at: null,
    earned_at: null,
    settled_at: null,
    ...overrides,
  };
}

function state(
  overrides: Partial<Schemas["RateCardState"]> = {},
): Schemas["RateCardState"] {
  return {
    preview: {
      is_available: true,
      rate_card_id: "card-1",
      headcount: 3,
      days: 1,
      day_rate_paise: 90_000,
      total_customer_paise: 270_000,
      lead_receipt_paise: 255_000,
      lead_day_receipt_paise: 255_000,
      booking_fee_paise: 15_000,
      standard_day_hours: 8,
      overtime_hourly_paise: 15_000,
      add_on_rates: {},
      inclusions: [],
      unavailable_code: null,
      unavailable_reason: null,
      server_now: "2026-09-02T06:00:00.000Z",
    },
    booking: booking(),
    booking_fee: fee("OFFER_ACCEPTED"),
    payment_summary: paymentSummary(),
    cascade: null,
    checkout_available: true,
    confirmed_partner_id: null,
    confirmed_partner_name: null,
    engagement_id: null,
    server_now: "2026-09-02T06:00:00.000Z",
    ...overrides,
  };
}

const checkout: Schemas["AccessCheckout"] = {
  payment_attempt_id: "attempt-new",
  amount_paise: 15_000,
  coupon_discount_paise: 0,
  coin_discount_paise: 0,
  razorpay_amount_paise: 15_000,
  currency: "INR",
  provider: "fake",
  provider_order_id: "fake_order_attempt_new",
  status: "CREATED",
  expires_at: null,
  server_now: "2026-09-02T06:00:00.000Z",
};

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function renderPanel() {
  return render(
    <CrewDispatchPanel requirementId="req-1" />,
    { wrapper },
  );
}

function preview(): Schemas["PaymentPreview"] {
  return {
    amount_paise: 15000,
    price_paise: 15000,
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
    wallet: { allowed: false, balance_paise: 0, applied_paise: 0 },
    to_pay_paise: 15000,
  };
}

const PREVIEW_PATH = "/api/v1/customer/payment-preview/";

beforeEach(() => {
  handoff.complete.mockReset();
  handoff.complete.mockResolvedValue({ mode: "checkout", attempt: {} });
  window.sessionStorage.clear();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const method of Object.values(client)) method.mockReset();
});

afterEach(() => {
  queryClient.clear();
});

describe("request-detail crew payment", () => {
  it("starts checkout and opens Razorpay in one click", async () => {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/payment-attempts/{attempt_id}/") {
        return Promise.resolve(
          ok({
            id: "attempt-new",
            status: "CREATED",
            provider: "fake",
          }),
        );
      }
      return Promise.resolve(ok(state()));
    });
    client.POST.mockImplementation((path: string) => {
      if (path === "/api/v1/requirements/{requirement_id}/booking-fee/checkout/") {
        return Promise.resolve(ok(checkout, 201));
      }
      return Promise.resolve(ok(path === PREVIEW_PATH ? preview() : {}));
    });
    renderPanel();

    const confirm = await screen.findByRole("button", { name: "Pay ₹150 & confirm" });
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(confirm.closest("a")).toBeNull();
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(handoff.complete).toHaveBeenCalledWith("attempt-new", expect.anything()),
    );
  });

  it("reopens Razorpay for an already-pending fee instead of marking it paid", async () => {
    client.GET.mockResolvedValue(
      ok(
        state({
          booking_fee: fee("PENDING", {
            payment_attempt_id: "attempt-existing",
          }),
          checkout_available: false,
        }),
      ),
    );
    client.POST.mockImplementation((path: string) =>
      Promise.resolve(ok(path === PREVIEW_PATH ? preview() : {})),
    );
    renderPanel();

    expect(screen.queryByRole("button", { name: "Mark as paid" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Continue payment" }));

    await waitFor(() =>
      expect(handoff.complete).toHaveBeenCalledWith("attempt-existing", expect.anything()),
    );
    expect(client.POST).not.toHaveBeenCalledWith(
      "/api/v1/requirements/{requirement_id}/booking-fee/checkout/",
      expect.anything(),
    );
  });

  it("offers a retry after failure and opens Razorpay for the replacement attempt", async () => {
    const failedState = state({
      booking_fee: fee("FAILED", {
        payment_attempt_id: "attempt-failed",
        failure_code: "payment_failed",
      }),
    });
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/payment-attempts/{attempt_id}/") {
        return Promise.resolve(
          ok({
            id: "attempt-new",
            status: "CREATED",
            provider: "fake",
          }),
        );
      }
      return Promise.resolve(ok(failedState));
    });
    client.POST.mockImplementation((path: string) => {
      if (path === "/api/v1/requirements/{requirement_id}/booking-fee/checkout/") {
        return Promise.resolve(ok(checkout, 201));
      }
      return Promise.resolve(ok(path === PREVIEW_PATH ? preview() : {}));
    });
    renderPanel();

    const retry = await screen.findByRole("button", { name: "Try again — Pay ₹150 & confirm" });
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);

    await waitFor(() =>
      expect(handoff.complete).toHaveBeenCalledWith("attempt-new", expect.anything()),
    );
  });

  it("drops the offer and the Pay button once the hold has run out", async () => {
    const lapsed = state({
      booking: { ...booking(), hold_expires_at: "2020-01-01T00:00:00.000Z" },
    });
    client.GET.mockResolvedValue(ok(lapsed));
    renderPanel();

    expect(await screen.findByText("Nobody is holding this job any more")).toBeInTheDocument();
    expect(screen.queryByText("A supervisor accepted")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /& confirm/ })).not.toBeInTheDocument();
  });
});

describe("nobody accepted", () => {
  // Owner, 1 Dec 2026: "Get quotes instead" led nowhere for a crew — partners have
  // no crew quote form — so the way out is a person, told which request it is.
  it("offers Talk to us with the request reference, and no quotes", async () => {
    client.GET.mockResolvedValue(
      ok(
        state({
          booking: { ...booking(), status: "EXHAUSTED", hold_expires_at: null },
          booking_fee: null,
          checkout_available: false,
        }),
      ),
    );
    render(<CrewDispatchPanel requirementId="req-1" serviceName="Car drivers" />, { wrapper });

    const talk = await screen.findByRole("link", { name: "Talk to us" });
    expect(talk.getAttribute("href")).toContain("https://wa.me/");
    expect(decodeURIComponent(talk.getAttribute("href") ?? "")).toContain("Car drivers (req-1)");
    expect(screen.getByRole("button", { name: "Search wider (same rate)" })).toBeInTheDocument();
    expect(screen.queryByText(/quotes instead/i)).not.toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });
});

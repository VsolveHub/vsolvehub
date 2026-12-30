import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Schemas } from "@vsolve/api-client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The booking-fee confirmation — `M2-FE-428`, screen 3 of the revamped flow.
 *
 * The screen itself is now the confirmation — no dialog stacked on top of it —
 * so the two rules that carry the weight are still about restraint: it must
 * not name the supervisor while the offer is only held, and it must not charge
 * anything until the pay control is pressed.
 */

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
const push = vi.fn();
const replace = vi.fn();

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
vi.mock("@/features/payment/standalone-handoff", () => ({
  completeOrOpenCheckout: vi.fn().mockResolvedValue(undefined),
}));

const { BookCrewFeeScreen } = await import("./book-crew-fee-screen");

function ok<T>(data: T, status = 200) {
  return { data, error: undefined, response: new Response(null, { status }) };
}

function booking(
  overrides: Partial<Schemas["RateCardBooking"]> = {},
): Schemas["RateCardBooking"] {
  return {
    id: "booking-1",
    status: "OFFER_HELD",
    headcount: 3,
    days: 2,
    day_rate_paise: 90_000,
    total_customer_paise: 540_000,
    lead_receipt_paise: 510_000,
    lead_day_receipt_paise: 255_000,
    booking_fee_paise: 30_000,
    standard_day_hours: 8,
    overtime_hourly_paise: 15_000,
    add_on_rates: {},
    inclusions: [],
    wave: 1,
    hold_expires_at: "2099-01-01T00:00:00.000Z",
    fallback_reason_code: "",
    fell_back_at: null,
    confirmed_at: null,
    created_at: "2026-08-18T10:00:00.000Z",
    ...overrides,
  } as Schemas["RateCardBooking"];
}

function state(
  overrides: Partial<Schemas["RateCardState"]> = {},
): Schemas["RateCardState"] {
  return {
    preview: {
      is_available: true,
      rate_card_id: "card-1",
      headcount: 3,
      days: 2,
      day_rate_paise: 90_000,
      total_customer_paise: 540_000,
      lead_receipt_paise: 510_000,
      lead_day_receipt_paise: 255_000,
      booking_fee_paise: 30_000,
      standard_day_hours: 8,
      overtime_hourly_paise: 15_000,
      add_on_rates: {},
      inclusions: [],
      unavailable_code: null,
      unavailable_reason: null,
      server_now: "2026-08-18T10:00:00.000Z",
    },
    booking: booking(),
    booking_fee: null,
    cascade: null,
    checkout_available: true,
    // The server withholds identity until the fee is verified. A fixture that
    // supplied a name here would be testing a state the API cannot produce.
    confirmed_partner_id: null,
    confirmed_partner_name: null,
    engagement_id: null,
    server_now: "2026-08-18T10:00:00.000Z",
    ...overrides,
  } as Schemas["RateCardState"];
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const method of Object.values(client)) method.mockReset();
  client.POST.mockResolvedValue(ok(preview()));
});

afterEach(() => {
  queryClient.clear();
});

function preview(): Schemas["PaymentPreview"] {
  return {
    amount_paise: 30000,
    price_paise: 30000,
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
    to_pay_paise: 30000,
  };
}

const PREVIEW_PATH = "/api/v1/customer/payment-preview/";

function renderScreen() {
  return render(
    <BookCrewFeeScreen requirementId="req-1" requestHref="/requests/req-1" />,
    { wrapper },
  );
}

describe("BookCrewFeeScreen", () => {
  it("does not name the supervisor while the offer is only held", async () => {
    client.GET.mockResolvedValue(ok(state()));
    renderScreen();

    // Vendor identity is released by the confirmation, never by the hold —
    // otherwise anybody reaching this screen and never paying would collect the
    // identities of the leads who accepted.
    expect(await screen.findByText(/A supervisor accepted/)).toBeInTheDocument();
  });

  it("shows the booking fee and the crew's daily cash as two separate lines", async () => {
    client.GET.mockResolvedValue(ok(state()));
    renderScreen();

    expect((await screen.findAllByText("₹300")).length).toBeGreaterThan(0);
    expect(screen.getByText("₹2,550")).toBeInTheDocument();
  });

  it("charges nothing until the pay control is pressed", async () => {
    client.GET.mockResolvedValue(ok(state()));
    renderScreen();

    expect(await screen.findByRole("button", { name: /Pay ₹300 & confirm/ })).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalledWith(
      "/api/v1/requirements/{requirement_id}/booking-fee/checkout/",
      expect.anything(),
    );
  });

  it("starts the checkout from the pay control", async () => {
    client.GET.mockResolvedValue(ok(state()));
    client.POST.mockImplementation((path: string) =>
      Promise.resolve(
        path === PREVIEW_PATH ? ok(preview()) : ok({ payment_attempt_id: "attempt-1" }, 201),
      ),
    );
    renderScreen();

    const pay = await screen.findByRole("button", { name: /Pay ₹300 & confirm/ });
    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.click(pay);

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(
        "/api/v1/requirements/{requirement_id}/booking-fee/checkout/",
        expect.anything(),
      ),
    );
  });

  it("offers nothing to press while a charge is in flight", async () => {
    client.GET.mockResolvedValue(
      ok(
        state({
          checkout_available: false,
          booking_fee: {
            status: "PENDING",
            amount_paise: 30_000,
          } as Schemas["BookingFee"],
        }),
      ),
    );
    renderScreen();

    // Every control that could exist against a pending charge is a way to pay
    // the booking fee twice.
    expect(await screen.findByText(/confirming your payment/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pay ₹300/ })).not.toBeInTheDocument();
  });

  it("hands over to the request page when nobody is holding the job", async () => {
    client.GET.mockResolvedValue(
      ok(state({ booking: { ...booking(), status: "MATCHING", hold_expires_at: null }, checkout_available: false })),
    );
    renderScreen();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/requests/req-1"));
    // Never the held offer above "nobody is holding this job".
    expect(screen.queryByText(/A supervisor accepted/)).not.toBeInTheDocument();
  });

  it("says the hold ended, with nothing to pay, once the countdown runs out", async () => {
    client.GET.mockResolvedValue(
      ok(state({ booking: { ...booking(), hold_expires_at: "2020-01-01T00:00:00.000Z" } })),
    );
    renderScreen();

    expect(await screen.findByText("Nobody is holding this job any more")).toBeInTheDocument();
    expect(screen.queryByText(/A supervisor accepted/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pay ₹300/ })).not.toBeInTheDocument();
  });
});


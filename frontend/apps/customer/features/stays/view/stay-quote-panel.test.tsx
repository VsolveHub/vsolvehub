import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { StayProperty } from "../model";
import { ToastProvider } from "@vsolve/ui";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StayQuotePanel } from "./stay-quote-panel";

const client = {
  GET: vi.fn(),
  POST: vi.fn(),
  PATCH: vi.fn(),
  PUT: vi.fn(),
  DELETE: vi.fn(),
};
const push = vi.fn();

/** Signed in unless a test says otherwise. */
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/features/session/queries", () => ({
  useCustomerSession: () => ({
    isResolving: false,
    isAuthenticated: session.signedIn,
    isAnonymous: !session.signedIn,
    isUnavailable: false,
    refetch: () => {},
  }),
}));

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push, replace: vi.fn() }),
}));

function ok<T>(data: T, status = 200) {
  return { data, error: undefined, response: new Response(null, { status }) };
}

function refusal(code: string, message = "Refusal message", status = 400) {
  return {
    data: undefined,
    error: { error: { code, message, details: null, retryable: false, request_id: "req-1" } },
    response: new Response(null, { status }),
  };
}

function mockProperty(overrides: Partial<StayProperty> = {}): StayProperty {
  return {
    id: "prop-1",
    is_featured: false,
    slug: "demo-pg",
    title: "Green Villa PG",
    variant: "variant-1",
    description: "Cozy rooms with all amenities.",
    host_id: "host-1",
    partner_id: "partner-1",
    host_name: "Ramesh Rao",
    host_phone: "+919876500003",
    location_text: "Gachibowli, Hyderabad",
    min_stay_nights: 1,
    booking_mode: "ENQUIRY",
    booking_enabled: false,
    starting_price: null,
    custom_amenities: [],
    visit_slots: [],
    price_period: "MONTH",
    room_style: "SHARED",
    amenities: [],
    highlights: [],
    can_review: false,
    review_opens_on: null,
    review_count: 0,
    average_rating: null,
    visits_offered: false,
    area_latitude: null,
    area_longitude: null,
    public_state: "PUBLISHED",
    media: [],
    reviews: [],
    created_at: "2026-08-01T10:00:00Z",
    structured_fields: {},
    units: [
      {
        id: "unit-1",
        name: "Double sharing",
        sharing_count: 2,
        max_guests: 2,
        nightly_rate_paise: 900_000,
        prices: [{ period: overrides.price_period === "NIGHT" ? "NIGHT" : "MONTH", amount_paise: 900_000 }],
        price_basis: "PER_BED",
        deposit_paise: null,
        custom_features: [],
        is_active: true,
        media: [],
        looks: [],
      },
    ],
    ...overrides,
  };
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const method of Object.values(client)) method.mockReset();
  push.mockReset();
  session.signedIn = true;
});

afterEach(() => {
  queryClient.clear();
});

describe("StayQuotePanel", () => {
  it("asks a monthly stay in months and shows the rent estimate", async () => {
    client.GET.mockResolvedValue(
      ok({ nightly_rate_paise: 900_000, total_quote_paise: 900_000, stay_length: 1 }),
    );

    render(<StayQuotePanel property={mockProperty()} />, { wrapper });

    expect(screen.getByText("Move-in date")).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "For how many months" })).toHaveValue(1);
    expect(screen.queryByRole("combobox", { name: "For how many months" })).not.toBeInTheDocument();
    expect(await screen.findByText("about ₹9,000")).toBeInTheDocument();
  });

  it("asks a nightly stay in nights", () => {
    client.GET.mockResolvedValue(ok({ nightly_rate_paise: 250_000, total_quote_paise: 250_000 }));

    render(<StayQuotePanel property={mockProperty({ price_period: "NIGHT" })} />, { wrapper });

    expect(screen.getByText("Check-in date")).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "For how many nights" })).toBeInTheDocument();
  });

  it("tells the guest their number goes to the host and nothing is paid", () => {
    client.GET.mockResolvedValue(ok({ nightly_rate_paise: 900_000, total_quote_paise: 900_000 }));

    render(<StayQuotePanel property={mockProperty()} />, { wrapper });

    expect(
      screen.getByText(/Your name and phone go to the owner/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /pay/i })).not.toBeInTheDocument();
  });

  it("sends the length, not a check-out date", async () => {
    client.GET.mockResolvedValue(ok({ nightly_rate_paise: 900_000, total_quote_paise: 900_000 }));
    client.POST.mockResolvedValue(ok({ id: "enq-1" }, 201));

    render(<StayQuotePanel property={mockProperty()} />, { wrapper });
    const send = await screen.findByRole("button", { name: /Send enquiry/i });
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);

    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    const body = client.POST.mock.calls[0]![1].body;
    expect(body).toMatchObject({ property_id: "prop-1", unit_id: "unit-1", stay_length: 1, price_period: "MONTH", adults: 1, children: 0 });
    expect(body).not.toHaveProperty("check_out");
    expect(await screen.findByText("Enquiry sent")).toBeInTheDocument();
    expect(screen.getByText("Never pay before you see the room.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My stays" })).toHaveAttribute("href", "/stays/mine");
  });

  it("explains a minimum stay in the property's unit", async () => {
    client.GET.mockResolvedValue(refusal("min_stay_not_met"));

    render(<StayQuotePanel property={mockProperty({ min_stay_nights: 3 })} />, { wrapper });

    expect(await screen.findByText("Minimum stay is 3 months.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send enquiry/i })).toBeDisabled();
  });

  it("shows a signed-out guest the estimate and a sign-in card instead of Send", async () => {
    session.signedIn = false;
    client.GET.mockResolvedValue(ok({ nightly_rate_paise: 50000, total_quote_paise: 150000 }));

    render(<StayQuotePanel property={mockProperty()} />, { wrapper });

    expect(screen.queryByRole("button", { name: /Send enquiry/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in to send an enquiry" })).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("says the session ended instead of the raw 401 message", async () => {
    client.GET.mockResolvedValue(ok({ nightly_rate_paise: 50000, total_quote_paise: 150000 }));
    client.POST.mockResolvedValue(
      refusal("not_authenticated", "Authentication credentials were not provided.", 401),
    );

    render(<StayQuotePanel property={mockProperty()} />, { wrapper });
    const send = await screen.findByRole("button", { name: /Send enquiry/i });
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);

    expect(
      await screen.findByRole("heading", { name: "Your session ended. Sign in again" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Authentication credentials/)).not.toBeInTheDocument();
  });

  it("only offers the room type's periods and shows the server's price for all guests", async () => {
    client.GET.mockImplementation((_path, options) => {
      const query = options.params.query;
      const rate = query.price_period === "WEEK" ? 450_000 : 100_000;
      return Promise.resolve(ok({ nightly_rate_paise: rate, total_quote_paise: rate * query.length * query.guest_count }));
    });
    const property = mockProperty({
      units: [{ ...mockProperty().units[0]!, prices: [{ period: "HOUR", amount_paise: 100_000 }, { period: "WEEK", amount_paise: 450_000 }] }],
      // A legacy enabled policy must never render the payment panel.
      structured_fields: { stay_platform: { enabled: true } },
    });
    render(<StayQuotePanel property={property} />, { wrapper });
    const periods = screen.getByRole("combobox", { name: "Price period" });
    expect(periods.querySelectorAll("option")).toHaveLength(2);
    expect(screen.queryByText(/Razorpay|Test booking/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Increase adults" }));
    expect(await screen.findByText(/₹2,000/)).toBeInTheDocument();
    fireEvent.change(periods, { target: { value: "WEEK" } });
    expect(await screen.findByText(/₹9,000/)).toBeInTheDocument();
    await waitFor(() => expect(client.GET).toHaveBeenLastCalledWith("/api/v1/stays/quote", expect.objectContaining({ params: { query: expect.objectContaining({ price_period: "WEEK", guest_count: 2 }) } })));
  });

  it("retains the form while a signed-out guest signs in", async () => {
    session.signedIn = false;
    client.GET.mockResolvedValue(ok({ nightly_rate_paise: 900_000, total_quote_paise: 1_800_000 }));
    client.POST.mockResolvedValue(ok({ id: "enq-1", property_slug: "demo-pg" }, 201));
    const property = mockProperty();
    const { rerender } = render(<StayQuotePanel property={property} />, { wrapper });
    fireEvent.change(screen.getByRole("spinbutton", { name: "For how many months" }), { target: { value: "2" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Message to the host (optional)" }), { target: { value: "Can visit on Sunday" } });
    session.signedIn = true;
    rerender(<StayQuotePanel property={property} />);
    const send = await screen.findByRole("button", { name: /Send enquiry/i });
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(client.POST).toHaveBeenCalledWith("/api/v1/stays/enquire", expect.objectContaining({ body: expect.objectContaining({ stay_length: 2, message: "Can visit on Sunday" }) })));
  });
});

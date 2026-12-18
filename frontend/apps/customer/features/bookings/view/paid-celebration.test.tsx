import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { group, money, unit } from "../fixtures";
import { markPayStarted, readPaidCelebrated, readPayStarted } from "../model/celebrations";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.stubEnv("NEXT_PUBLIC_WHATSAPP_UPDATES_ENABLED", "true");

const { PaidCelebration } = await import("./paid-celebration");

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

const ROHITH = { display_name: "Rohith", headline: "", experience_band: "", experience_years: 1 };

function paidGroup(units = [unit({ status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-1", professional: ROHITH })]) {
  return group({ id: "g-1", status: "BOOKED", order_id: "order-1", units });
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function preferences(isEnabled: boolean | null) {
  client.GET.mockResolvedValue(
    ok(isEnabled === null ? [] : [{ channel: "WHATSAPP", purpose: "whatsapp-updates", is_enabled: isEnabled }]),
  );
}

function reduceMotion(on: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches: on }) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const method of Object.values(client)) method.mockReset();
  preferences(null);
  reduceMotion(false);
});

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  queryClient.clear();
});

describe("PaidCelebration", () => {
  it("says the booking is confirmed with the total, the visit and the professional, once", async () => {
    markPayStarted("g-1");
    render(<PaidCelebration group={paidGroup()} />, { wrapper });

    expect(await screen.findByRole("heading", { name: "Booking confirmed" })).toBeInTheDocument();
    expect(screen.getByText(/^Total/)).toHaveTextContent("Total ₹317.42");
    expect(screen.queryByText(/paid ₹/i)).not.toBeInTheDocument();
    expect(screen.getByText("Fan installation")).toBeInTheDocument();
    expect(screen.getByText(/4 Aug · .* – /)).toBeInTheDocument();
    expect(screen.getByText("With Rohith")).toBeInTheDocument();
    expect(screen.getByText("Your start code shows here when Rohith arrives.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View my booking" })).toBeInTheDocument();
    // Remembered as shown, and the session flag it answered is gone.
    expect(readPaidCelebrated("g-1")).toBe(true);
    expect(readPayStarted("g-1")).toBe(false);
  });

  it("names the visit count and first date for several visits, and no single name", async () => {
    markPayStarted("g-1");
    const units = [
      unit({ id: "u-1", status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-1", professional: ROHITH, total: money(10000) }),
      unit({ id: "u-2", status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-2", starts_at: "2026-08-06T10:00:00Z", total: money(5000) }),
    ];
    render(<PaidCelebration group={paidGroup(units)} />, { wrapper });

    expect(await screen.findByText("2 visits booked")).toBeInTheDocument();
    expect(screen.getByText(/^Total/)).toHaveTextContent("Total ₹150");
    expect(screen.getByText(/First visit .*4 Aug/)).toBeInTheDocument();
    expect(screen.queryByText(/Rohith/)).not.toBeInTheDocument();
    expect(screen.getByText("Your start code shows here when your professional arrives.")).toBeInTheDocument();
  });

  it("shows a still tick when reduce motion is on", async () => {
    markPayStarted("g-1");
    reduceMotion(true);
    render(<PaidCelebration group={paidGroup()} />, { wrapper });

    expect(await screen.findByTestId("paid-tick-static")).toBeInTheDocument();
  });

  it("stays hidden for a booking this device did not just pay for", () => {
    render(<PaidCelebration group={paidGroup()} />, { wrapper });

    expect(screen.queryByText("Booking confirmed")).not.toBeInTheDocument();
  });

  it("offers WhatsApp updates only to a customer who has not turned them on", async () => {
    markPayStarted("g-1");
    preferences(false);
    const first = render(<PaidCelebration group={paidGroup()} />, { wrapper });

    expect(await screen.findByRole("switch")).toBeInTheDocument();
    first.unmount();

    window.localStorage.clear();
    queryClient.clear();
    markPayStarted("g-1");
    preferences(true);
    render(<PaidCelebration group={paidGroup()} />, { wrapper });

    await screen.findByText("Booking confirmed");
    await waitFor(() => expect(client.GET).toHaveBeenCalled());
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});

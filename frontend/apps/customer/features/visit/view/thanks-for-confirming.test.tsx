import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Visit } from "../queries";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { ThanksForConfirming } = await import("./thanks-for-confirming");
const { visitQuery } = await import("../queries");

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

let bookingSeq = 0;
let bookingId = "";

function completed(coinsReward: Visit["coins_reward"]): Visit {
  return {
    id: bookingId,
    status: "COMPLETED",
    version: 5,
    server_now: "2026-12-07T10:00:00Z",
    partner_display_name: "Rohith",
    coins_reward: coinsReward,
    completion: { response: { responded_at: "2026-12-07T09:59:00Z" } },
  } as Visit;
}

// Worth comes from the server with the coins: 50 coins at its coin value.
const READY = { coins: 50, status: "READY", usable_from: null, worth_paise: 500 } as const;

/** The visit read answers `answers` in turn, then the last one for ever. */
function serveVisit(...answers: Visit["coins_reward"][]) {
  let call = 0;
  client.GET.mockImplementation((path: string) => {
    if (path === "/api/v1/bookings/{booking_id}/") {
      const answer = answers[Math.min(call, answers.length - 1)] ?? null;
      call += 1;
      return Promise.resolve(ok(completed(answer)));
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

function visitReads(): number {
  return client.GET.mock.calls.filter(([path]) => path === "/api/v1/bookings/{booking_id}/").length;
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function open() {
  return render(<ThanksForConfirming bookingId={bookingId} name="Rohith" onClose={() => {}} />, { wrapper });
}

beforeEach(() => {
  bookingSeq += 1;
  bookingId = `b-thanks-${bookingSeq}`;
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.GET.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ThanksForConfirming", () => {
  it("opens straight on V Coins earned when the confirm already carried them, then Continue", () => {
    // The confirm's answer is put in the cache before the sheet opens.
    serveVisit(READY);
    queryClient.setQueryData(visitQuery(bookingId).queryKey, completed(READY));
    open();

    expect(screen.getByRole("heading", { name: "V Coins earned" })).toBeInTheDocument();
    expect(screen.queryByText("Thanks for confirming")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
  });

  it("thanks the customer and says nothing about coins while there are none", async () => {
    serveVisit(null);
    open();

    expect(await screen.findByRole("heading", { name: "Thanks for confirming" })).toBeInTheDocument();
    expect(screen.getByText("Your visit with Rohith is done.")).toBeInTheDocument();
    await waitFor(() => expect(visitReads()).toBe(1));
    expect(screen.queryByText(/coins/i)).not.toBeInTheDocument();
  });

  it("re-reads every 3 s, turns into V Coins earned when they arrive, then stops", async () => {
    vi.useFakeTimers();
    serveVisit(null, null, READY);
    open();

    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(visitReads()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(visitReads()).toBe(2);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(visitReads()).toBe(3);
    // React Query hands the answer to the screen on a 0 ms timer.
    await act(() => vi.advanceTimersByTimeAsync(10));

    expect(screen.getByRole("heading", { name: "V Coins earned" })).toBeInTheDocument();
    expect(screen.getByText("Ready to use on your next booking")).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(visitReads()).toBe(3);
  });

  it("gives up after 45 s with no coins, and never mentions them", async () => {
    vi.useFakeTimers();
    serveVisit(null);
    open();

    await act(() => vi.advanceTimersByTimeAsync(46_000));
    const reads = visitReads();
    // The first read, then one every 3 s up to 45 s.
    expect(reads).toBe(16);

    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(visitReads()).toBe(reads);
    expect(screen.queryByText(/coins/i)).not.toBeInTheDocument();
  });

  it("counts up to the coins earned and says what they are worth", async () => {
    serveVisit(READY);
    open();

    await waitFor(() => expect(screen.getByTestId("coins-count")).toHaveTextContent("+50"), { timeout: 3_000 });
    expect(await screen.findByText("Worth up to ₹5 on a booking")).toBeInTheDocument();
  });

  it("with reduced motion: no burst, the number at once", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query }));
    serveVisit(READY);
    open();

    expect(await screen.findByTestId("coin-burst-static", {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(screen.getByTestId("coins-count")).toHaveTextContent("+50");
  });
});

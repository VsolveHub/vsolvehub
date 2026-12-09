// Ported from frontend/apps/customer/features/visit/view/thanks-for-confirming.test.tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AccessibilityInfo } from "react-native";

import { readCoinsCelebrated } from "@/features/account/model/coins-celebration";

import { type Visit, visitQuery } from "../queries";
import { ThanksForConfirming } from "./thanks-for-confirming";

jest.mock("lottie-react-native", () => () => null);

const mockClient = { GET: jest.fn(), POST: jest.fn() };

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => mockClient }));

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
  mockClient.GET.mockImplementation((path: string) => {
    if (path === "/api/v1/bookings/{booking_id}/") {
      const answer = answers[Math.min(call, answers.length - 1)] ?? null;
      call += 1;
      return Promise.resolve(ok(completed(answer)));
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

function visitReads(): number {
  return mockClient.GET.mock.calls.filter(([path]) => path === "/api/v1/bookings/{booking_id}/").length;
}

let queryClient: QueryClient;
let reduceMotion = false;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function open() {
  return render(<ThanksForConfirming bookingId={bookingId} name="Rohith" onClose={() => {}} />, { wrapper });
}

beforeEach(() => {
  bookingSeq += 1;
  bookingId = `b-thanks-${bookingSeq}`;
  reduceMotion = false;
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockClient.GET.mockReset();
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockImplementation(async () => reduceMotion);
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
});

afterEach(async () => {
  jest.useRealTimers();
  queryClient.clear();
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

describe("ThanksForConfirming", () => {
  it("opens straight on V Coins earned when the confirm already carried them, then Continue", async () => {
    // The confirm's answer is put in the cache before the sheet opens.
    serveVisit(READY);
    queryClient.setQueryData(visitQuery(bookingId).queryKey, completed(READY));
    await open();

    expect(screen.getByText("V Coins earned")).toBeTruthy();
    expect(screen.queryByText("Thanks for confirming")).toBeNull();
    expect(screen.getByText("Continue")).toBeTruthy();
  });

  it("thanks the customer and says nothing about coins while there are none", async () => {
    serveVisit(null);
    await open();

    expect(await screen.findByText("Thanks for confirming")).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith("Thanks for confirming");
    expect(screen.getByText("Your visit with Rohith is done.")).toBeTruthy();
    await waitFor(() => expect(visitReads()).toBe(1));
    expect(screen.queryByText(/coins/i)).toBeNull();
  });

  it("re-reads every 3 s, turns into V Coins earned when they arrive, then stops", async () => {
    jest.useFakeTimers();
    serveVisit(null, null, READY);
    await open();

    await act(() => jest.advanceTimersByTimeAsync(0));
    expect(visitReads()).toBe(1);
    await act(() => jest.advanceTimersByTimeAsync(3_000));
    expect(visitReads()).toBe(2);
    await act(() => jest.advanceTimersByTimeAsync(3_000));
    expect(visitReads()).toBe(3);
    // React Query hands the answer to the screen on a 0 ms timer.
    await act(() => jest.advanceTimersByTimeAsync(10));

    expect(screen.getByText("V Coins earned")).toBeTruthy();
    expect(screen.getByText("Ready to use on your next booking")).toBeTruthy();
    expect(await readCoinsCelebrated(bookingId)).toBe(true);

    await act(() => jest.advanceTimersByTimeAsync(30_000));
    expect(visitReads()).toBe(3);
  });

  it("gives up after 45 s with no coins, and never mentions them", async () => {
    jest.useFakeTimers();
    serveVisit(null);
    await open();

    await act(() => jest.advanceTimersByTimeAsync(46_000));
    const reads = visitReads();
    // The first read, then one every 3 s up to 45 s.
    expect(reads).toBe(16);

    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(visitReads()).toBe(reads);
    expect(screen.queryByText(/coins/i)).toBeNull();
  });

  it("counts up to the coins earned and says what they are worth", async () => {
    serveVisit(READY);
    await open();

    await waitFor(() => expect(screen.getByText("+50")).toBeTruthy(), { timeout: 3_000 });
    expect(await screen.findByText("Worth up to ₹5 on a booking")).toBeTruthy();
  });

  it("with reduced motion: no burst, the number at once", async () => {
    reduceMotion = true;
    serveVisit(READY);
    await open();

    // The burst sits in a view hidden from screen readers.
    expect(
      await screen.findByTestId("coin-burst-static", { includeHiddenElements: true }, { timeout: 3_000 }),
    ).toBeTruthy();
    expect(screen.getByText("+50")).toBeTruthy();
  });
});

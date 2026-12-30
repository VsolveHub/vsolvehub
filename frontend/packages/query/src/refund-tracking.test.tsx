import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ApiClient, Schemas } from "@vsolve/api-client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  groupPaymentBadge,
  isRefundMoving,
  refundView,
  refundsToShow,
  tracksRefunds,
  useRefundTracking,
  visitPaymentBadge,
  type RefundDetail,
  type RefundState,
  type RefundSummary,
  type RefundTracking,
} from "./refund-tracking";

type Group = Schemas["BookingGroup"];
type Unit = Schemas["FulfilmentUnit"];

const money = (amount_paise: number) => ({ amount_paise, currency: "INR" });

function unit(id: string, booking_status: Unit["booking_status"] = "CONFIRMED") {
  return { id, status: "BOOKED", booking_status } as Unit;
}

function group(overrides: Partial<Group> = {}): Group {
  return {
    id: "group-1",
    status: "BOOKED",
    booking_mode: "SCHEDULED",
    order_id: "order-1",
    units: [unit("fu-1")],
    ...overrides,
  } as Group;
}

function detail(status: RefundState, overrides: Partial<RefundDetail> = {}): RefundDetail {
  return {
    fulfilment_unit_id: "fu-1",
    status,
    is_duplicate: false,
    billed: money(32800),
    refund: money(22900),
    processed: money(0),
    to_original_payment: money(22900),
    to_wallet: money(0),
    coins_value: money(0),
    coins_returned: 0,
    coupon_not_refunded: money(0),
    kept: money(9900),
    kept_reason: "CANCELLATION_FEE",
    initiated_at: "2026-12-01T06:00:00Z",
    processed_at: null,
    references: [],
    ...overrides,
  };
}

function summary(...visits: RefundDetail[]): RefundSummary {
  const status = visits.find((visit) => visit.status !== "NONE")?.status ?? "NONE";
  return { booking_group_id: "group-1", status, visits, unassigned: null };
}

function tracking(read: RefundSummary | undefined): RefundTracking {
  return { summary: read, isPending: false, isError: false, isFetching: false, refetch: () => Promise.resolve() };
}

const labels = (view: ReturnType<typeof refundView>) => view.rows.map((row) => row.label);

describe("which bookings are asked about", () => {
  it("asks about every paid or ended booking, scheduled or Instant", () => {
    expect(tracksRefunds(group())).toBe(true);
    expect(tracksRefunds(group({ order_id: null, status: "CANCELLED" }))).toBe(true);
    expect(tracksRefunds(group({ order_id: null, status: "MATCHING" }))).toBe(false);
    expect(tracksRefunds(group({ booking_mode: "INSTANT", status: "CANCELLED" }))).toBe(true);
    expect(tracksRefunds(undefined)).toBe(false);
  });
});

describe("the payment badge", () => {
  it("is Paid for a visit with no refund", () => {
    expect(visitPaymentBadge(unit("fu-1"), group(), tracking(summary(detail("NONE"))))?.label).toBe("Paid");
  });

  it("never says Paid for a cancelled visit while its refund is still being read", () => {
    const cancelled = unit("fu-1", "CANCELLED");
    expect(visitPaymentBadge(cancelled, group({ units: [cancelled] }), tracking(undefined))).toBeNull();
  });

  it.each([
    ["IN_PROGRESS", "Refund in progress"],
    ["PROCESSED", "Refund processed"],
    ["DELAYED", "Refund delayed"],
    ["NO_REFUND", "No refund"],
    ["UNAVAILABLE", "Cancelled"],
  ] as const)("says %s as %s", (status, label) => {
    expect(groupPaymentBadge(group(), tracking(summary(detail(status))))?.label).toBe(label);
  });

  it("leaves each visit to speak for itself when they differ", () => {
    const booking = group({ units: [unit("fu-1", "CANCELLED"), unit("fu-2")] });
    const read = tracking(summary(detail("IN_PROGRESS"), detail("NONE", { fulfilment_unit_id: "fu-2" })));

    expect(groupPaymentBadge(booking, read)).toBeNull();
    expect(visitPaymentBadge(booking.units[0]!, booking, read)?.label).toBe("Refund in progress");
    expect(visitPaymentBadge(booking.units[1]!, booking, read)?.label).toBe("Paid");
  });

  it("does not call a cancelled Instant booking Paid", () => {
    const cancelled = unit("fu-1", "CANCELLED");
    const instant = group({ booking_mode: "INSTANT", units: [cancelled] });
    expect(visitPaymentBadge(cancelled, instant, tracking(undefined))).toBeNull();
    expect(visitPaymentBadge(cancelled, instant, tracking(summary(detail("IN_PROGRESS"))))?.label).toBe(
      "Refund in progress",
    );
  });
});

describe("which refunds are shown", () => {
  it("leaves out visits with nothing to say, and adds a refund that belongs to no visit", () => {
    const loose = detail("PROCESSED", { fulfilment_unit_id: null });
    const read = {
      ...summary(detail("IN_PROGRESS"), detail("NONE", { fulfilment_unit_id: "fu-2" })),
      unassigned: loose,
    };

    expect(refundsToShow(read).map((item) => item.fulfilment_unit_id)).toEqual(["fu-1", null]);
    expect(refundsToShow(read, "fu-2")).toEqual([]);
    expect(refundsToShow(undefined)).toEqual([]);
  });
});

describe("the words", () => {
  it("in progress: the amount, where it goes, the fee, when it started and how long it takes", () => {
    const view = refundView(detail("IN_PROGRESS"));

    expect(view.title).toBe("Refund in progress");
    expect(view.message).toBe("Usually takes 5–7 working days.");
    expect(labels(view)).toEqual(["Refund amount", "Refund to", "Cancellation fee", "Started on"]);
  });

  it("processed: says it was sent, not that the bank has it", () => {
    const view = refundView(detail("PROCESSED", { processed_at: "2026-12-03T06:00:00Z" }));

    expect(view.message).toMatch(/Your bank may take a few more days/);
    expect(labels(view)).toContain("Processed on");
  });

  it("delayed: says what the owner asked for", () => {
    expect(refundView(detail("DELAYED")).message).toBe(
      "Your refund is taking longer than usual. Our team is checking it. You don't need to do anything.",
    );
  });

  it("no refund: shows the fee that was kept and no refund amount", () => {
    const view = refundView(
      detail("NO_REFUND", { refund: money(0), to_original_payment: money(0), kept: money(9900), initiated_at: null }),
    );
    expect(labels(view)).toEqual(["Cancellation fee"]);
  });

  it("wallet only: does not promise working days", () => {
    const view = refundView(
      detail("IN_PROGRESS", { to_original_payment: money(0), to_wallet: money(22900), kept: money(0) }),
    );
    expect(view.message).not.toMatch(/working days/);
    expect(view.rows.find((row) => row.key === "wallet")).toMatchObject({ value: "V Solve Hub wallet" });
  });

  it("splits the money between the original payment and the wallet", () => {
    const view = refundView(detail("IN_PROGRESS", { to_original_payment: money(20000), to_wallet: money(2900) }));
    expect(labels(view)).toEqual(
      expect.arrayContaining(["To your original payment method", "To your V Solve Hub wallet"]),
    );
  });

  it("never presents a coupon or V Coins as money", () => {
    const view = refundView(
      detail("PROCESSED", { coupon_not_refunded: money(1000), coins_value: money(500), coins_returned: 50 }),
    );
    expect(labels(view)).toContain("Coupon discount, not paid as cash");
    expect(view.rows.find((row) => row.key === "coins")).toMatchObject({ kind: "text", value: "50 V Coins" });
  });

  it("says so when the coins had expired", () => {
    const view = refundView(detail("PROCESSED", { coins_value: money(500), coins_returned: 0 }));
    expect(view.rows.find((row) => row.key === "coins")).toMatchObject({ value: "Expired, so not returned" });
  });

  it("does not call money kept for finished work a fee, and stays quiet when nobody knows", () => {
    expect(labels(refundView(detail("PROCESSED", { kept_reason: "WORK_DONE" })))).toContain("Paid for work done");
    const unknown = labels(refundView(detail("PROCESSED", { kept: null, kept_reason: null })));
    expect(unknown).not.toContain("Cancellation fee");
  });
});

describe("the read", () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  function api(...answers: RefundSummary[]) {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let next = 0;
    const GET = vi.fn(() =>
      Promise.resolve({
        data: answers[Math.min(next++, answers.length - 1)],
        error: undefined,
        response: new Response(null, { status: 200 }),
      }),
    );
    return { GET, api: { GET } as unknown as ApiClient };
  }

  afterEach(() => {
    client.clear();
    vi.useRealTimers();
  });

  it("asks about an Instant booking too", async () => {
    const { GET, api: apiClient } = api(summary());
    renderHook(() => useRefundTracking(apiClient, group({ booking_mode: "INSTANT" })), { wrapper });
    await waitFor(() => expect(GET).toHaveBeenCalledTimes(1));
  });

  it("asks again at once when a visit is cancelled", async () => {
    const { GET, api: apiClient } = api(summary(detail("NONE")), summary(detail("IN_PROGRESS")));
    const { result, rerender } = renderHook(({ booking }) => useRefundTracking(apiClient, booking), {
      wrapper,
      initialProps: { booking: group() },
    });
    await waitFor(() => expect(result.current.summary?.status).toBe("NONE"));

    rerender({ booking: group({ units: [unit("fu-1", "CANCELLED")] }) });

    await waitFor(() => expect(result.current.summary?.status).toBe("IN_PROGRESS"));
    expect(GET).toHaveBeenCalledTimes(2);
  });

  it("keeps asking while the refund can still change, and stops once it is processed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { GET, api: apiClient } = api(summary(detail("IN_PROGRESS")), summary(detail("PROCESSED")));
    const { result } = renderHook(() => useRefundTracking(apiClient, group()), { wrapper });
    await waitFor(() => expect(result.current.summary?.status).toBe("IN_PROGRESS"));

    await vi.advanceTimersByTimeAsync(31_000);
    await waitFor(() => expect(result.current.summary?.status).toBe("PROCESSED"));
    const calls = GET.mock.calls.length;
    await vi.advanceTimersByTimeAsync(120_000);

    expect(GET).toHaveBeenCalledTimes(calls);
    expect(isRefundMoving(result.current.summary!)).toBe(false);
  });
});

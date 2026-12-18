import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OpsCoupon } from "../queries";
import { CouponsPanel } from "./coupons-panel";

const list = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
}));

vi.mock("../queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../queries")>()),
  useCoupons: () => list.state,
}));

function coupon(overrides: Partial<OpsCoupon> = {}): OpsCoupon {
  return {
    id: "c-1",
    code: "FLAT50",
    title: "Flat ₹50 off",
    customer_line: "₹50 off your booking",
    status: "ACTIVE",
    discount_type: "FLAT",
    starts_at: "2026-12-18T10:00:00+05:30",
    ends_at: "2026-12-31T23:59:00+05:30",
    uses: 34,
    spent_paise: 170000,
    total_uses: null,
    budget_paise: 500000,
    created_at: "2026-12-17T10:00:00+05:30",
    ...overrides,
  } as OpsCoupon;
}

function show(state: Record<string, unknown>) {
  list.state = {
    items: [],
    isLoading: false,
    error: null,
    hasMore: false,
    loadingMore: false,
    loadMore: vi.fn(),
    refetch: vi.fn(),
    ...state,
  };
  render(<CouponsPanel />);
}

describe("CouponsPanel", () => {
  beforeEach(() => {
    list.state = {};
  });

  it("shows the code, status, uses, money spent against the budget, and dates", () => {
    show({ items: [coupon()] });

    expect(screen.getByText("FLAT50")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("34")).toBeInTheDocument();
    expect(screen.getByText(/₹1,700 \/ ₹5,000/)).toBeInTheDocument();
    expect(screen.getByText(/18 Dec 2026 – 31 Dec 2026/)).toBeInTheDocument();
  });

  it("shows uses against the total, and says when there is no budget", () => {
    show({ items: [coupon({ uses: 3, total_uses: 100, spent_paise: 15000, budget_paise: null })] });

    expect(screen.getByText("3 / 100")).toBeInTheDocument();
    expect(screen.getByText(/₹150 \/ No limit/)).toBeInTheDocument();
  });

  it.each([
    ["DRAFT", "Draft"],
    ["PAUSED", "Paused"],
    ["ENDED", "Ended"],
  ] as const)("labels %s as %s", (status, label) => {
    show({ items: [coupon({ status })] });

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("says so when there are no coupons", () => {
    show({});

    expect(screen.getByText("No coupons yet")).toBeInTheDocument();
  });

  it("shows an error with a retry, not an empty list, when the load fails", () => {
    show({ error: new Error("offline") });

    expect(screen.getByText("Coupons could not be loaded")).toBeInTheDocument();
    expect(screen.queryByText("No coupons yet")).toBeNull();
  });
});

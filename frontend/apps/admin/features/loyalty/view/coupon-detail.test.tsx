import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OpsCouponDetail, OpsCouponUse } from "../queries";
import { CouponDetail } from "./coupon-detail";

const state = vi.hoisted(() => ({
  coupon: {} as Record<string, unknown>,
  uses: [] as unknown[],
  mutate: vi.fn(),
}));

vi.mock("@/features/finance/view/step-up-gate", () => ({
  StepUpGate: () => <p>step-up</p>,
}));

vi.mock("./coupon-create", () => ({
  CouponCreate: () => <p>edit form</p>,
}));

vi.mock("../queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../queries")>()),
  useCoupon: () => ({ data: state.coupon, isLoading: false, error: null, refetch: vi.fn() }),
  useCouponBookingTypes: () => ({ data: [] }),
  useChangeCouponStatus: () => ({
    mutate: state.mutate,
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useCouponUses: () => ({
    items: state.uses,
    isLoading: false,
    error: null,
    hasMore: false,
    loadingMore: false,
    loadMore: vi.fn(),
    refetch: vi.fn(),
  }),
}));

function show(status: OpsCouponDetail["status"]) {
  state.coupon = {
    id: "c-1",
    code: "FLAT50",
    title: "Flat 50",
    customer_line: "50 off your booking",
    status,
    discount_type: "FLAT",
    flat_paise: 5000,
    starts_at: "2026-12-18T10:00:00+05:30",
    ends_at: "2026-12-31T23:59:00+05:30",
    uses: 0,
    spent_paise: 0,
    targets: [],
    rules_locked: false,
  };
  render(<CouponDetail couponId="c-1" onBack={vi.fn()} />);
}

function use(kind: string | null, id: string | null): OpsCouponUse {
  return {
    id: `use-${kind}`,
    status: "USED",
    base_paise: 49900,
    discount_paise: 5000,
    customer_id: "cust-1",
    customer_name: "Asha",
    customer_phone: "+919876500000",
    reference_kind: kind,
    reference_id: id,
    created_at: "2026-12-19T10:00:00+05:30",
  } as OpsCouponUse;
}

const button = (name: string) => screen.queryByRole("button", { name });

describe("CouponDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.uses = [];
  });

  it.each([
    ["DRAFT", ["Edit", "Activate"], ["Pause", "Resume", "End"]],
    ["ACTIVE", ["Edit", "Pause", "End"], ["Activate", "Resume"]],
    ["PAUSED", ["Edit", "Resume", "End"], ["Activate", "Pause"]],
    ["ENDED", [], ["Edit", "Activate", "Pause", "Resume", "End"]],
  ] as const)("a %s coupon offers the right actions", (status, shown, hidden) => {
    show(status);

    for (const name of shown) expect(button(name)).toBeInTheDocument();
    for (const name of hidden) expect(button(name)).toBeNull();
  });

  it("pauses at once", () => {
    show("ACTIVE");
    fireEvent.click(button("Pause")!);

    expect(state.mutate).toHaveBeenCalledWith("pause");
  });

  it("asks before ending, because it can't be undone", () => {
    show("ACTIVE");
    fireEvent.click(button("End")!);

    expect(state.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "End coupon" }));
    expect(state.mutate).toHaveBeenCalledWith("end", expect.anything());
  });

  it("opens the edit form", () => {
    show("ACTIVE");
    fireEvent.click(button("Edit")!);

    expect(screen.getByText("edit form")).toBeInTheDocument();
  });

  it.each([
    ["BOOKING", "b-1", "Open booking", "/operations/visits?id=b-1"],
    ["REQUIREMENT", "r-1", "Open booking", "/operations/requests/r-1"],
    ["RENTAL_BOOKING", "rb-1", "Open booking", "/operations/rentals?tab=bookings&q=rb-1"],
    ["BOOKING_GROUP", "g-1", "Open customer", "/operations/customers/cust-1"],
  ])("a use on %s links to the right page", (kind, id, label, href) => {
    state.uses = [use(kind, id)];
    show("ACTIVE");

    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  it("says so when nobody has used it", () => {
    show("ACTIVE");

    expect(screen.getByText("Nobody has used this coupon yet")).toBeInTheDocument();
  });
});

import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { paidSummary } from "@/features/bookings/fixtures";

import { Receipt } from "./receipt";

const state = vi.hoisted(() => ({ settled: false, delta: 0, hasCoupon: false }));

vi.mock("../queries", () => ({
  useEngagement: () => ({ data: {}, isPending: false }),
}));

vi.mock("../adapters", () => ({
  toEngagementView: () => ({
    amendmentDeltaPaise: state.delta,
    amendmentDeltaLabel: "\u20b950",
    stagedTotalLabel: "\u20b91,750",
    accessReceipt: {
      number: "FEE-123",
      payment: state.hasCoupon
        ? paidSummary({ bill_paise: 10_000, coupon_discount_paise: 4_000, online_paise: 6_000, customer_paid_paise: 6_000 })
        : paidSummary({ bill_paise: 10_000, coupon_code: "", coupon_discount_paise: 0, online_paise: 10_000, customer_paid_paise: 10_000 }),
      paidLabel: state.hasCoupon ? "₹60" : "₹100",
      paidOn: "14 Dec",
      purpose: "Booking fee",
    },
    crewTerms: { totalCustomerLabel: "₹1,800", leadReceiptLabel: "₹1,700" },
    stages: [{
      stageId: "day-1",
      label: "Day 1",
      status: "RELEASED",
      shiftSummary: {
        settlementStatus: state.settled ? "SETTLED" : "SUPERVISOR_CLAIMED",
        chip: { label: state.settled ? "Paid" : "Confirm you paid" },
      },
    }],
  }),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); state.delta = 0; state.hasCoupon = false; });

describe("inline booking payment summary", () => {
  it("expands payment details on wide screens and resets on return to mobile", () => {
    let wide = true;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: wide && query === "(min-width: 40rem)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const ui = () => <Receipt engagementId="booking-1" variant="inline" />;
    const result = render(ui());
    const disclosure = () => result.getByText("Payment details").closest("details");
    expect(disclosure()).toHaveAttribute("open");
    expect(result.getByText(/FEE-123/)).toBeVisible();
    wide = false;
    result.rerender(ui());
    expect(disclosure()).not.toHaveAttribute("open");
    fireEvent.click(result.getByText("Payment details"));
    result.rerender(ui());
    expect(disclosure()).toHaveAttribute("open");
  });

  it("shows what was paid after a coupon", () => {
    state.hasCoupon = true;
    const result = render(<Receipt engagementId="booking-1" variant="inline" />);
    expect(result.getByText("₹60")).toBeVisible();
    expect(result.getByText("₹100 less Coupon · SAVE100 (−₹40)")).toBeVisible();
  });

  it("distinguishes original terms from the updated server crew charges", () => {
    state.delta = 5000;
    const result = render(<Receipt engagementId="booking-1" variant="inline" />);
    expect(result.getByText("Original booking total")).toBeVisible();
    expect(result.getByText("+\u20b950")).toBeVisible();
    expect(result.getByText("\u20b91,750")).toBeVisible();
  });

  it("keeps the paid booking fee distinct from an unconfirmed crew payment", () => {
    state.settled = false;
    const result = render(<Receipt engagementId="booking-1" variant="inline" />);
    const screen = within(result.container.querySelector('[data-slot="booking-payment-summary"]') as HTMLElement);

    expect(screen.getByText("Booking total")).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByText(/FEE-123/)).not.toBeVisible();
    expect(screen.getByText("Crew payment")).toBeInTheDocument();
    expect(screen.queryByText("Paid directly to crew")).not.toBeInTheDocument();
    expect(screen.queryByText("Vsolve payment received")).not.toBeInTheDocument();
    expect(screen.getByText("Awaiting day-by-day confirmation")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View payment record" })).toHaveAttribute("href", expect.stringContaining("booking-1"));
  });

  it("labels crew charges paid only once both sides have confirmed settlement", () => {
    state.settled = true;
    const result = render(<Receipt engagementId="booking-1" variant="inline" />);
    const screen = within(result.container.querySelector('[data-slot="booking-payment-summary"]') as HTMLElement);

    expect(screen.getByText("Paid directly to crew")).toBeInTheDocument();
    expect(screen.getByText("Confirmed paid")).toBeInTheDocument();
    expect(screen.queryByText("Crew payment")).not.toBeInTheDocument();
  });
  it("keeps the record accessible while payment details are collapsed", () => {
    state.settled = false;
    const result = render(<Receipt engagementId="booking-1" variant="inline" />);
    const mobile = within(result.container.querySelector('[data-slot="booking-payment-summary"]') as HTMLElement);
    expect(mobile.getByRole("heading", { name: "Booking total" })).toBeInTheDocument();
    expect(mobile.getByText("Awaiting day-by-day confirmation")).toBeInTheDocument();
    const toggle = mobile.getByText("Payment details");
    const details = toggle.closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(mobile.getByRole("link", { name: "View payment record" })).toBeVisible();
    fireEvent.click(toggle);
    expect(details).toHaveAttribute("open");
    expect(mobile.getByRole("link", { name: "View payment record" })).toHaveAttribute("href", expect.stringContaining("booking-1"));
    expect(mobile.getByText(/FEE-123/)).toBeInTheDocument();
  });

});

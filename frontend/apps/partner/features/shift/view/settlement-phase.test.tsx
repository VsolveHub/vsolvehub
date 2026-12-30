import type { Schemas } from "@vsolve/api-client";
import { I18nProvider, ToastProvider } from "@vsolve/ui";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { catalogs } from "@/i18n/catalogs";
import type { ShiftDay } from "../queries";
import { SettlementPhase } from "./settlement-phase";

const commands = vi.hoisted(() => ({ confirm: vi.fn(), amendments: [] as Schemas["EngagementAmendment"][], failed: false, retry: vi.fn() }));
vi.mock("../queries", () => ({ useConfirmDaySettled: () => ({ mutate: commands.confirm, isPending: false, isError: false }) }));
vi.mock("@/features/engagement/queries", () => ({ usePartnerEngagementAmendments: () => ({ isPending: false, isError: commands.failed, data: { amendments: commands.amendments }, refetch: commands.retry }) }));
vi.mock("./evening-close", () => ({ ExtrasDisclosure: () => <button>Request additional work</button> }));

const day: ShiftDay = {
  stage_id: "day-1", engagement_id: "job-1", position: 1, day_label: "Day 1", scheduled_on: "2026-12-14", stage_status: "APPROVED", day_state: "today", crew: [], role_fulfilment: [],
  per_worker_paise: 85000, standard_day_hours: 8, overtime_hourly_paise: 12000, add_on_rates: {}, server_now: "2026-12-14T14:00:00Z",
  attendance: { id: "attendance-1", status: "CUSTOMER_CONFIRMED", expected_count: 2, present_count: 2, shortfall_count: 0, arrival_confirmed_at: null, standard_day_hours: 8, shift_ended_at: null, checkout_missing: false, flagged_for_review: false, flag_reason_code: "", confirmed_at: null, responded_at: null, dispute_note: "", disputed_worker_details: [] },
  settlement: { id: "settlement-1", status: "AWAITING_BOTH", per_worker_paise: 85000, workers_present: 2, workers_expected: 2, extras_paise: 10000, amount_paise: 180000, shortfall_choice: "", make_good_requested_at: null, supervisor_confirmed_at: null, customer_confirmed_at: null, settled_at: null, upi_payment_link: "upi://pay?pa=crew%40upi&am=1800" },
};

function extra(applied: boolean): Schemas["EngagementAmendment"] {
  return { id: "extra-1", engagement_id: "job-1", stage_id: "day-1", kind: "TIME_EXTENSION", status: applied ? "AUTHORIZED" : "PROPOSED", reason: "Extra work", delta_paise: 5000, total_after_paise: 185000, lines: [{ position: 1, kind: "LABOUR_DAY", title: "floor_above_first_per_worker_day: 1 worker-days", quantity: 1, amount_paise: 5000 }], expires_at: "2026-12-16T14:00:00Z", responded_at: null, applied_at: applied ? "2026-12-14T13:00:00Z" : null, created_at: "2026-12-14T12:00:00Z", server_now: "2026-12-14T14:00:00Z" };
}

function show(value: ShiftDay = day, readOnly = false) {
  return render(<I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}><ToastProvider><SettlementPhase day={value} scope={{ engagementId: "job-1", stageId: "day-1" }} canConfirm canPropose readOnly={readOnly} customerFirstName="Ravi" engagementId="job-1" /></ToastProvider></I18nProvider>);
}

beforeEach(() => { vi.clearAllMocks(); commands.amendments = []; commands.failed = false; });
afterEach(cleanup);

describe("settlement payment card", () => {
  it("keeps the day amount visible without collection or amendment actions on desktop review", () => {
    show(day, true);
    expect(screen.getByText("₹1,800")).toBeVisible();
    expect(screen.getByText("Payment pending")).toBeVisible();
    expect(screen.queryByRole("button", { name: /received|Share payment link|Request additional work/i })).not.toBeInTheDocument();
  });

  it("uses the recorded settlement total and submits the existing confirmation command", () => {
    commands.amendments = [extra(true)];
    show({ ...day, settlement: { ...day.settlement!, amount_paise: 184000 } });
    expect(screen.getByRole("heading", { name: "Attendance confirmed" })).toBeInTheDocument();
    expect(screen.getByText("Payment pending")).toBeInTheDocument();
    expect(screen.getByText("₹1,740")).toBeInTheDocument();
    expect(screen.getByText("Work above the first floor")).toBeInTheDocument();
    expect(screen.queryByText(/floor_above/)).not.toBeInTheDocument();
    expect(screen.queryByText("authorized")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm ₹1,840 received" }));
    expect(commands.confirm).toHaveBeenCalledOnce();
  });

  it("keeps unapproved extras separate without increasing the recorded total", () => {
    commands.amendments = [extra(false)];
    show();
    expect(screen.getByText("Other extra requests")).toBeInTheDocument();
    expect(screen.getByText("Waiting for Ravi")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm ₹1,800 received" })).toBeInTheDocument();
  });

  it("does not label a supervisor-only confirmation as paid or offer a second confirmation", () => {
    show({ ...day, settlement: { ...day.settlement!, status: "SUPERVISOR_CLAIMED", supervisor_confirmed_at: "2026-12-14T14:00:00Z" } });
    expect(screen.getByRole("heading", { name: "Payment amount" })).toBeInTheDocument();
    expect(screen.getByText("Waiting for Ravi")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /received/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Paid ✓")).not.toBeInTheDocument();
  });

  it("removes collection actions after both sides settle", () => {
    show({ ...day, settlement: { ...day.settlement!, status: "SETTLED" } });
    expect(screen.getByText("Paid ✓")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /received|Share payment link/ })).not.toBeInTheDocument();
  });

  it("keeps the total visible and offers retry when extra-work details fail", () => {
    commands.failed = true;
    show();
    expect(screen.getByRole("button", { name: "Confirm ₹1,800 received" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(commands.retry).toHaveBeenCalledOnce();
  });
});

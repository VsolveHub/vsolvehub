import { I18nProvider } from "@vsolve/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { catalogs } from "@/i18n/catalogs";
import { CompletedCrewDay } from "./completed-crew-day";

type Stage = Parameters<typeof CompletedCrewDay>[0]["stage"];
const stage: Stage = {
  id: "day-1", position: 1, scheduled_on: "2026-12-14", status: "RELEASED",
  shift_summary: { crew_named: 2, expected_count: 2, arrived_at: null, present_count: 2, attendance_status: "CUSTOMER_CONFIRMED", settlement_status: "SUPERVISOR_CLAIMED", settlement_amount_paise: 175000, shortfall_choice: "", day_state: "past" },
};

afterEach(cleanup);
function show(value: Stage = stage) {
  render(<I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}><CompletedCrewDay stage={value} engagementId="job-1" /></I18nProvider>);
}

describe("completed-job day navigation", () => {
  it("makes the complete card a link to the correct day with an explicit navigation label", () => {
    show();
    expect(screen.getByRole("link", { name: /View day details/ })).toHaveAttribute("href", "/work/jobs/job-1/days/day-1");
    expect(screen.getByText("2 of 2 workers")).toBeInTheDocument();
    expect(screen.getByText("₹1,750")).toBeInTheDocument();
    expect(screen.getByText("Waiting for customer to confirm payment")).toBeInTheDocument();
    expect(screen.queryByText("Open", { exact: true })).not.toBeInTheDocument();
  });
  it("only shows paid when the day settlement records both confirmations", () => {
    show({ ...stage, shift_summary: { ...stage.shift_summary!, settlement_status: "SETTLED" } });
    expect(screen.getByText(/Paid/)).toBeInTheDocument();
    expect(screen.queryByText("Waiting for customer to confirm payment")).not.toBeInTheDocument();
  });
  it("does not invent attendance or an amount when the record has neither", () => {
    show({ ...stage, shift_summary: { ...stage.shift_summary!, present_count: null, settlement_amount_paise: null } });
    expect(screen.queryByText("2 of 2 workers")).not.toBeInTheDocument();
    expect(screen.queryByText("₹1,750")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View day details/ })).toBeInTheDocument();
  });
});

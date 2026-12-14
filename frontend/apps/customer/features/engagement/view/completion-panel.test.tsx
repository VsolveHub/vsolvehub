import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngagementView } from "../adapters";
import { CompletionPanel } from "./completion-panel";
import { nounsFor } from "./engagement-status";

const command = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("../queries", () => ({ useAcceptCompletion: () => ({ mutate: command.mutate, isPending: false, error: null }) }));

// Only the fields read by this component and its payment projection are needed.
const booking = {
  engagementId: "booking-1", mode: "lead_only", status: "COMPLETING", canAcceptCompletion: true,
  completionBlocker: null, crewTerms: { totalCustomerLabel: "₹1,800", leadReceiptLabel: "₹1,700" },
  stages: [{ stageId: "day-1", label: "Day 1", status: "RELEASED", shiftSummary: { settlementStatus: "SUPERVISOR_CLAIMED", chip: { label: "Confirm you paid" } } }],
} as unknown as EngagementView;

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("customer booking completion", () => {
  it("separates work approval from outstanding payment confirmation", () => {
    const report = vi.fn();
    render(<CompletionPanel engagement={booking} project={null} nouns={nounsFor("lead_only")} onDone={vi.fn()} onReportProblem={report} embedded />);
    expect(screen.getByRole("heading", { name: "Is all work complete?" })).toBeInTheDocument();
    expect(screen.queryByText("Work approved")).not.toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.queryByText(/has been approved and settled/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review payment status" })).toHaveAttribute("href", expect.stringContaining("day-1"));
    fireEvent.click(screen.getByRole("button", { name: "Report unfinished work" }));
    expect(report).toHaveBeenCalledOnce();
    expect(command.mutate).not.toHaveBeenCalled();
  });

  it("keeps completion behind the explicit confirmation dialog", () => {
    render(<CompletionPanel engagement={booking} project={null} nouns={nounsFor("lead_only")} onDone={vi.fn()} embedded />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm completion" }));
    expect(command.mutate).not.toHaveBeenCalled();
    expect(screen.getByText(/It confirms work completion only/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, it is finished" }));
    expect(command.mutate).toHaveBeenCalledWith("booking-1", expect.any(Object));
  });

  it("does not offer completion while a work stage is open", () => {
    render(<CompletionPanel engagement={{ ...booking, completionBlocker: "open_stage" }} project={null} nouns={nounsFor("lead_only")} onDone={vi.fn()} embedded />);
    expect(screen.queryByRole("button", { name: "Confirm completion" })).not.toBeInTheDocument();
    expect(screen.queryByText("Work approved")).not.toBeInTheDocument();
  });
});

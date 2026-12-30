import { ApiNetworkError } from "@vsolve/api-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AmendmentView } from "../adapters";
import { BookingAmendmentRequest } from "./booking-amendment-request";
import { PendingExtraSummary } from "./pending-extra-summary";

const commands = vi.hoisted(() => ({ accept: vi.fn(), decline: vi.fn(), busy: false, error: null as unknown }));
vi.mock("../queries", () => ({
  useAcceptAmendment: () => ({ mutate: commands.accept, isPending: commands.busy, isError: commands.error !== null, error: commands.error }),
  useDeclineAmendment: () => ({ mutate: commands.decline, isPending: false, isError: false, error: null }),
}));

const amendment: AmendmentView = {
  amendmentId: "extra-1", kind: "TIME_EXTENSION", isKnownKind: true, status: "PROPOSED", isKnownStatus: true,
  isDecidable: true, isAwaitingPayment: false, isApplied: false, reason: "Extra floor access", direction: "charge", deltaPaise: 5000, totalAfterLabel: "₹2,050", deltaLabel: "₹50",
  lines: [{ position: 1, title: "floor_above_first_per_worker_day: 1 worker-days", quantity: 1, amountLabel: "₹50", removesScope: false, kind: "LABOUR_DAY" }],
  stageId: "day-1", expiresAt: null, expiresAtIso: "2026-12-16T12:00:00Z", respondedAt: null, appliedAt: null, createdAt: null,
};

beforeEach(() => { vi.clearAllMocks(); commands.busy = false; commands.error = null; });
afterEach(cleanup);

function request(value: AmendmentView = amendment) {
  return render(<BookingAmendmentRequest engagementId="booking-1" amendment={value} rates={[{ code: "floor_above_first_per_worker_day", label: "Floor", amountLabel: "₹50" }]} />);
}

describe("booking extra-work approval", () => {
  it("explains the additional charge and sends the original amendment id for either decision", () => {
    request();
    expect(screen.getByRole("heading", { name: "Additional work requested" })).toBeInTheDocument();
    expect(screen.getByText("Work above the first floor")).toBeInTheDocument();
    expect(screen.getByText("1 worker-day × ₹50")).toBeInTheDocument();
    expect(screen.getByText("If approved, ₹50 will be added to your crew charges.")).toBeInTheDocument();
    expect(screen.queryByText(/floor_above/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve ₹50" }));
    expect(commands.accept).toHaveBeenCalledWith({ engagementId: "booking-1", amendmentId: "extra-1" }, expect.any(Object));
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(commands.decline).toHaveBeenCalledWith({ engagementId: "booking-1", amendmentId: "extra-1" }, expect.any(Object));
  });
  it("disables both decisions while an approval is submitting", () => {
    commands.busy = true;
    request();
    expect(screen.getByRole("button", { name: /Approving/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Decline" })).toBeDisabled();
  });
  it("shows a failed submission without claiming the request was approved", () => {
    commands.error = new ApiNetworkError("offline", null);
    request();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve ₹50" })).toBeEnabled();
  });
  it("does not offer decisions or show pending charges for a resolved request", () => {
    const resolved = { ...amendment, isDecidable: false, status: "ACCEPTED" };
    const result = render(<><BookingAmendmentRequest engagementId="booking-1" amendment={resolved} /><PendingExtraSummary amendment={resolved} /></>);
    expect(result.container).toBeEmptyDOMElement();
  });
  it("keeps unapproved work visibly outside the booking total", () => {
    render(<PendingExtraSummary amendment={amendment} />);
    expect(screen.getByText("Additional work")).toBeInTheDocument();
    expect(screen.getByText("₹50")).toBeInTheDocument();
    expect(screen.getByText(/Not included in the booking total/)).toBeInTheDocument();
  });
});

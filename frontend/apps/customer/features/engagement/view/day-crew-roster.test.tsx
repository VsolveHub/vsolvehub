import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { ShiftCrewMemberView } from "@/features/shift-day/adapters";
import { DayCrewRoster } from "./day-crew-roster";

afterEach(cleanup);

const member: ShiftCrewMemberView = {
  rowKey: "worker-1", displayName: "Supervisor Ravi", phoneMasked: "•••• 4011", isSupervisor: true, isVerified: true, status: "ASSIGNED",
};

describe("day-detail crew roster", () => {
  it("preserves masked contact and verification information without implying confirmed attendance", () => {
    render(<DayCrewRoster crew={[member]} expectedCount={2} />);
    expect(screen.getByRole("heading", { name: "Your crew" })).toBeInTheDocument();
    expect(screen.getByText("Supervisor Ravi")).toBeInTheDocument();
    expect(screen.getByText("Supervisor", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("•••• 4011")).toBeInTheDocument();
    expect(screen.getByText("Documents checked")).toBeInTheDocument();
    expect(screen.getByText("2 booked")).toBeInTheDocument();
    expect(screen.queryByText(/confirmed attendance/i)).not.toBeInTheDocument();
  });

  it("does not invent a verification claim, phone number or booked count", () => {
    render(<DayCrewRoster crew={[{ ...member, isSupervisor: false, isVerified: false, phoneMasked: null }]} expectedCount={null} />);
    expect(screen.getByText("Crew member")).toBeInTheDocument();
    expect(screen.queryByText("Documents checked")).not.toBeInTheDocument();
    expect(screen.queryByText(/4011|booked/)).not.toBeInTheDocument();
  });

  it("distinguishes an unnamed crew from zero workers booked", () => {
    render(<DayCrewRoster crew={[]} expectedCount={2} />);
    expect(screen.getByText("2 booked")).toBeInTheDocument();
    expect(screen.getByText(/will name the crew/)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});

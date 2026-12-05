// Ported from frontend/apps/customer/features/bookings/view/group-status.test.ts
import type { Visit } from "@/features/visit/queries";

import { unit } from "../fixtures";
import { visitChip } from "./group-status";

const paid = unit({ status: "BOOKED", booking_id: "b-1", booking_status: "CONFIRMED" });

function visit(overrides: Partial<Visit>): Visit {
  return { late_declared_at: null, customer_choice_until: null, ...overrides } as Visit;
}

describe("visitChip", () => {
  test("each visit status has its own words and tone", () => {
    expect(visitChip(paid, "CONFIRMED", undefined)).toEqual({ label: "Booked", tone: "success" });
    expect(visitChip(paid, "EN_ROUTE", undefined)).toEqual({ label: "On the way", tone: "info" });
    expect(visitChip(paid, "ARRIVED", undefined)).toEqual({ label: "At your door", tone: "info" });
    expect(visitChip(paid, "IN_PROGRESS", undefined)).toEqual({ label: "Work started", tone: "info" });
    expect(visitChip(paid, "COMPLETION_SUBMITTED", undefined)).toEqual({ label: "Check work", tone: "warning" });
    expect(visitChip(paid, "COMPLETED", undefined)).toEqual({ label: "Completed", tone: "success" });
    expect(visitChip(paid, "PARTIALLY_COMPLETED", undefined)).toEqual({ label: "Partly done", tone: "warning" });
    expect(visitChip(paid, "DISPUTED", undefined)).toEqual({ label: "Under review", tone: "warning" });
    expect(visitChip(paid, "RECOVERY_REQUIRED", undefined)).toEqual({ label: "Finding new pro", tone: "warning" });
    expect(visitChip(paid, "CANCELLED", undefined)).toEqual({ label: "Cancelled", tone: "neutral" });
  });

  test("a late visit says so, booked or on the way", () => {
    const late = visit({ late_declared_at: "2026-08-04T10:30:00Z" });
    expect(visitChip(paid, "CONFIRMED", late)).toEqual({ label: "Running late", tone: "danger" });
    expect(visitChip(paid, "EN_ROUTE", late)).toEqual({ label: "Running late", tone: "danger" });
    // Once they are at the door, late no longer matters.
    expect(visitChip(paid, "ARRIVED", late).label).toBe("At your door");
  });

  test("a hand-back with a choice to make asks for a new time", () => {
    const choosing = visit({ customer_choice_until: "2026-08-04T12:00:00Z" });
    expect(visitChip(paid, "RECOVERY_REQUIRED", choosing)).toEqual({ label: "Choose new time", tone: "warning" });
  });

  test("before payment there is no visit, so the unit's own label shows", () => {
    expect(visitChip(unit({ status: "PAYMENT_PENDING" }), null, undefined)).toEqual({
      label: "Awaiting payment",
      tone: "warning",
    });
  });
});

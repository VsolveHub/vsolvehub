import { describe, expect, test } from "vitest";

import { group, money, unit, unitLine } from "../fixtures";
import { bookingPhase, bookingTitle, canPay, holdDeadline } from "./booking-phase";

describe("bookingPhase", () => {
  test("a booking still being matched is searching", () => {
    for (const status of ["CONFIRMED", "MATCHING", "PARTIALLY_HELD"] as const) {
      const phase = bookingPhase(group({ status }));
      expect(phase.kind).toBe("searching");
    }
  });

  test("held and not paid is pay, whichever of the three signals the server sends", () => {
    expect(bookingPhase(group({ status: "ALL_UNITS_HELD" })).kind).toBe("pay");
    expect(bookingPhase(group({ status: "PAYMENT_PENDING" })).kind).toBe("pay");
    expect(bookingPhase(group({ status: "PARTIALLY_HELD", recovery_action: "PAYMENT_REQUIRED" })).kind).toBe("pay");
  });

  test("paid is booked, or live once a professional is on the way", () => {
    const paid = group({ status: "BOOKED", order_id: "order-1", units: [unit({ status: "BOOKED", booking_status: "CONFIRMED", booking_id: "b-1" })] });
    expect(bookingPhase(paid).kind).toBe("booked");

    const onTheWay = group({
      status: "BOOKED",
      order_id: "order-1",
      units: [unit({ status: "BOOKED", booking_status: "EN_ROUTE", booking_id: "b-1" })],
    });
    expect(bookingPhase(onTheWay).kind).toBe("live");
  });

  test("work reported done is check, never booked, even while another visit is live", () => {
    const g = group({
      status: "BOOKED",
      order_id: "order-1",
      units: [
        unit({ status: "BOOKED", booking_status: "IN_PROGRESS", booking_id: "b-1" }),
        unit({ id: "fu-2", status: "BOOKED", booking_status: "COMPLETION_SUBMITTED", booking_id: "b-2" }),
      ],
    });
    const phase = bookingPhase(g);
    expect(phase.kind).toBe("check");
    expect(phase.kind === "check" && phase.unit.booking_id).toBe("b-2");
  });

  test("a reported problem is review, even once the group has completed", () => {
    const g = group({
      status: "COMPLETED",
      order_id: "order-1",
      units: [unit({ status: "DISPUTED", booking_status: "DISPUTED", booking_id: "b-1" })],
    });
    expect(bookingPhase(g).kind).toBe("review");
  });

  test("the server's published next step wins over the status", () => {
    // A MATCHING group the server says must be replanned is not still searching.
    expect(bookingPhase(group({ status: "MATCHING", recovery_action: "REPLAN" })).kind).toBe("replan");
  });

  test("Pay is offered only when the server asks for payment and there is a checkout", () => {
    expect(canPay(group({ status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED" }))).toBe(true);
    // Never from the status alone,
    expect(canPay(group({ status: "ALL_UNITS_HELD", recovery_action: "WAIT" }))).toBe(false);
    // nor without a checkout to pay against.
    expect(canPay(group({ recovery_action: "PAYMENT_REQUIRED", checkout_id: null }))).toBe(false);
  });

  test("finished, replanned and closed bookings", () => {
    expect(bookingPhase(group({ status: "COMPLETED" })).kind).toBe("completed");
    expect(bookingPhase(group({ status: "REPLAN_REQUIRED", recovery_action: "REPLAN" })).kind).toBe("replan");
    expect(bookingPhase(group({ status: "EXPIRED" }))).toEqual({ kind: "closed", status: "EXPIRED" });
  });
});

describe("bookingTitle", () => {
  test("names the service, not the number of visits", () => {
    expect(bookingTitle(group())).toBe("Fan installation");
  });

  test("leaves out a quantity the label already carries", () => {
    const g = group({ units: [unit({ lines: [unitLine({ label: "Cupboard / Hinge Repair x 1", quantity: 1 })] })] });
    expect(bookingTitle(g)).toBe("Cupboard / Hinge Repair");
  });

  test("names the first service and counts the rest, ignoring fee lines", () => {
    const g = group({
      units: [
        unit({
          lines: [
            unitLine({ label: "Cupboard / Hinge Repair" }),
            unitLine({ id: "fee", kind: "PLATFORM_FEE_ALLOCATION", label: "Allocated platform fee", amount: money(2900) }),
          ],
        }),
        unit({ id: "fu-2", lines: [unitLine({ id: "l-2", label: "Dog Grooming" })] }),
      ],
    });
    expect(bookingTitle(g)).toBe("Cupboard / Hinge Repair + 1 more");
  });
});

describe("holdDeadline", () => {
  test("the earliest visit deadline the server published", () => {
    const g = group({
      units: [
        unit({ state_deadline: "2026-08-03T09:20:00Z" }),
        unit({ id: "fu-2", state_deadline: "2026-08-03T09:10:00Z" }),
      ],
    });
    expect(holdDeadline(g)).toBe("2026-08-03T09:10:00Z");
  });

  test("unknown when no visit has one: never the booking's search deadline", () => {
    // The search window can end before the hold does; the server expires on the hold alone.
    expect(holdDeadline(group({ expires_at: "2026-08-03T09:30:00Z" }))).toBeNull();
  });
});

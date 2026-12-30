// Ported from frontend/apps/customer/features/bookings/model/next-step.test.ts
import type { Visit } from "@/features/visit/queries";

import { group, money, unit } from "../fixtures";
import { nextStepText, nextSteps, type NextStepInput } from "./next-step";
import { pendingPayment } from "../fixtures";

const ROHITH = { display_name: "Rohith", headline: "", experience_band: "", experience_years: 1 };

function visit(overrides: Partial<Visit> = {}): Visit {
  return {
    status: "CONFIRMED",
    partner_display_name: "Rohith",
    customer_choice_until: null,
    more_time: { pending: null, arriving_by: null },
    ...overrides,
  } as Visit;
}

function paidGroup(units = [unit({ status: "BOOKED", booking_id: "b-1", booking_status: "CONFIRMED", professional: ROHITH })]) {
  return group({ status: "BOOKED", order_id: "order-1", recovery_action: "NONE", units });
}

function input(overrides: Partial<NextStepInput>): NextStepInput {
  return { group: paidGroup(), visits: {}, canRate: {}, holdEnded: false, ...overrides };
}

function codes(steps: ReturnType<typeof nextSteps>) {
  return steps.map((step) => step.code);
}

describe("nextSteps", () => {
  test("nothing to do gives no steps", () => {
    expect(nextSteps(input({ visits: { "b-1": visit() } }))).toEqual([]);
  });

  test("ARRIVED asks for the start code and links to the visit page", () => {
    const [step] = nextSteps(input({ visits: { "b-1": visit({ status: "ARRIVED" }) } }));
    expect(step?.code).toBe("START_CODE");
    expect(step?.href).toBe("/bookings/group-1/visits/b-1");
    expect(nextStepText(step!, null)).toBe("Rohith is at your door. Share code");
  });

  test("a pending 'more time' ask waits for an answer, with the server's time", () => {
    const pending = { arrive_by: "2026-08-04T10:40:00Z" } as Visit["more_time"]["pending"];
    const [step] = nextSteps(
      input({ visits: { "b-1": visit({ more_time: { pending, arriving_by: null } }) } }),
    );
    expect(step?.code).toBe("WAIT_ANSWER");
    expect(step?.at).toBe("2026-08-04T10:40:00Z");
    expect(nextStepText(step!, null)).toMatch(/^Rohith can come by .+\. Wait\?$/);
  });

  test("work submitted asks to confirm, from the visit read", () => {
    const [step] = nextSteps(input({ visits: { "b-1": visit({ status: "COMPLETION_SUBMITTED" }) } }));
    expect(step?.code).toBe("CONFIRM_WORK");
    expect(nextStepText(step!, null)).toBe("Check Rohith's work & confirm");
  });

  test("work submitted asks to confirm from the group read while the visit read loads", () => {
    const g = paidGroup([unit({ status: "BOOKED", booking_id: "b-1", booking_status: "COMPLETION_SUBMITTED", professional: ROHITH })]);
    expect(codes(nextSteps(input({ group: g })))).toEqual(["CONFIRM_WORK"]);
  });

  test("a hand-back asks for a new time, with no name", () => {
    const [step] = nextSteps(
      input({
        visits: { "b-1": visit({ status: "RECOVERY_REQUIRED", customer_choice_until: "2026-08-04T12:00:00Z" }) },
      }),
    );
    expect(step?.code).toBe("HAND_BACK_CHOICE");
    expect(step?.name).toBeNull();
    expect(nextStepText(step!, null)).toMatch(/^Choose a new time by /);
  });

  test("pay shows the total and the countdown, and links to the pay page", () => {
    const g = group({
      status: "PAYMENT_PENDING",
      recovery_action: "PAYMENT_REQUIRED",
      pending_payment: pendingPayment({ to_pay_paise: 32_800 }),
      units: [unit({ total: money(29900) }), unit({ id: "fu-2", position: 1, total: money(2900) })],
    });
    const [step] = nextSteps(input({ group: g }));
    expect(step?.code).toBe("PAY");
    expect(step?.href).toBe("/bookings/group-1/pay");
    expect(nextStepText(step!, "4:59")).toBe("Pay ₹328 within 4:59");
  });

  test("pay is gone once the hold has ended", () => {
    const g = group({ status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED" });
    expect(nextSteps(input({ group: g, holdEnded: true }))).toEqual([]);
  });

  test("replan links to the cart", () => {
    const [step] = nextSteps(input({ group: group({ status: "REPLAN_REQUIRED", recovery_action: "REPLAN" }) }));
    expect(step?.code).toBe("REPLAN");
    expect(step?.href).toBe("/cart");
    expect(nextStepText(step!, null)).toBe("Pick a new time for your visits");
  });

  test("rate only when the visit is complete and the server still has a rating to ask", () => {
    const g = paidGroup([unit({ status: "COMPLETED", booking_id: "b-1", booking_status: "COMPLETED", professional: ROHITH })]);
    const [step] = nextSteps(input({ group: g, canRate: { "b-1": true } }));
    expect(step?.code).toBe("RATE");
    expect(nextStepText(step!, null)).toBe("Rate your visit with Rohith");
    // Already rated, or the ratings read has not arrived: nothing.
    expect(nextSteps(input({ group: g, canRate: { "b-1": false } }))).toEqual([]);
    expect(nextSteps(input({ group: g }))).toEqual([]);
  });

  test("most urgent first: ARRIVED beats RATE", () => {
    const g = paidGroup([
      unit({ status: "COMPLETED", booking_id: "b-1", booking_status: "COMPLETED" }),
      unit({ id: "fu-2", position: 1, status: "BOOKED", booking_id: "b-2", booking_status: "ARRIVED" }),
    ]);
    const steps = nextSteps(input({ group: g, visits: { "b-2": visit({ status: "ARRIVED" }) }, canRate: { "b-1": true } }));
    expect(codes(steps)).toEqual(["START_CODE", "RATE"]);
  });

  test("several visits start with 'Visit n ·'", () => {
    const g = paidGroup([
      unit({ status: "BOOKED", booking_id: "b-1", booking_status: "CONFIRMED" }),
      unit({ id: "fu-2", position: 1, status: "BOOKED", booking_id: "b-2", booking_status: "COMPLETION_SUBMITTED" }),
    ]);
    const [step] = nextSteps(input({ group: g, visits: { "b-2": visit({ status: "COMPLETION_SUBMITTED" }) } }));
    expect(nextStepText(step!, null)).toBe("Visit 2 · Check Rohith's work & confirm");
  });

  test("with no name the words still make sense", () => {
    const g = paidGroup([unit({ status: "BOOKED", booking_id: "b-1", booking_status: "ARRIVED" })]);
    const noName = visit({ partner_display_name: null });
    expect(nextStepText(nextSteps(input({ group: g, visits: { "b-1": { ...noName, status: "ARRIVED" } } }))[0]!, null)).toBe(
      "Your professional is at your door. Share code",
    );
    expect(
      nextStepText(nextSteps(input({ group: g, visits: { "b-1": { ...noName, status: "COMPLETION_SUBMITTED" } } }))[0]!, null),
    ).toBe("Check the work & confirm");
  });

  test("a blank name on the visit falls back to the booked professional's name", () => {
    const g = paidGroup([unit({ status: "BOOKED", booking_id: "b-1", booking_status: "ARRIVED", professional: ROHITH })]);
    const [step] = nextSteps(input({ group: g, visits: { "b-1": visit({ status: "ARRIVED", partner_display_name: "  " }) } }));
    expect(nextStepText(step!, null)).toBe("Rohith is at your door. Share code");
  });
});

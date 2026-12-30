import { describe, expect, it } from "vitest";

import {
  claimKinds,
  claimedPaise,
  depositRows,
  inspectionProblems,
  refundStateText,
  returnChecklist,
  signedRupees,
  type RentalCharge,
  type VehicleReturn,
} from "./vehicle-return";

const charge = (kind: RentalCharge["kind"], amount: number, approved: number | null = null) =>
  ({ kind, amount_paise: amount, approved_paise: approved }) as RentalCharge;
const data = (change: Partial<VehicleReturn> = {}) =>
  ({ deposit_paise: 300000, charges: [], extra_km: 0, extra_km_paise: 1200, ...change }) as VehicleReturn;
const reading = (fuel: number, odometer = 24580) =>
  ({ fuel_percent: fuel, odometer_km: odometer }) as VehicleReturn["before"];

describe("the deposit against the charges", () => {
  it("returns what is left", () => {
    const money = depositRows(data({ charges: [charge("DAMAGE", 120000)] }));
    expect(money.total).toEqual({ label: "Refund", paise: 180000 });
    expect(money.rows.map((row) => row.paise)).toEqual([300000, -120000]);
  });

  it("uses what Operations approved", () => {
    expect(depositRows(data({ charges: [charge("DAMAGE", 120000, 60000)] })).total.paise).toBe(240000);
  });

  it("asks for what goes above the deposit", () => {
    expect(depositRows(data({ charges: [charge("DAMAGE", 380000)] })).total).toEqual({
      label: "Balance to pay",
      paise: 80000,
    });
  });

  it("writes money taken away with a minus", () => {
    expect(signedRupees(-120000)).toBe("−₹1,200");
  });
});

describe("the partner's inspection and claims", () => {
  it("offers fuel only when there is less of it", () => {
    expect(claimKinds({ before: reading(75), after: reading(50) })).toContain("FUEL");
    expect(claimKinds({ before: reading(75), after: reading(75) })).not.toContain("FUEL");
  });

  it("wants a reading no lower than at handover, and every photo", () => {
    const at = { angles: ["FRONT"], before: reading(75) };
    expect(inspectionProblems({ odometer: "100", fuel: "75" }, at, {})).toEqual(["low", "photos"]);
    expect(inspectionProblems({ odometer: "24600", fuel: "75" }, at, { FRONT: "p1" })).toEqual([]);
  });

  it("adds the extra distance to the claims", () => {
    expect(claimedPaise({ CLEANING: { amount: "500", note: "" } }, { extra_km: 10, extra_km_paise: 1200 })).toBe(62000);
  });
});

describe("what the customer reads", () => {
  it("names the refund's state", () => {
    expect(refundStateText({ refund_state: "STARTED", refund_paise: 0 })).toBe("Nothing to refund");
    expect(refundStateText({ refund_state: "FAILED", refund_paise: 100 })).toBe("Refund failed");
  });

  it("asks only for what was handed over", () => {
    expect(returnChecklist([])).not.toContain("Return the helmets");
    expect(returnChecklist(["HELMETS"])).toContain("Return the helmets");
  });
});

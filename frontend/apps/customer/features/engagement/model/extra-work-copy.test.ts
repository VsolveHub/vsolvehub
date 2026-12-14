import { describe, expect, it } from "vitest";
import type { AmendmentLineView } from "../adapters";
import { extraWorkLine } from "./extra-work-copy";

const line: AmendmentLineView = { position: 1, title: "floor_above_first_per_worker_day: 1 worker-days", quantity: 1, amountLabel: "₹50", removesScope: false, kind: "LABOUR_DAY" };

describe("extra-work display copy", () => {
  it("uses a readable add-on title and the frozen rate without repricing", () => {
    expect(extraWorkLine(line, [{ code: "floor_above_first_per_worker_day", amountLabel: "₹50" }])).toEqual({ title: "Work above the first floor", detail: "1 worker-day × ₹50", isAddOn: true });
  });
  it("does not invent a rate when the frozen card is unavailable", () => {
    expect(extraWorkLine({ ...line, quantity: 2 }).detail).toBe("2 worker-days");
  });
  it("preserves overtime descriptions rather than labelling them as add-ons", () => {
    const overtime = "Overtime: 2 workers x 4 hours";
    expect(extraWorkLine({ ...line, title: overtime })).toEqual({ title: overtime, detail: null, isAddOn: false });
  });
  it("humanizes a new server add-on without assuming it is a known service", () => {
    expect(extraWorkLine({ ...line, title: "special_access_per_worker_day: 1 worker-days" }).title).toBe("Special access");
  });
});

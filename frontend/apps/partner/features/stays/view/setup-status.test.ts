import { describe, expect, it } from "vitest";

import type { StayProperty } from "../queries";
import { setupGaps } from "./setup-status";

const property = (policy: object | undefined, counts: Record<string, number>) =>
  ({
    structured_fields: policy ? { stay_platform: policy } : {},
    units: [{ name: "Single Room", rooms: Object.entries(counts).map(([number, space_count]) => ({ number, space_count })) }],
  }) as unknown as StayProperty;

describe("setupGaps", () => {
  it("leaves an enquiry listing that never started online setup alone", () => {
    expect(setupGaps(property(undefined, { "1": 0 }))).toBeNull();
  });

  it("lists rooms without a price in room-number order and flags the settings", () => {
    const gaps = setupGaps(property({ display_period: "MONTH" }, { "Room 10": 0, "Room 2": 0, "1": 1 }));
    expect(gaps?.unpriced.map(({ room }) => room.number)).toEqual(["Room 2", "Room 10"]);
    expect(gaps?.settingsPending).toBe(true);
  });

  it("is clear once every room is priced and booking is on", () => {
    expect(setupGaps(property({ enabled: true }, { "1": 2 }))).toEqual({ unpriced: [], settingsPending: false });
  });
});

import { RATE_REMINDER_MS, homeTabFor, tripToRate } from "./after-trip";
import type { RideHistoryRow } from "./queries";

const NOW = new Date("2026-12-28T12:00:00Z");

function row(extra: Partial<RideHistoryRow> = {}): RideHistoryRow {
  return {
    id: "r1",
    kind: "RIDE",
    state: "COMPLETED",
    completed_at: "2026-12-28T10:00:00Z",
    captain: { name: "Ravi Kumar" },
    my_rating: null,
    ...extra,
  } as RideHistoryRow;
}

describe("where a finished trip goes back to", () => {
  it("is the Pick up & Drop home's tab for its kind", () => {
    expect(homeTabFor("RIDE")).toBe("RIDE");
    expect(homeTabFor("PARCEL")).toBe("PARCEL");
    expect(homeTabFor("RENTAL")).toBe("RENTAL");
    expect(homeTabFor("OUTSTATION")).toBe("OUTSTATION");
    expect(homeTabFor(undefined)).toBe("RIDE");
  });
});

describe("the trip the home asks the rider to rate", () => {
  it("is the newest completed trip with a captain and no rating", () => {
    const rows = [row({ id: "open", state: "IN_TRIP" }), row({ id: "new" }), row({ id: "old" })];
    expect(tripToRate(rows, NOW, null)?.id).toBe("new");
  });

  it("is none once rated, waved away, without a captain or older than 3 days", () => {
    expect(tripToRate([row({ my_rating: 4 })], NOW, null)).toBeNull();
    expect(tripToRate([row()], NOW, "r1")).toBeNull();
    expect(tripToRate([row({ captain: null })], NOW, null)).toBeNull();
    const old = new Date(NOW.getTime() - RATE_REMINDER_MS - 60_000).toISOString();
    expect(tripToRate([row({ completed_at: old })], NOW, null)).toBeNull();
  });

  it("never brings up an older trip when the newest one is rated", () => {
    expect(tripToRate([row({ id: "new", my_rating: 5 }), row({ id: "old" })], NOW, null)).toBeNull();
  });
});

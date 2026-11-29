import { bookableTimes } from "./later";
import { outstationRowText } from "./outstation";

describe("an outstation row", () => {
  it("shows the billed km one way, and the days for a round trip", () => {
    expect(outstationRowText({ billed_km: 145, days: null, round_trip: false })).toBe("145 km");
    expect(outstationRowText({ billed_km: 500, days: 2, round_trip: true })).toBe("500 km · 2 days");
    expect(outstationRowText({ billed_km: 250, days: 1, round_trip: true })).toBe("250 km · 1 day");
  });

  it("is nothing for a quote that is not outstation", () => {
    expect(outstationRowText({ billed_km: null })).toBeNull();
    expect(outstationRowText({})).toBeNull();
  });
});

describe("return times", () => {
  it("count from the leave time, not from now", () => {
    const leave = new Date(2026, 11, 2, 6, 0);
    const limits = { min_minutes: 15, max_days: 7, step_minutes: 15 };

    const times = bookableTimes(leave, leave, limits);

    expect(times[0]).toEqual(new Date(2026, 11, 2, 6, 15));
  });
});

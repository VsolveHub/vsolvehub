import { bookableDays, bookableTimes, dayLabel, timeLabel, whenLabel } from "./later";
import { rideTabs } from "./ride-tabs";

const LIMITS = { min_minutes: 60, max_days: 7, step_minutes: 15 };
/** Saturday 28 November 2026, 10:07 on the phone's own clock. */
const NOW = new Date(2026, 10, 28, 10, 7);

describe("the times that can be booked", () => {
  it("starts an hour from now, rounded up to the next quarter", () => {
    const times = bookableTimes(NOW, NOW, LIMITS);

    expect(times[0]).toEqual(new Date(2026, 10, 28, 11, 15));
    expect(times[1]).toEqual(new Date(2026, 10, 28, 11, 30));
    expect(times.at(-1)).toEqual(new Date(2026, 10, 28, 23, 45));
  });

  it("gives a later day all its times, from midnight", () => {
    const times = bookableTimes(new Date(2026, 10, 30), NOW, LIMITS);

    expect(times[0]).toEqual(new Date(2026, 10, 30, 0, 0));
    expect(times).toHaveLength(96);
  });

  it("stops seven days from now", () => {
    const times = bookableTimes(new Date(2026, 11, 5), NOW, LIMITS);

    expect(times.at(-1)).toEqual(new Date(2026, 11, 5, 10, 0));
  });

  it("offers today and the next seven days", () => {
    const days = bookableDays(NOW, LIMITS);

    expect(days).toHaveLength(8);
    expect(days[0]).toEqual(new Date(2026, 10, 28));
    expect(days.at(-1)).toEqual(new Date(2026, 11, 5));
  });

  it("leaves out today when the lead time runs past midnight", () => {
    const late = new Date(2026, 10, 28, 23, 30);

    expect(bookableDays(late, LIMITS)[0]).toEqual(new Date(2026, 10, 29));
  });
});

describe("how a time is written", () => {
  it("names days and times plainly", () => {
    expect(dayLabel(new Date(2026, 10, 28), NOW)).toBe("Today");
    expect(dayLabel(new Date(2026, 10, 29), NOW)).toBe("Tomorrow");
    expect(dayLabel(new Date(2026, 10, 30), NOW)).toBe("Mon 30");
    expect(timeLabel(new Date(2026, 10, 29, 0, 0))).toBe("12:00 AM");
    expect(timeLabel(new Date(2026, 10, 29, 12, 5))).toBe("12:05 PM");
    expect(whenLabel(new Date(2026, 10, 29, 5, 45))).toBe("Sun 29 · 5:45 AM");
  });
});

describe("the tabs", () => {
  it("shows each tab only where it can be booked", () => {
    expect(rideTabs({ rental: [{}], outstation: ["CAB"] }, "RIDE")).toEqual(["RIDE", "RENTAL", "OUTSTATION"]);
    expect(rideTabs({ rental: [], outstation: ["CAB"] }, "RIDE")).toEqual(["RIDE", "OUTSTATION"]);
  });

  it("has no tab bar with nothing else to offer, before the answer, or for a parcel", () => {
    expect(rideTabs({ rental: [], outstation: [] }, "RIDE")).toEqual([]);
    expect(rideTabs(undefined, "RIDE")).toEqual([]);
    expect(rideTabs({ rental: [{}], outstation: ["CAB"] }, "PARCEL")).toEqual([]);
  });
});

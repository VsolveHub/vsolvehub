import { aheadText, bookableDays, bookableTimes, dayLabel, timeLabel, timeOnDay, tripTime, weekdayLabel, whenLabel } from "./later";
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

  it("writes a trip's time with its date, and the year only for another year", () => {
    expect(tripTime(new Date(2026, 10, 11, 15, 30), NOW)).toBe("11 Nov, 3:30 PM");
    expect(tripTime(new Date(2025, 11, 20, 9, 5), NOW)).toBe("20 Dec 2025, 9:05 AM");
  });

  it("tops each day card with Today or the weekday", () => {
    expect(weekdayLabel(new Date(2026, 10, 28), NOW)).toBe("Today");
    expect(weekdayLabel(new Date(2026, 10, 29), NOW)).toBe("Sun");
    expect(weekdayLabel(new Date(2026, 10, 30), NOW)).toBe("Mon");
  });

  it("says how far ahead, from the server's limits", () => {
    expect(aheadText(LIMITS)).toBe("Available every 15 minutes, from 1 hour to 7 days ahead.");
    expect(aheadText({ min_minutes: 30, max_days: 1, step_minutes: 10 })).toBe(
      "Available every 10 minutes, from 30 minutes to 1 day ahead.",
    );
    expect(aheadText({ min_minutes: 120, max_days: 3, step_minutes: 1 })).toBe(
      "Available every 1 minute, from 2 hours to 3 days ahead.",
    );
  });
});

describe("changing day", () => {
  it("keeps the same clock time when the new day has it", () => {
    const before = new Date(2026, 10, 28, 18, 30);

    expect(timeOnDay(new Date(2026, 10, 30), before, NOW, LIMITS)).toEqual(new Date(2026, 10, 30, 18, 30));
  });

  it("takes the day's first time when it does not", () => {
    // Today starts at 11:15, so 9:00 is gone; the last day ends at 10:00, so 22:00 is not on it.
    const early = new Date(2026, 10, 30, 9, 0);

    expect(timeOnDay(new Date(2026, 10, 28), early, NOW, LIMITS)).toEqual(new Date(2026, 10, 28, 11, 15));
    expect(timeOnDay(new Date(2026, 11, 5), new Date(2026, 10, 30, 22, 0), NOW, LIMITS)).toEqual(
      new Date(2026, 11, 5, 0, 0),
    );
  });

  it("takes the first time with nothing chosen yet", () => {
    expect(timeOnDay(new Date(2026, 10, 29), null, NOW, LIMITS)).toEqual(new Date(2026, 10, 29, 0, 0));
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

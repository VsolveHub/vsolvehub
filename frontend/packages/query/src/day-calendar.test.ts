import { describe, expect, it } from "vitest";

import { addDays, addMonths, dayNumber, monthCells, shortDay, weekdayOf } from "./day-calendar";

describe("day calendar", () => {
  it("crosses months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
  });

  it("lays a month out in whole weeks from Sunday", () => {
    const cells = monthCells("2027-01"); // 1 January 2027 is a Friday.
    expect(cells.indexOf("2027-01-01")).toBe(5);
    expect(cells.length % 7).toBe(0);
    expect(cells.filter(Boolean)).toHaveLength(31);
  });

  it("counts weekdays from Monday, as the server does", () => {
    expect(weekdayOf("2027-01-04")).toBe(0);
    expect(weekdayOf("2027-01-03")).toBe(6);
    expect(dayNumber("2027-01-04")).toBe(4);
    expect(shortDay("2027-01-14")).toBe("14 Jan");
  });
});

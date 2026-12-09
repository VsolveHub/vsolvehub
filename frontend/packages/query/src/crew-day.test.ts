import { describe, expect, it } from "vitest";

import { crewComesLine, liveDayHeading, realDays, toDayState } from "./crew-day";

describe("which day the hub calls today", () => {
  it("says Today only on the day itself", () => {
    expect(liveDayHeading("today", "Wed, 9 Dec", "Day 1")).toBe("Today · Wed, 9 Dec");
  });

  it("says Next, not Today, for a day that has not started", () => {
    expect(liveDayHeading("upcoming", "Thu, 10 Dec", "Day 2")).toBe("Next · Thu, 10 Dec");
  });

  it("does not call a day that has passed today", () => {
    expect(liveDayHeading("past", "Mon, 7 Dec", "Day 1")).toBe("Open · Mon, 7 Dec");
  });

  it("falls back to the day's own label when the server sent no state or no date", () => {
    expect(liveDayHeading(null, "Thu, 10 Dec", "Day 2")).toBe("Thu, 10 Dec");
    expect(liveDayHeading("upcoming", null, "Day 2")).toBe("Next · Day 2");
  });

  it("tells the customer when the crew comes instead of offering arrival buttons", () => {
    expect(crewComesLine("Thu, 10 Dec")).toBe("Your crew comes on Thu, 10 Dec");
    expect(crewComesLine(null)).toBe("Your crew comes on the day you booked.");
  });

  it("reads only the three states the server publishes", () => {
    expect(toDayState("upcoming")).toBe("upcoming");
    expect(toDayState("today")).toBe("today");
    expect(toDayState("past")).toBe("past");
    expect(toDayState("")).toBeNull();
    expect(toDayState(null)).toBeNull();
    expect(toDayState(undefined)).toBeNull();
    expect(toDayState("tomorrow")).toBeNull();
  });
});

describe("day chips", () => {
  it("shows only the days that were booked, never a cancelled extra", () => {
    const stages = [
      { stageId: "d1", status: "FUNDED" },
      { stageId: "d2", status: "PENDING" },
      { stageId: "extra", status: "CANCELLED" },
    ];
    expect(realDays(stages).map((day) => day.stageId)).toEqual(["d1", "d2"]);
  });
});

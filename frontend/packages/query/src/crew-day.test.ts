import { ApiRequestError } from "@vsolve/api-client";
import { describe, expect, it } from "vitest";

import {
  CREW_PHONE_DIGITS,
  EXTRA_HOURS_MAX,
  EXTRA_HOURS_QUICK,
  clampExtraHours,
  crewComesLine,
  crewPhoneDigits,
  crewPhoneE164,
  crewPhoneProblem,
  extraHoursChoice,
  groupDayRates,
  liveDayHeading,
  realDays,
  toDayState,
} from "./crew-day";
import { isShiftDayNotStarted, shiftDayStartsOn } from "./m2-engagement-customer";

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

describe("extra hours", () => {
  it("offers None, 1, 2 and 3 as quick answers and stops at the server's twelve", () => {
    expect(EXTRA_HOURS_QUICK).toEqual([0, 1, 2, 3]);
    expect(EXTRA_HOURS_MAX).toBe(12);
  });

  it("never lets a value past what the server accepts", () => {
    expect(clampExtraHours(13)).toBe(12);
    expect(clampExtraHours(-2)).toBe(0);
    expect(clampExtraHours(Number.NaN)).toBe(0);
    expect(clampExtraHours(2.9)).toBe(2);
  });

  it("lights the More chip once the hours pass three, or while the stepper is open", () => {
    expect(extraHoursChoice(0, false)).toBe("0");
    expect(extraHoursChoice(3, false)).toBe("3");
    expect(extraHoursChoice(5, false)).toBe("more");
    expect(extraHoursChoice(2, true)).toBe("more");
  });
});

describe("a crew member's phone number", () => {
  it("keeps only numbers, at most ten of them", () => {
    expect(crewPhoneDigits("98765-43210")).toBe("9876543210");
    expect(crewPhoneDigits("98 76 54 32 10 99")).toBe("9876543210");
    expect(crewPhoneDigits("abc")).toBe("");
    expect(CREW_PHONE_DIGITS).toBe(10);
  });

  it("reads a pasted number with its country code or trunk zero as the ten digits it means", () => {
    expect(crewPhoneDigits("+91 98765 43210")).toBe("9876543210");
    expect(crewPhoneDigits("919876543210")).toBe("9876543210");
    expect(crewPhoneDigits("09876543210")).toBe("9876543210");
  });

  it("must start with 6, 7, 8 or 9 and be exactly ten digits", () => {
    expect(crewPhoneProblem("")).toBe("empty");
    expect(crewPhoneProblem("5876543210")).toBe("bad_start");
    expect(crewPhoneProblem("98765")).toBe("too_short");
    expect(crewPhoneProblem("9876543210")).toBeNull();
    expect(crewPhoneProblem("6000000000")).toBeNull();
  });

  it("is sent as +91 and the digits", () => {
    expect(crewPhoneE164("9876543210")).toBe("+919876543210");
  });
});

describe("groupDayRates", () => {
  it("groups by trade and keeps the server's order", () => {
    const groups = groupDayRates([
      { trade_name: "Event staff", area: "Madhapur" },
      { trade_name: "Painters", area: "Madhapur" },
      { trade_name: "Event staff", area: "Gachibowli" },
    ]);

    expect(groups.map((group) => group.trade)).toEqual(["Event staff", "Painters"]);
    expect(groups[0]?.rows.map((row) => row.area)).toEqual(["Madhapur", "Gachibowli"]);
  });

  it("is empty when there are no rates", () => {
    expect(groupDayRates([])).toEqual([]);
  });
});

describe("a day tapped before it starts", () => {
  const refusal = (details: unknown) =>
    new ApiRequestError(409, {
      code: "m2_shift_day_not_started",
      message: "This day starts on Fri, 11 Dec.",
      details,
      retryable: false,
      request_id: "req_1",
    });

  it("is recognised by its own code, with the date it starts", () => {
    const error = refusal({ starts_on: "2026-12-11" });
    expect(isShiftDayNotStarted(error)).toBe(true);
    expect(shiftDayStartsOn(error)).toBe("2026-12-11");
  });

  it("gives no date for another refusal or a missing one", () => {
    const other = new ApiRequestError(409, {
      code: "m2_stage_transition_not_allowed",
      message: "No.",
      details: { starts_on: "2026-12-11" },
      retryable: false,
      request_id: null,
    });
    expect(isShiftDayNotStarted(other)).toBe(false);
    expect(shiftDayStartsOn(other)).toBeNull();
    expect(shiftDayStartsOn(refusal(null))).toBeNull();
    expect(shiftDayStartsOn(new Error("boom"))).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { accountClosedMessage, deletionDate, pendingDeletionMessage } from "./account-deletion";

describe("the deletion date", () => {
  it("is read in India's time zone", () => {
    // 20:00 UTC is already the next day in India.
    expect(deletionDate("2026-12-18T20:00:00Z")).toBe("19 Dec 2026");
  });

  it("is promised as the earliest date, never an exact one", () => {
    expect(accountClosedMessage("2026-12-18T06:30:00Z")).toContain("on or after 18 Dec 2026");
  });
});

describe("a deletion that is still open", () => {
  it("gives the date while it is scheduled", () => {
    expect(
      pendingDeletionMessage({ status: "RECEIVED", scheduled_for: "2026-12-18T06:30:00Z" }),
    ).toBe("Your account will be deleted on or after 18 Dec 2026.");
  });

  it("says it is on hold instead of promising a date that has stopped counting", () => {
    expect(
      pendingDeletionMessage({ status: "IN_REVIEW", scheduled_for: "2026-12-18T06:30:00Z" }),
    ).toMatch(/on hold/);
  });
});

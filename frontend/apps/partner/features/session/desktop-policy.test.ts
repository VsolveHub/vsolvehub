import { describe, expect, it } from "vitest";

import { isPhoneOnlyTrack, jobDesktopRoutes } from "./desktop-policy";

describe("desktop job review", () => {
  it("limits field access to the job overview and the exact day record", () => {
    const job = "/work/jobs/job-1";
    const day = job + "/days/day-2";
    expect(jobDesktopRoutes(job).overview).toBe(true);
    expect(jobDesktopRoutes(day + "/").day).toBe(true);
    expect(jobDesktopRoutes(day + "/crew")).toEqual({
      overview: false, day: false, crewDayHref: day,
    });
    for (const path of [day + "/edit", job + "/stages/stage-1", "/work/jobs", "/payouts"]) {
      expect(jobDesktopRoutes(path)).toMatchObject({ overview: false, day: false });
    }
  });
});

describe("which partners get the workspace on a computer", () => {
  it("lets stay hosts, rental owners and employers work from a desk", () => {
    expect(isPhoneOnlyTrack("STAY_HOST")).toBe(false);
    expect(isPhoneOnlyTrack("RENTAL_OWNER")).toBe(false);
    expect(isPhoneOnlyTrack("EMPLOYER")).toBe(false);
  });

  it("keeps field partners on their phone, and an unknown track too", () => {
    expect(isPhoneOnlyTrack("SERVICES")).toBe(true);
    expect(isPhoneOnlyTrack(undefined)).toBe(true);
    expect(isPhoneOnlyTrack("SOMETHING_NEW")).toBe(true);
  });
});

import { describe, expect, it } from "vitest";

import {
  activeJobFilterCount,
  isLiveApplication,
  jobCategoryKey,
  jobEmploymentType,
  jobExperience,
  jobFilterParams,
  jobLocation,
  jobPay,
  jobPayLine,
  jobShift,
  jobSortParam,
  jobWorkMode,
} from "./job-board";

describe("isLiveApplication", () => {
  it("drops withdrawn and expired applications, so the job can be applied to again", () => {
    expect(isLiveApplication({ status: "SUBMITTED" })).toBe(true);
    expect(isLiveApplication({ status: "WITHDRAWN" })).toBe(false);
    expect(isLiveApplication({ status: "EXPIRED" })).toBe(false);
  });
});

describe("job pay", () => {
  it("shows the numeric salary when the server leaves salary_display empty", () => {
    const row = {
      salary_min_paise: 120000000,
      salary_max_paise: 180000000,
      salary_period: "YEARLY",
      salary_display: "",
    };

    expect(jobPay(row)).toEqual({ amount: "₹12,00,000 – ₹18,00,000", period: "year" });
    expect(jobPayLine(row)).toBe("₹12,00,000 – ₹18,00,000/yr");
  });

  it("never assumes a period, and is null when nothing was published", () => {
    expect(jobPay({ salary_min_paise: 1500000 })?.period).toBeNull();
    expect(jobPay({ salary_display: "25000 - 45000" })?.amount).toBe("₹25,000 - ₹45,000");
    expect(jobPayLine({})).toBeNull();
  });
});

describe("job facts", () => {
  it("leaves out what the employer did not say", () => {
    for (const fact of [jobLocation, jobExperience, jobWorkMode, jobEmploymentType, jobShift]) {
      expect(fact({})).toBeNull();
    }
  });

  it("labels server codes and older free text alike", () => {
    expect(jobExperience({ experience_band: "5_PLUS" })).toBe("5+ years");
    expect(jobWorkMode({ work_mode: "WORK_FROM_HOME" })).toBe("Work from home");
    expect(jobEmploymentType({ structured_fields: { role_type: "Full-Time" } })).toBe("Full time");
    expect(jobShift({ structured_fields: { shift: "Day" } })).toBe("Day shift");
  });
});

describe("job categories, filters and sort", () => {
  it("groups a job by its category and title", () => {
    expect(jobCategoryKey("", "Lead QA Engineer")).toBe("it");
    expect(jobCategoryKey("", "Tally Operator")).toBe("finance");
  });

  it("sends every ticked choice and counts only what is on", () => {
    const filters = { workModes: ["ON_SITE", "FIELD"], employmentTypes: [], minSalary: 2000000 };

    expect(jobFilterParams(filters)).toEqual({
      work_mode: "ON_SITE,FIELD",
      employment_type: "",
      min_salary: 2000000,
    });
    expect(activeJobFilterCount(filters)).toBe(3);
  });

  it("sends the pay sort the server understands", () => {
    expect(jobSortParam("pay")).toBe("salary_high");
    expect(jobSortParam("latest")).toBe("latest");
  });
});

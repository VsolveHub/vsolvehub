import { describe, expect, it } from "vitest";

import {
  changeValueText,
  validateContactPlanDraft,
} from "./stay-monetisation";

const draft = {
  code: "smart-search",
  name: "Smart Search",
  price: "99",
  credits: "5",
  days: "30",
  isActive: true,
};

describe("guest contact plan form", () => {
  it("builds the body in paise", () => {
    expect(validateContactPlanDraft(draft, true)).toEqual({
      body: {
        code: "smart-search",
        name: "Smart Search",
        price_paise: 9900,
        credits: 5,
        validity_days: 30,
        is_active: true,
      },
    });
  });

  it("refuses a bad code only when creating", () => {
    expect(
      "error" in
        validateContactPlanDraft({ ...draft, code: "smart search" }, true),
    ).toBe(true);
    expect(
      "body" in
        validateContactPlanDraft({ ...draft, code: "smart search" }, false),
    ).toBe(true);
  });

  it("refuses a free plan, no owners or no days", () => {
    expect(
      "error" in validateContactPlanDraft({ ...draft, price: "0" }, false),
    ).toBe(true);
    expect(
      "error" in validateContactPlanDraft({ ...draft, credits: "0" }, false),
    ).toBe(true);
    expect(
      "error" in validateContactPlanDraft({ ...draft, days: "" }, false),
    ).toBe(true);
  });
});

it("shows history values as people read them", () => {
  expect(changeValueText("price_paise", 19900)).toContain("199");
  expect(changeValueText("gst_rate_bps", 1800)).toBe("18%");
  expect(changeValueText("gst_enabled", false)).toBe("No");
  expect(changeValueText("annual_price_paise", null)).toBe("—");
});

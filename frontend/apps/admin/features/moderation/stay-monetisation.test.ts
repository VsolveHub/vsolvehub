import { describe, expect, it } from "vitest";

import {
  changeValueText,
  validateContactPlanDraft,
  validateRules,
  type RulesDraft,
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

describe("stays rules form", () => {
  const rules: RulesDraft = {
    free: "2",
    daily: "20",
    properties: "1",
    rooms: "2",
    grace: "0",
    trialPlan: "plan-1",
    trialDays: "30",
    gstOn: true,
    gstRate: "18",
    slotPrice: "299",
    slotDays: "30",
    shortPrice: "99",
    shortDays: "7",
  };

  it("builds the body, allowing 0 grace days, GST in basis points", () => {
    expect(validateRules(rules)).toEqual({
      body: {
        free_contacts: 2,
        free_property_limit: 1,
        free_room_limit: 2,
        grace_days: 0,
        trial_days: 30,
        featured_short_price_paise: 9900,
        featured_short_days: 7,
        daily_unlock_limit: 20,
        featured_slot_price_paise: 29900,
        featured_slot_days: 30,
        gst_enabled: true,
        gst_rate_bps: 1800,
        trial_plan: "plan-1",
      },
    });
  });

  it("sends no trial plan when none is picked", () => {
    const checked = validateRules({ ...rules, trialPlan: "" });
    expect("body" in checked && checked.body.trial_plan).toBe(null);
  });

  it("refuses a GST rate above 50% and a zero featured option", () => {
    expect("error" in validateRules({ ...rules, gstRate: "60" })).toBe(true);
    expect("error" in validateRules({ ...rules, slotDays: "0" })).toBe(true);
    expect("error" in validateRules({ ...rules, shortPrice: "0" })).toBe(true);
  });

  it("shows history values as people read them", () => {
    expect(changeValueText("price_paise", 19900)).toContain("199");
    expect(changeValueText("gst_rate_bps", 1800)).toBe("18%");
    expect(changeValueText("gst_enabled", false)).toBe("No");
    expect(changeValueText("annual_price_paise", null)).toBe("—");
  });
});

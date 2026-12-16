import { describe, expect, it } from "vitest";

import { validatePlanDraft, type Draft } from "./stay-plans";

const draft: Draft = {
  code: "pro-monthly",
  name: "Pro",
  price: "499",
  quarterly: "1197",
  annual: "",
  durationDays: "30",
  maxProperties: "0",
  maxRooms: "30",
  featuredSlots: "2",
  details: "",
  isActive: true,
};

describe("host plan form", () => {
  it("builds the body in paise", () => {
    const checked = validatePlanDraft(draft, true);
    expect(checked).toEqual({
      body: {
        code: "pro-monthly",
        name: "Pro",
        price_paise: 49900,
        quarterly_price_paise: 119700,
        annual_price_paise: null,
        duration_days: 30,
        max_properties: 0,
        max_rooms: 30,
        included_featured_slots: 2,
        details: "",
        is_active: true,
      },
    });
  });

  it("refuses a bad code only when creating", () => {
    expect("error" in validatePlanDraft({ ...draft, code: "pro monthly" }, true)).toBe(true);
    expect("body" in validatePlanDraft({ ...draft, code: "pro monthly" }, false)).toBe(true);
  });

  it("refuses a missing price or zero days", () => {
    expect(validatePlanDraft({ ...draft, price: "" }, false)).toEqual({
      error: "Type the price in rupees, for example 499.",
    });
    expect("error" in validatePlanDraft({ ...draft, durationDays: "0" }, false)).toBe(true);
  });

  it("refuses a missing featured slot count", () => {
    expect("error" in validatePlanDraft({ ...draft, featuredSlots: "" }, false)).toBe(true);
  });

  it("refuses a 3-month price that is not a number, and a missing room count", () => {
    expect("error" in validatePlanDraft({ ...draft, quarterly: "abc" }, false)).toBe(true);
    expect("error" in validatePlanDraft({ ...draft, maxRooms: "" }, false)).toBe(true);
  });
});

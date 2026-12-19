import { describe, expect, it } from "vitest";

import { offeredPeriods, planItems, plusGst, priceFor, usageText } from "./plan-panel";

const t = (key: string, params?: Record<string, unknown>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

function price(period: "MONTHLY" | "QUARTERLY" | "ANNUAL", base: number, days: number) {
  const gst = Math.round((base * 1800) / 10000);
  return { period, days, base_paise: base, gst_rate_bps: 1800, gst_paise: gst, total_paise: base + gst };
}

const starter = {
  id: "starter",
  code: "starter",
  name: "Starter",
  price_paise: 19900,
  max_properties: 1,
  max_rooms: 10,
  included_featured_slots: 0,
  capabilities: ["photos_videos"],
  period_prices: [price("MONTHLY", 19900, 30), price("QUARTERLY", 59700, 90)],
} as never;

const premium = {
  id: "premium",
  code: "premium",
  name: "Premium",
  price_paise: 69900,
  max_properties: 0,
  max_rooms: 0,
  included_featured_slots: 1,
  capabilities: ["featured_listing", "priority_listing"],
  period_prices: [price("MONTHLY", 69900, 30), price("ANNUAL", 699000, 365)],
} as never;

describe("owner plan picker", () => {
  it("prices a period with its GST, and nothing for a period not sold", () => {
    expect(priceFor(starter, "MONTHLY")).toMatchObject({ base_paise: 19900, gst_paise: 3582, total_paise: 23482 });
    expect(priceFor(starter, "ANNUAL")).toBeUndefined();
  });

  it("offers only the periods some plan is sold for, monthly first", () => {
    expect(offeredPeriods([starter])).toEqual(["MONTHLY", "QUARTERLY"]);
    expect(offeredPeriods([starter, premium])).toEqual(["MONTHLY", "QUARTERLY", "ANNUAL"]);
  });

  it("lists limits, priority and included featured listings", () => {
    const items = planItems(premium, t as never);
    expect(items).toContain("stays.plans.benefit.unlimitedProperties");
    expect(items).toContain("stays.plans.benefit.unlimitedRooms");
    expect(items).toContain("stays.plans.benefit.priority");
    expect(items.some((item) => item.startsWith("stays.plans.benefit.featuredIncluded"))).toBe(true);
    expect(planItems(starter, t as never)).not.toContain("stays.plans.benefit.priority");
  });

  it("shows properties and rooms used against the limits", () => {
    const text = usageText(
      { usage: { active_properties: 1, property_limit: 1, active_rooms: 2, room_limit: null } } as never,
      t as never,
    );
    expect(text).toContain("stays.plans.usageLimited");
    expect(text).toContain("stays.plans.roomsUnlimited");
  });

  it("shows the price before GST with + GST, never the GST amount or rate", () => {
    const say = ((key: string) => (key === "stays.plans.gstNote" ? "+ GST" : key)) as never;
    expect(plusGst(price("MONTHLY", 9900, 7), say)).toBe("₹99 + GST");
    expect(plusGst({ base_paise: 9900, gst_paise: 0 }, say)).toBe("₹99");
  });
});

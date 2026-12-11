import { createTranslator } from "@vsolve/ui";
import { describe, expect, it } from "vitest";

import { catalogs } from "@/i18n/catalogs";

import { isOfferLive, mixTotals, perHeadDayLine } from "./offer-state";
import type { CrewOffer } from "./offer-state";

const { t } = createTranslator("en-IN", catalogs["en-IN"]);

describe("what the ringing crew offer says", () => {
  it("shows a per-person day figure only when the server's figure divides exactly", () => {
    expect(perHeadDayLine(t, { leadDayReceiptPaise: 425_000, headcount: 5 })).toBe(
      "₹850 per person per day",
    );
    // ₹4,250 across 3 people is ₹1,416.67 each, which is not a figure the lead can check.
    expect(perHeadDayLine(t, { leadDayReceiptPaise: 425_000, headcount: 3 })).toBeNull();
    expect(perHeadDayLine(t, { leadDayReceiptPaise: 425_000, headcount: 0 })).toBeNull();
  });

  it("adds the men and women across roles from the server's per-role numbers", () => {
    expect(
      mixTotals([
        { role_code: "setup", role_label: "Setup", men: 3, women: 0, total: 3 },
        { role_code: "serve", role_label: "Serving", men: 1, women: 4, total: 5 },
      ]),
    ).toEqual({ men: 4, women: 4 });
    expect(mixTotals([])).toEqual({ men: 0, women: 0 });
  });

  it("treats an offer as live only while invited and before its deadline", () => {
    const offer = {
      status: "INVITED",
      responds_by: "2026-12-10T10:02:00Z",
    } as CrewOffer;
    expect(isOfferLive(offer, "2026-12-10T10:00:00Z")).toBe(true);
    expect(isOfferLive(offer, "2026-12-10T10:02:01Z")).toBe(false);
    expect(isOfferLive({ ...offer, status: "ACCEPTED" }, "2026-12-10T10:00:00Z")).toBe(false);
  });
});

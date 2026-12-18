import { describe, expect, it } from "vitest";

import { EMPTY_EXTRA_FILTERS, extraFilterCount, extraFilterParams } from "./model";
import { gstLine } from "./view/contact-owner-card";

describe("stay extra filters", () => {
  it("sends nothing when no extra filter is on", () => {
    expect(extraFilterParams(EMPTY_EXTRA_FILTERS)).toEqual({
      layout: undefined,
      furnishing: undefined,
      attached_bathroom: undefined,
      amenities: undefined,
      available_now: undefined,
    });
    expect(extraFilterCount(EMPTY_EXTRA_FILTERS)).toBe(0);
  });

  it("sends each chosen filter, amenities joined by commas, and counts them", () => {
    const extras = {
      layout: "1 BHK",
      furnishing: "semi" as const,
      attachedBathroom: true,
      availableNow: true,
      amenities: ["wifi", "parking"],
    };
    expect(extraFilterParams(extras)).toEqual({
      layout: "1 BHK",
      furnishing: "semi",
      attached_bathroom: true,
      amenities: "wifi,parking",
      available_now: true,
    });
    expect(extraFilterCount(extras)).toBe(6);
  });
});

describe("contact package price", () => {
  it("says + GST without the amount or rate, and nothing when GST is off", () => {
    expect(gstLine({ base_paise: 9900, gst_paise: 1782 })).toBe("₹99 + GST");
    expect(gstLine({ base_paise: 9900, gst_paise: 0 })).toBe("₹99");
  });
});

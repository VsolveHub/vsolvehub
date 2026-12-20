import { describe, expect, it } from "vitest";

import { EMPTY_EXTRA_FILTERS, extraFilterCount, extraFilterParams } from "./model";
import { gstLine } from "./view/contact-owner-card";

describe("stay extra filters", () => {
  it("sends shared bathroom, rules, stay length and radius, and counts each", () => {
    const extras = {
      ...EMPTY_EXTRA_FILTERS,
      sharedBathroom: true,
      rules: ["pets", "no_curfew"],
      stayLength: "MONTH" as const,
      radiusKm: 5,
    };
    expect(extraFilterParams(extras)).toEqual({
      attached_bathroom: false,
      rules: "pets,no_curfew",
      stay_length: "MONTH",
      radius_km: 5,
    });
    expect(extraFilterCount(extras)).toBe(5);
  });

  it("never sends an unset filter, so the page's own AC and meals choices stand", () => {
    expect(Object.keys(extraFilterParams(EMPTY_EXTRA_FILTERS))).toEqual([]);
  });

  it("sends nothing when no extra filter is on", () => {
    expect(extraFilterParams(EMPTY_EXTRA_FILTERS)).toEqual({
      layout: undefined,
      furnishing: undefined,
      attached_bathroom: undefined,
      amenities: undefined,
      available_now: undefined,
      sharing_count: undefined,
      floor: undefined,
      check_in: undefined,
      check_out: undefined,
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
      sharing_count: undefined,
      floor: undefined,
      check_in: undefined,
      check_out: undefined,
    });
    expect(extraFilterCount(extras)).toBe(6);
  });

  it("sends room sharing, floor and dates, counting the dates once", () => {
    const extras = {
      ...EMPTY_EXTRA_FILTERS,
      sharing: 4,
      floor: "ground" as const,
      checkIn: "2027-01-10",
      checkOut: "2027-02-10",
    };
    expect(extraFilterParams(extras)).toMatchObject({
      sharing_count: 4,
      floor: "ground",
      check_in: "2027-01-10",
      check_out: "2027-02-10",
    });
    expect(extraFilterCount(extras)).toBe(3);
  });

  it("drops a move-out that is not after the move-in, or has no move-in", () => {
    expect(
      extraFilterParams({ ...EMPTY_EXTRA_FILTERS, checkIn: "2027-01-10", checkOut: "2027-01-10" }),
    ).toEqual({ check_in: "2027-01-10" });
    expect(extraFilterParams({ ...EMPTY_EXTRA_FILTERS, checkOut: "2027-01-10" })).toEqual({});
  });
});

describe("contact package price", () => {
  it("says + GST without the amount or rate, and nothing when GST is off", () => {
    expect(gstLine({ base_paise: 9900, gst_paise: 1782 })).toBe("₹99 + GST");
    expect(gstLine({ base_paise: 9900, gst_paise: 0 })).toBe("₹99");
  });
});

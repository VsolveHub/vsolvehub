import { describe, expect, it } from "vitest";

import {
  EMPTY_COUPON,
  fromCoupon,
  rupeesToPaise,
  stepProblem,
  toCouponEdit,
  toCouponRequest,
  type CouponDraft,
} from "./coupon-form";

const NOW = new Date("2026-12-17T12:00:00+05:30");

function draft(changes: Partial<CouponDraft> = {}): CouponDraft {
  return {
    ...EMPTY_COUPON,
    code: "FLAT50",
    title: "Flat 50",
    customerLine: "50 off your booking",
    targets: { FIXED_PRICE: { allCategories: true, categoryIds: [], paymentKinds: ["BOOKING"] } },
    flat: "50",
    startsAt: "2026-12-18T10:00",
    endsAt: "2026-12-31T23:59",
    ...changes,
  };
}

describe("rupeesToPaise", () => {
  it.each([
    ["50", 5000],
    ["99.5", 9950],
    ["0.29", 29],
    ["", null],
    ["0", null],
    ["-5", null],
    ["12.345", null],
    ["abc", null],
  ])("%s -> %s", (raw, paise) => {
    expect(rupeesToPaise(raw)).toBe(paise);
  });
});

describe("stepProblem", () => {
  it.each([0, 1, 2, 3, 4])("lets a complete coupon past step %i", (step) => {
    expect(stepProblem(draft(), step, NOW)).toBeNull();
  });

  it.each<[string, number, Partial<CouponDraft>, RegExp]>([
    ["a short code", 0, { code: "AB" }, /4 to 20/],
    ["no title", 0, { title: " " }, /title/],
    ["no booking type", 1, { targets: {} }, /at least one booking type/],
    [
      "no category",
      1,
      { targets: { CREW: { allCategories: false, categoryIds: [], paymentKinds: ["BOOKING_FEE"] } } },
      /at least one category/,
    ],
    [
      "no payment",
      2,
      { targets: { CREW: { allCategories: true, categoryIds: [], paymentKinds: [] } } },
      /at least one payment/,
    ],
    ["no amount", 3, { flat: "" }, /amount off/],
    ["a percent over 100", 3, { discountType: "PERCENT", percent: "101" }, /1 to 100/],
    ["a percent with no maximum", 3, { discountType: "PERCENT", percent: "20" }, /needs a maximum/],
    ["no dates", 4, { startsAt: "" }, /starts and ends/],
    ["an end before the start", 4, { endsAt: "2026-12-18T09:00" }, /after the start/],
    ["an end in the past", 4, { startsAt: "2026-12-01T10:00", endsAt: "2026-12-10T10:00" }, /in the future/],
    ["zero uses per customer", 4, { usesPerCustomer: "0" }, /1 or more/],
  ])("stops %s", (_name, step, changes, message) => {
    expect(stepProblem(draft(changes), step, NOW)).toMatch(message);
  });
});

describe("editing", () => {
  const saved = {
    code: "FLAT50",
    title: "Flat 50",
    customer_line: "50 off your booking",
    discount_type: "FLAT",
    flat_paise: 5050,
    starts_at: "2026-12-18T04:30:00Z",
    ends_at: "2026-12-31T18:29:00Z",
    uses_per_customer: 1,
    total_uses: null,
    budget_paise: 500000,
    first_booking_only: false,
    show_in_offers: true,
    targets: [
      { booking_type: "CREW", all_categories: false, category_ids: ["cat-1"], payment_kinds: ["BOOKING_FEE"] },
    ],
  } as unknown as Parameters<typeof fromCoupon>[0];

  it("fills the form from the saved coupon, in rupees and India time", () => {
    expect(fromCoupon(saved)).toMatchObject({
      flat: "50.50",
      budget: "5000",
      totalUses: "",
      startsAt: "2026-12-18T10:00",
      endsAt: "2026-12-31T23:59",
      targets: {
        CREW: { allCategories: false, categoryIds: ["cat-1"], paymentKinds: ["BOOKING_FEE"] },
      },
    });
  });

  it("sends the whole coupon while nobody has used it", () => {
    expect(toCouponEdit(fromCoupon(saved), false)).toHaveProperty("targets");
  });

  it("leaves out the locked rules once somebody has", () => {
    const body = toCouponEdit(fromCoupon(saved), true);

    for (const field of ["code", "discount_type", "flat_paise", "min_amount_paise", "targets"]) {
      expect(body).not.toHaveProperty(field);
    }
    expect(body).toMatchObject({ budget_paise: 500000, ends_at: "2026-12-31T23:59:00+05:30" });
  });
});

describe("toCouponRequest", () => {
  it("sends paise, India time and nulls for the limits left empty", () => {
    expect(toCouponRequest(draft())).toEqual({
      code: "FLAT50",
      title: "Flat 50",
      customer_line: "50 off your booking",
      discount_type: "FLAT",
      flat_paise: 5000,
      percent: null,
      max_discount_paise: null,
      min_amount_paise: null,
      starts_at: "2026-12-18T10:00:00+05:30",
      ends_at: "2026-12-31T23:59:00+05:30",
      uses_per_customer: 1,
      total_uses: null,
      budget_paise: null,
      first_booking_only: false,
      show_in_offers: true,
      targets: [
        {
          booking_type: "FIXED_PRICE",
          all_categories: true,
          category_ids: [],
          payment_kinds: ["BOOKING"],
        },
      ],
    });
  });

  it("drops the flat amount from a percent coupon", () => {
    const request = toCouponRequest(
      draft({ discountType: "PERCENT", percent: "20", maxDiscount: "100" }),
    );

    expect(request).toMatchObject({ flat_paise: null, percent: 20, max_discount_paise: 10000 });
  });
});

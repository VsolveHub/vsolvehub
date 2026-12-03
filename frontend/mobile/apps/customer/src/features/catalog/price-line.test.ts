import * as fixtures from "../../../../../../packages/testing/src/fixtures";

import { priceLineFontPx, servicePriceLine } from "./price-line";
import type { ServiceCard } from "./client-queries";

/**
 * The category card's one short price line (owner, 4 December 2026): a real
 * starting price, "Day hire", "Priced on site", or nothing — never a sentence
 * long enough to wrap beside Add, and never "free".
 */

function service(overrides: Partial<ServiceCard>): ServiceCard {
  return fixtures.serviceCard(overrides);
}

describe("servicePriceLine", () => {
  it("prints the published starting price", () => {
    expect(
      servicePriceLine(service({ starting_price: { amount_paise: 149900, currency: "INR" }, request_archetypes: [] })),
    ).toEqual({ kind: "price", amount: "₹1,499" });
  });

  it("prefers the price when a service has priced options and a quote route", () => {
    expect(
      servicePriceLine(
        service({ starting_price: { amount_paise: 49900, currency: "INR" }, request_archetypes: ["A5_CUSTOM_PROJECT"] }),
      ),
    ).toEqual({ kind: "price", amount: "₹499" });
  });

  it("calls a day-hire service Day hire, and a site-visit service Priced on site", () => {
    expect(servicePriceLine(service({ starting_price: null, request_archetypes: ["A3_TIME_BLOCK"] }))).toEqual({
      kind: "note",
      text: "Day hire",
    });
    expect(servicePriceLine(service({ starting_price: null, request_archetypes: ["A5_CUSTOM_PROJECT"] }))).toEqual({
      kind: "note",
      text: "Priced on site",
    });
  });

  it("says nothing rather than inventing a line", () => {
    expect(servicePriceLine(service({ starting_price: null, request_archetypes: [] }))).toBeNull();
    expect(servicePriceLine(service({ starting_price: null, request_archetypes: ["A7_RENTAL"] }))).toBeNull();
  });
});

describe("priceLineFontPx", () => {
  it("is the website's 12px on a 360dp phone, whose row is 156 wide", () => {
    expect(priceLineFontPx(156)).toBe(12);
    expect(priceLineFontPx(400)).toBe(12);
  });

  it("shrinks with a narrower row, and stops at 10px", () => {
    expect(priceLineFontPx(140)).toBeCloseTo(10.49, 2);
    expect(priceLineFontPx(116)).toBe(10);
  });
});

import { fixtures } from "@vsolve/testing";
import { describe, expect, it } from "vitest";

import { PRICE_LINE_FONT_CLASS, servicePriceLine } from "./price-line";
import type { ServiceCard } from "./queries";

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

  it("calls a day-hire service Day hire", () => {
    expect(servicePriceLine(service({ starting_price: null, request_archetypes: ["A3_TIME_BLOCK"] }))).toEqual({
      kind: "note",
      text: "Day hire",
    });
  });

  it("calls a site-visit service Priced on site", () => {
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

describe("PRICE_LINE_FONT_CLASS", () => {
  it("sizes the line from the same numbers as the app: 55px reserved, 8.1em, 10–12px", () => {
    expect(PRICE_LINE_FONT_CLASS).toBe("text-[length:clamp(10px,calc((100cqi_-_55px)/8.1),12px)]");
  });
});

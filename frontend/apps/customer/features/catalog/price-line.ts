import { formatMoney } from "@vsolve/ui";

import type { ServiceCard } from "./queries";

/**
 * The words that stand where a service has no number: on the category card, in
 * search results and on the service page's option rows.
 *
 * One place, because those three used to say three different things about the
 * same service — "Booked by the day, at the published rate", "Day rate" and
 * "Day rate"; "Free quote after a site visit", "Quoted after visit" and "Priced
 * on site" (owner, 4 December 2026).
 */
export const PRICE_NOTE = {
  /** A3. Booked by the day; the day rate depends on city and skill, so a card has no number for it. */
  dayHire: "Day hire",
  /**
   * A5. A professional visits and prices the job there. Never "free": the visit
   * plan is charged at the first confirmed visit, before any quote exists.
   */
  pricedOnSite: "Priced on site",
} as const;

export type ServicePriceLine =
  /** Printed as "Starts at" followed by the amount. */
  | { kind: "price"; amount: string }
  | { kind: "note"; text: string };

/**
 * The one short line under a service card's description, or `null` when there is
 * nothing true to say (no published price and no booking route this card knows).
 *
 * The price comes first: a service that has priced options as well as a quote
 * route really does start at that amount.
 */
export function servicePriceLine(service: ServiceCard): ServicePriceLine | null {
  if (service.starting_price !== null) {
    return { kind: "price", amount: formatMoney(service.starting_price.amount_paise) };
  }
  if (service.request_archetypes.includes("A3_TIME_BLOCK")) {
    return { kind: "note", text: PRICE_NOTE.dayHire };
  }
  if (service.request_archetypes.includes("A5_CUSTOM_PROJECT")) {
    return { kind: "note", text: PRICE_NOTE.pricedOnSite };
  }
  return null;
}

/**
 * Keeps the card's price line on one line beside Add, below the `sm:` step.
 *
 * The line gets what is left of its row after Add (48.7px) and the 6px gap. At
 * 12px, "Starts at ₹12,999" is 96.5px — 8.04em, measured from Plus Jakarta Sans —
 * which a 360px phone's row (156px) leaves room for. On a narrower row the line
 * shrinks with it, down to 10px; past that it wraps rather than cutting a price
 * off. The app computes the same size from the same numbers (`priceLineFontPx`).
 *
 * A literal, because Tailwind only generates classes it can read in the source.
 * Its row needs `@container`.
 */
export const PRICE_LINE_FONT_CLASS = "text-[length:clamp(10px,calc((100cqi_-_55px)/8.1),12px)]";

// Ported from frontend/apps/customer/features/catalog/price-line.ts
import { formatMoney } from "@vsolve/mobile-ui";

import type { ServiceCard } from "./client-queries";

/**
 * The words that stand where a service has no number: on the category card and in
 * search results.
 *
 * One place, because those used to say different things about the same service —
 * "Booked by the day, at the published rate" and "Day rate"; "Free quote after a
 * site visit" and "Quoted after visit" (owner, 4 December 2026).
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
 * The price line's size on a phone, from the width of its row, so it stays on one
 * line beside Add — the website's `PRICE_LINE_FONT_CLASS`, in numbers.
 *
 * The line gets what is left of its row after Add (48.7) and the 6 gap. At 12px,
 * "Starts at ₹12,999" is 96.5 wide — 8.04em, measured from Plus Jakarta Sans — which
 * a 360dp phone's row (156) leaves room for. On a narrower row the line shrinks with
 * it, down to 10px; past that it wraps rather than cutting a price off.
 */
export function priceLineFontPx(rowWidth: number): number {
  return Math.min(12, Math.max(10, (rowWidth - 55) / 8.1));
}

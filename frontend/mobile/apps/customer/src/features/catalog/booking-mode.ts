// Ported from frontend/apps/customer/features/catalog/booking-mode.ts
import type { ServiceCard } from "./client-queries";
import { PRICE_NOTE } from "./price-line";

/**
 * How this service is priced and booked, in the customer's words.
 *
 * Read from `request_archetypes` and `starting_price`, both published, and
 * never guessed: a service with no archetype and no price gets no label rather
 * than a reassuring default. "Fixed price" on something that turns out to need
 * a quote is the kind of small lie a person remembers.
 */
export function bookingModeLabel(service: ServiceCard): string | null {
  if (service.request_archetypes.includes("A3_TIME_BLOCK")) return PRICE_NOTE.dayHire;
  if (service.request_archetypes.includes("A5_CUSTOM_PROJECT")) return PRICE_NOTE.pricedOnSite;
  if (service.starting_price !== null) return "Fixed price";
  return null;
}

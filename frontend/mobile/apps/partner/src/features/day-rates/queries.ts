// Ported from frontend/apps/partner/features/day-rates/queries.ts
import { request, type Schemas } from "@vsolve/api-client";
import { SESSION_STATE } from "@vsolve/query/native";
import { useQuery } from "@tanstack/react-query";

import { getApiClient } from "@vsolve/mobile-core";

export type PartnerDayRate = Schemas["PartnerDayRate"];

/**
 * Every day rate this crew lead works to: each approved crew trade crossed with each active
 * service area that has a published rate card.
 *
 * Only the lead's side comes back — what they receive per person per day, the overtime rate and
 * the day length. The Customer's price and the booking-fee split are never in this payload, so
 * nothing here can leak them. An empty list is an honest state, not an error: no approved crew
 * trade yet, or no rate card published for the lead's areas.
 */
export function usePartnerDayRates() {
  return useQuery({
    queryKey: ["partner", "day-rates"] as const,
    queryFn: () => request(() => getApiClient().GET("/api/v1/partner/day-rates/")),
    ...SESSION_STATE,
  });
}

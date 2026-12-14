"use client";

import { request, type Schemas } from "@vsolve/api-client";
import { STATIC_CONTENT } from "@vsolve/query";
import { useQuery } from "@tanstack/react-query";

import { getApiClient } from "@/lib/api/browser";

export type BookingTermsDocument = Schemas["LegalDocumentSummary"];

/**
 * The documents to name beside a booking's confirm button
 * (`GET /api/v1/legal/booking-terms/`, contract 1.139.0): the Terms & Conditions, the Privacy
 * Policy, the Cancellation & Refund Policy, and the service terms for each category in it.
 *
 * Django owns which service terms go with which category; this only sends the slugs. Until the
 * answer arrives there is nothing to show, and the notice stays hidden rather than guessing.
 */
export function useBookingTerms(categorySlugs: readonly string[]) {
  const categories = [...new Set(categorySlugs)].sort();
  return useQuery({
    queryKey: ["legal", "booking-terms", ...categories],
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/legal/booking-terms/", {
          params: { query: { category: categories } },
        }),
      ),
    enabled: categories.length > 0,
    ...STATIC_CONTENT,
    select: (data) => data.documents,
  });
}

// Ported from frontend/apps/customer/features/legal/booking-terms.ts
import { request, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { STATIC_CONTENT } from "@vsolve/query/native";
import { useQuery } from "@tanstack/react-query";

export type BookingTermsDocument = Schemas["LegalDocumentSummary"];

/**
 * The documents to name beside a booking's confirm or pay button
 * (`GET /api/v1/legal/booking-terms/`, contract 1.139.0). Django owns which service terms go
 * with which category; until it answers, the notice stays hidden rather than guessing.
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

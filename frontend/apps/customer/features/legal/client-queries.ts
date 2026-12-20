"use client";

import { useQuery } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "@/lib/api/browser";

export type PublishedCancellationPolicy = Schemas["PublishedCancellationPolicy"];

/**
 * The cancellation ladder new bookings get today, for client components (contract 1.78.0).
 *
 * `queries.ts` beside this file is `server-only`, so the service sheet and the desktop side panel
 * read the policy here. Same key as the app's hook, so the two never drift into separate caches.
 * A failed read is an error state, which hides the section: never a remembered fee.
 */
export function useCancellationPolicy() {
  return useQuery({
    queryKey: ["legal", "cancellation-policy"] as const,
    queryFn: () => request(() => getApiClient().GET("/api/v1/legal/cancellation-policy/")),
    staleTime: 5 * 60_000,
  });
}

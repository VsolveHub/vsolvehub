"use client";

import { request, type Schemas } from "@vsolve/api-client";
import { useQuery } from "@tanstack/react-query";

import { getApiClient } from "@/lib/api/browser";

export type NotificationHealthRow = Schemas["NotificationHealthRow"];

/**
 * Is every notice reaching people, channel by channel (`notifications.health`).
 *
 * Built after a production smoke test (30 November 2026) found every WhatsApp message held back for
 * four days with nothing on any screen saying so. Read-only and aggregate: template codes, channels,
 * reasons and provider error codes, never a person.
 */
export function useNotificationHealth(hours: number) {
  return useQuery({
    queryKey: ["operations", "notification-health", hours],
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/operations/notification-health/", { params: { query: { hours } } }),
      ),
    staleTime: 30_000,
  });
}

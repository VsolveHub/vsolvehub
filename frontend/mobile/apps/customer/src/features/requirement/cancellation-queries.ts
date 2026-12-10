// Ported from frontend/apps/customer/features/requirement/cancellation-queries.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clearIdempotencyKey, getStableIdempotencyKey, request } from "@vsolve/api-client";
import {
  CUSTOMER_CANCEL_REASON,
  M2_FRESHNESS,
  cancellationQueryKey,
  invalidateForM2Command,
  readLiveCancellation,
  shouldRetryM2Read,
} from "@vsolve/query/native";

import { getApiClient } from "@vsolve/mobile-core";

const operationId = (requirementId: string) => `m2-cancellation:${requirementId}`;

/** The cancellation currently open on this request, or `null`. */
export function useLiveCancellation(requirementId: string) {
  return useQuery({
    queryKey: cancellationQueryKey(requirementId),
    queryFn: async () =>
      readLiveCancellation(
        await request(() =>
          getApiClient().GET("/api/v1/requirements/{requirement_id}/cancellation/", {
            params: { path: { requirement_id: requirementId } },
          }),
        ),
      ),
    ...M2_FRESHNESS.requirementDetail,
    retry: shouldRetryM2Read,
  });
}

/**
 * Cancels a project request or project. Django decides whether it happens now or waits for the
 * professional, and what money comes back. No auto-retry.
 */
export function useCancelRequirement(requirementId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () =>
      request(() =>
        getApiClient().POST("/api/v1/requirements/{requirement_id}/cancellation/", {
          params: {
            path: { requirement_id: requirementId },
            header: { "Idempotency-Key": getStableIdempotencyKey(operationId(requirementId)) },
          },
          body: { reason_code: CUSTOMER_CANCEL_REASON, reason: "" },
        }),
      ),
    onSuccess: () => {
      clearIdempotencyKey(operationId(requirementId));
      void invalidateForM2Command(queryClient, "request_cancellation", { requirementId });
    },
    retry: false,
  });
}

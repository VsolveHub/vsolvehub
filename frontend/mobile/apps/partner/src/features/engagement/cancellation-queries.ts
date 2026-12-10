// Ported from frontend/apps/partner/features/engagement/cancellation-queries.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getStableIdempotencyKey, request } from "@vsolve/api-client";
import {
  M2_FRESHNESS,
  cancellationQueryKey,
  invalidateForM2Command,
  readLiveCancellation,
  shouldRetryM2Read,
} from "@vsolve/query/native";

import { getApiClient } from "@vsolve/mobile-core";

/** The cancellation currently open on this job's request, or `null`. */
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
 * Answers the Customer's cancellation. Agreeing ends the job; not agreeing sends it to
 * Operations and nothing moves. No auto-retry.
 */
export function useDecideCancellation(requirementId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { readonly cancellationId: string; readonly confirm: boolean }) =>
      request(() =>
        getApiClient().POST("/api/v1/cancellations/{cancellation_id}/decision/", {
          params: {
            path: { cancellation_id: input.cancellationId },
            header: {
              "Idempotency-Key": getStableIdempotencyKey(
                `m2-cancellation-decide:${input.cancellationId}:${input.confirm}`,
              ),
            },
          },
          body: { confirm: input.confirm, reason: "" },
        }),
      ),
    onSuccess: () => {
      void invalidateForM2Command(queryClient, "request_cancellation", { requirementId });
    },
    retry: false,
  });
}

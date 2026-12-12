// Ported from frontend/apps/partner/features/work-picker/queries.ts
import { request, type Schemas } from "@vsolve/api-client";
import { SESSION_STATE, queryKeys, workRequestPayload, type WorkRequestDraft } from "@vsolve/query/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getApiClient } from "@vsolve/mobile-core";

type WorkRequestList = Schemas["PartnerWorkRequestList"];

export const workRequestKeys = {
  all: ["partner", "work-requests"] as const,
};

/** Every team and project service the Partner asked for, one row per service (My work). */
export function useWorkRequests({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: workRequestKeys.all,
    queryFn: () => request(() => getApiClient().GET("/api/v1/partner/work-requests/")),
    ...SESSION_STATE,
    enabled,
  });
}

/** "Add work" and "Fix": send team and project work for review, after the application is sent. */
export function useSendWorkRequests() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requests: readonly WorkRequestDraft[]) =>
      request(() =>
        getApiClient().POST("/api/v1/partner/work-requests/", {
          body: { requests: workRequestPayload(requests) },
        }),
      ),
    onSuccess: (list: WorkRequestList) => {
      queryClient.setQueryData(workRequestKeys.all, list);
      void queryClient.invalidateQueries({ queryKey: queryKeys.partner.application() });
    },
    retry: false,
  });
}

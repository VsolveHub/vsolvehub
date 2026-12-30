import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";

import { getApiClient } from "@/lib/api/browser";

export type SharedRules = Schemas["OpsSharedRules"];
export type RulesWrite = Schemas["OpsSharedRulesWriteRequest"];

export const rulesKey = ["ops", "shared-trips", "rules"] as const;
export const carOwnerKey = (partnerId: string) => ["ops", "shared-trips", "car-owner", partnerId] as const;

export function useSharedRules() {
  return useQuery({
    queryKey: rulesKey,
    queryFn: () => request(() => getApiClient().GET("/api/v1/operations/shared-trips/rules/", {})),
  });
}

/** Needs a fresh step-up: the server answers 403 without one. */
export function useSaveRules() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: RulesWrite) =>
      request(() => getApiClient().POST("/api/v1/operations/shared-trips/rules/save/", { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: rulesKey }),
    retry: false,
  });
}

export function useCarOwner(partnerId: string) {
  return useQuery({
    queryKey: carOwnerKey(partnerId),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/operations/shared-trips/car-owners/{partner_id}/", {
          params: { path: { partner_id: partnerId } },
        }),
      ),
    retry: false,
  });
}

export function useWomanCheck(partnerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (verified: boolean) =>
      request(() =>
        getApiClient().POST("/api/v1/operations/shared-trips/car-owners/{partner_id}/woman-check/", {
          params: { path: { partner_id: partnerId } },
          body: { verified },
        }),
      ),
    onSuccess: (car) => queryClient.setQueryData(carOwnerKey(partnerId), car),
    retry: false,
  });
}

import { request, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";

import { hasNativeJobAlerts, takeAlertReceipts, type JobAlertReceipt } from "./native";

/**
 * The server's half of job alerts (contract 1.124.0, `apps.mobile.job_alerts`): whether this
 * Partner has set the phone up, a real test alert, "I heard it", and the rings the phone reports.
 */
export type JobAlertHealth = Schemas["JobAlertHealth"];
export type JobAlertChecksPayload = Schemas["JobAlertChecksRequest"];

export const jobAlertKeys = {
  health: () => ["partner", "job-alerts"] as const,
};

/**
 * Reported first, read second: a ring the phone recorded with the app closed must reach the
 * server before the server decides whether the phone stopped ringing.
 */
export function useJobAlertHealth(enabled = true) {
  return useQuery({
    queryKey: jobAlertKeys.health(),
    queryFn: async (): Promise<JobAlertHealth> => {
      await flushAlertReceipts();
      return request(() => getApiClient().GET("/api/v1/mobile/partner/job-alerts/"));
    },
    enabled,
    staleTime: 60_000,
  });
}

export function useSendTestAlert() {
  return useMutation({
    mutationFn: () => request(() => getApiClient().POST("/api/v1/mobile/partner/job-alerts/test/")),
    retry: false,
  });
}

export function useConfirmJobAlerts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { heard: boolean; checks: JobAlertChecksPayload }) =>
      request(() =>
        getApiClient().POST("/api/v1/mobile/partner/job-alerts/setup/", {
          body: {
            heard: input.heard,
            checks: input.checks,
            app_version: Constants.expoConfig?.version ?? "",
          },
        }),
      ),
    onSuccess: (health) => {
      queryClient.setQueryData(jobAlertKeys.health(), health);
    },
  });
}

/**
 * Receipts whose send failed, re-sent with the next flush. Held in memory only: an app restart
 * loses them, which costs at most one extra "did it ring?" check, never a wrong job.
 */
const unsent: JobAlertReceipt[] = [];
let flushing: Promise<void> | null = null;

/**
 * Hands the rings the phone recorded to the server. Only a build with the native job alert sends
 * anything, and its first report (even an empty one) is what tells the server this phone can
 * report rings at all. A failed send keeps the receipts for the next try.
 */
export function flushAlertReceipts(): Promise<void> {
  if (!hasNativeJobAlerts()) return Promise.resolve();
  flushing ??= (async () => {
    const receipts = [...unsent.splice(0, unsent.length), ...takeAlertReceipts()];
    try {
      await request(() =>
        getApiClient().POST("/api/v1/mobile/partner/job-alerts/receipts/", {
          body: { receipts: receipts.map((row) => ({ ...row })) },
        }),
      );
    } catch {
      unsent.push(...receipts);
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

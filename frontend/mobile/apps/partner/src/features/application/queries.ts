// Ported from frontend/apps/partner/features/application/queries.ts
import { ApiRequestError, request, type Schemas } from "@vsolve/api-client";
import { SESSION_STATE, queryKeys } from "@vsolve/query/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { getApiClient } from "@vsolve/mobile-core";

/**
 * The Partner application's server reads and writes.
 *
 * Everything here is a published contract operation, so it goes through the
 * generated client and there is no quarantine.
 *
 * ## Optimistic concurrency is the theme
 *
 * Every mutation carries `expected_version`, and Django answers `409` when the
 * application has moved on. That is not an edge case in onboarding: Operations
 * can request changes, reject a document or suspend an account while the Partner
 * has the form open. So each mutation below reads the version from cache, and a
 * conflict refetches rather than retrying — retrying a stale version would just
 * conflict again, and forcing the write through would silently overwrite a
 * reviewer's decision.
 */

type Application = Schemas["PartnerApplication"];

/**
 * The signed-in Partner's application.
 *
 * `enabled` exists for one caller: `/login`, which has to know where to send
 * someone *after* they authenticate. Asking Django for an application while
 * nobody is signed in would spend a guaranteed 403 on every visit to the login
 * screen and put a failed query in the cache the session then inherits.
 */
export function usePartnerApplication({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: queryKeys.partner.application(),
    queryFn: () => request(() => getApiClient().GET("/api/v1/partner/application/")),
    // The application changes when the Partner edits it or a reviewer acts. It
    // is not volatile, but it is not static either — a Partner who leaves the
    // tab open overnight should not act on yesterday's status.
    ...SESSION_STATE,
    // A Partner with no application yet gets a 404, which is a valid state
    // ("you have not started"), not an error to retry.
    retry: (failureCount, error) =>
      error instanceof ApiRequestError && error.status === 404 ? false : failureCount < 2,
  });
}

/** True when the failure was a version conflict rather than anything else. */
export function isVersionConflict(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.status === 409 &&
    error.code === "partner_application_version_conflict"
  );
}

export function describeRefusal(
  error: unknown,
  t?: (key: string, params?: Record<string, string | number>) => string,
  removedAreaNames: readonly string[] = [],
): { title: string; message: string } | null {
  if (!(error instanceof ApiRequestError) || error.status !== 409) return null;
  if (error.code === "partner_service_areas_unavailable") {
    // Case G (FLOW.md): the screen removes only the closed areas, and says which.
    const title = t ? t("apply.editor.refusal.areasUnavailable.title") : "Some areas are no longer available";
    const message =
      t && removedAreaNames.length > 0
        ? t("apply.editor.refusal.areasUnavailable.named", { areas: removedAreaNames.join(", ") })
        : t
          ? t("apply.editor.refusal.areasUnavailable.message")
          : "One or more selected areas stopped taking new partners. We've removed them so you can continue.";
    return { title, message };
  }
  if (error.code === "partner_application_incomplete") {
    return {
      title: "Incomplete selection",
      message:
        (error.message as string) ||
        "Please select the required items for your configuration before continuing.",
    };
  }
  if (error.code === "partner_transition_not_allowed") {
    return {
      title: "Application cannot be edited",
      message:
        (error.message as string) ||
        "This application cannot be edited in its current state.",
    };
  }
  return null;
}

/**
 * Reads the version to send with a mutation.
 *
 * From the cache rather than from component state: a component that captured the
 * version on mount would send a stale one after any successful save.
 */
export function useCurrentVersion(): () => number | undefined {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.getQueryData<Application>(queryKeys.partner.application())?.version,
    [queryClient],
  );
}

/**
 * Applies a server response to the cache.
 *
 * Every mutation returns the whole application at its new version, so writing it
 * back directly means the next mutation already has the right version without a
 * refetch round-trip.
 */
function useApplyResult() {
  const queryClient = useQueryClient();
  return (application: Application) => {
    queryClient.setQueryData(queryKeys.partner.application(), application);
  };
}

export type ApplicationPatch = Omit<
  Schemas["PatchedPartnerApplicationUpdateRequest"],
  "expected_version"
> & {
  expected_version?: number;
};

export function useUpdateApplication() {
  const queryClient = useQueryClient();
  const currentVersion = useCurrentVersion();
  const applyResult = useApplyResult();

  return useMutation({
    mutationFn: (patch: ApplicationPatch) => {
      const version = patch.expected_version ?? currentVersion();
      const body: Record<string, unknown> = { ...patch };
      if (version !== undefined) {
        body.expected_version = version;
      }
      return request(() =>
        getApiClient().PATCH("/api/v1/partner/application/", {
          body: body as Schemas["PatchedPartnerApplicationUpdateRequest"],
        }),
      );
    },
    onSuccess: (application, patch) => {
      applyResult(application);
      if (patch.work_base) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.partner.availability() });
      }
    },
    onError: (error) => {
      // A conflict means someone else moved the application. Refetching is the
      // only honest recovery: the Partner needs to see the new state before
      // deciding whether their edit still makes sense.
      if (isVersionConflict(error)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.partner.application() });
      }
    },
    // Never retried automatically. A retry would either conflict again or, worse,
    // succeed against a version the Partner never saw.
    retry: false,
  });
}

export type EmployerDetailsPatch = Omit<
  Schemas["PatchedEmployerDetailsUpdateRequest"],
  "expected_version"
>;

/**
 * Saves who is hiring and what is known about them. Like every application write it carries the
 * version, is never retried, and refetches on a conflict. A switch of type clears what the other
 * type carried on the server, so the response, not this patch, is the truth.
 */
export function useUpdateEmployerDetails() {
  const queryClient = useQueryClient();
  const currentVersion = useCurrentVersion();
  const applyResult = useApplyResult();

  return useMutation({
    mutationFn: (patch: EmployerDetailsPatch) =>
      request(() =>
        getApiClient().PATCH("/api/v1/partner/application/employer/", {
          body: { ...patch, expected_version: currentVersion() },
        }),
      ),
    onSuccess: applyResult,
    onError: (error) => {
      if (isVersionConflict(error)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.partner.application() });
      }
    },
    retry: false,
  });
}

/** A photo chosen on the phone: what the camera roll picker returns. */
export interface LocalLogoFile {
  uri: string;
  name: string;
  type: string;
}

/** A business's public logo. The server checks the file's own bytes, not its name. */
export function useUploadEmployerLogo() {
  const applyResult = useApplyResult();

  return useMutation({
    mutationFn: (file: LocalLogoFile) =>
      request(() =>
        getApiClient().POST("/api/v1/partner/application/employer/logo/", {
          // The generated type calls a binary field a string; the serializer sends the file.
          body: { file: file as unknown as string },
          bodySerializer() {
            const form = new FormData();
            // React Native's FormData takes the picked file as { uri, name, type }.
            form.append("file", file as unknown as Blob, file.name);
            return form;
          },
        }),
      ),
    onSuccess: applyResult,
    retry: false,
  });
}

export function useRemoveEmployerLogo() {
  const applyResult = useApplyResult();

  return useMutation({
    mutationFn: () =>
      request(() => getApiClient().DELETE("/api/v1/partner/application/employer/logo/")),
    onSuccess: applyResult,
    retry: false,
  });
}

/*
 * Document upload intentionally has no hook yet.
 *
 * Contract 1.5.0 replaced single-shot metadata registration with a server-owned
 * signed upload: request an upload, PUT the bytes to storage, then finalize with
 * `{expected_version, upload_id}`. The previous hook posted `object_key`,
 * `content_type`, `size_bytes` and `sha256` directly — a request shape that no
 * longer exists — so it was removed rather than half-migrated. Building the real
 * two-step flow, with retry, progress and expired-URL recovery, is FE-07.
 */

export function useSubmitApplication() {
  const queryClient = useQueryClient();
  const currentVersion = useCurrentVersion();
  const applyResult = useApplyResult();

  return useMutation({
    mutationFn: () =>
      request(() =>
        getApiClient().POST("/api/v1/partner/application/submit/", {
          body: { expected_version: currentVersion() as number },
        }),
      ),
    onSuccess: applyResult,
    onError: (error) => {
      if (isVersionConflict(error)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.partner.application() });
      }
    },
    retry: false,
  });
}

/* -------------------------------------------------------------------------
   Availability
   ------------------------------------------------------------------------- */

export function usePartnerAvailability() {
  return useQuery({
    queryKey: queryKeys.partner.availability(),
    queryFn: async () => {
      try {
        return await request(() => getApiClient().GET("/api/v1/partner/availability/"));
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 404) {
          return { rules: [], exceptions: [] };
        }
        throw err;
      }
    },
    ...SESSION_STATE,
    retry: (failureCount, error) =>
      error instanceof ApiRequestError && error.status === 404 ? false : failureCount < 2,
  });
}

export type SchedulePayload = Schemas["PartnerScheduleUpdateRequest"];

/**
 * Replaces the whole schedule.
 *
 * A whole-schedule PUT rather than per-rule edits, matching the contract. This
 * is the right shape for the domain too: availability is a set of periods that
 * must be consistent with each other, and a partial edit that leaves two rules
 * overlapping is not a state the Partner should be able to reach.
 */
export function useUpdateAvailability() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: SchedulePayload) =>
      request(() =>
        getApiClient().PUT("/api/v1/partner/availability/", { body: payload }),
      ),
    onSuccess: (schedule) => {
      queryClient.setQueryData(queryKeys.partner.availability(), schedule);
      void queryClient.invalidateQueries({ queryKey: queryKeys.partner.me() });
    },
    retry: false,
  });
}

export function useTimeOff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Required<Schemas["PatchedPartnerLeaveRequest"]>) =>
      request(() => getApiClient().PATCH("/api/v1/partner/availability/", { body })),
    onSuccess: schedule => {
      client.setQueryData(queryKeys.partner.availability(), schedule);
      void client.invalidateQueries({ queryKey: queryKeys.partner.me() });
      void client.invalidateQueries({ queryKey: queryKeys.partner.application() });
    },
    retry: false,
  });
}

"use client";

import { request, type Schemas } from "@vsolve/api-client";
import { SESSION_STATE, queryKeys } from "@vsolve/query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getApiClient } from "@/lib/api/browser";

export type CrewLeadRequest = Schemas["OperationsCapabilityRequest"];
export type CrewLeadDecision = Schemas["OperationsCapabilityDecisionActionEnum"];

/** The three lists a reviewer works: waiting for a decision, approved, and suspended. */
export type CrewLeadState = "UNDER_REVIEW" | "APPROVED" | "SUSPENDED";

/** The two kinds of work approved one service at a time. */
export const WORK_ARCHETYPES = ["A3_TIME_BLOCK", "A5_CUSTOM_PROJECT"] as const;

export const crewLeadKeys = {
  all: ["operations", "crew-leads"] as const,
  list: (state: CrewLeadState) => [...crewLeadKeys.all, "list", state] as const,
};

/**
 * Work requests in one state, oldest waiting first: team work (crew leads, `A3_TIME_BLOCK`) and
 * visit-then-quote work (`A5_CUSTOM_PROJECT`), since contract 1.138.0.
 *
 * A crew lead counts the moment they have a crew member on their roster — Operations does not
 * check crew documents — so the thing a reviewer decides is the partner themself: who they are,
 * which work, which areas, how big a team or job they say they take.
 */
export function useCrewLeadRequests(state: CrewLeadState) {
  return useQuery({
    queryKey: crewLeadKeys.list(state),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/operations/capability-requests/", {
          params: { query: { archetype: [...WORK_ARCHETYPES], status: state } },
        }),
      ),
    ...SESSION_STATE,
    refetchInterval: 30_000,
    retry: false,
  });
}

export interface CrewLeadDecisionInput {
  readonly capabilityId: string;
  readonly action: CrewLeadDecision;
  /** Required by the server to ask for changes, reject or suspend; ignored otherwise. */
  readonly note: string;
}

/**
 * Take one review decision.
 *
 * The status move, its note rule and its audit row all belong to the server's one transition
 * command; this only names the decision. Every list is refetched on settle because a decision
 * moves the row to a different list, and guessing which from here would be a second copy of a rule
 * that lives in Django. The server is idempotent by state, so a double tap settles on one audit row.
 */
export function useDecideCrewLead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CrewLeadDecisionInput) =>
      request(() =>
        getApiClient().POST("/api/v1/operations/capability-requests/{capability_id}/decision/", {
          params: { path: { capability_id: input.capabilityId } },
          body: { action: input.action, note: input.note },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: crewLeadKeys.all });
      // The application review shows the same requests.
      void queryClient.invalidateQueries({
        queryKey: [...queryKeys.operations.all, "partner-application"],
      });
    },
    retry: false,
  });
}

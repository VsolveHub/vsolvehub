"use client";

import { request, type Schemas } from "@vsolve/api-client";
import { SESSION_STATE } from "@vsolve/query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getApiClient } from "@/lib/api/browser";

export type CrewLeadRequest = Schemas["OperationsCapabilityRequest"];
export type CrewLeadDecision = Schemas["OperationsCapabilityDecisionActionEnum"];

/** The three lists a reviewer works: waiting for a decision, approved, and suspended. */
export type CrewLeadState = "UNDER_REVIEW" | "APPROVED" | "SUSPENDED";

export const crewLeadKeys = {
  all: ["operations", "crew-leads"] as const,
  list: (state: CrewLeadState) => [...crewLeadKeys.all, "list", state] as const,
};

/**
 * Crew-lead requests in one state, oldest waiting first.
 *
 * A crew lead is a partner with an `A3_TIME_BLOCK` capability. They count the moment they have a
 * crew member on their roster — Operations does not check crew documents — so the thing a reviewer
 * decides is the lead themself: who they are, which trade, which areas, how big a crew they claim.
 */
export function useCrewLeadRequests(state: CrewLeadState) {
  return useQuery({
    queryKey: crewLeadKeys.list(state),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/operations/capability-requests/", {
          params: { query: { archetype: "A3_TIME_BLOCK", status: state } },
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
    },
    retry: false,
  });
}

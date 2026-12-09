// Ported from frontend/apps/partner/features/crew/queries.ts

import {
  ApiRequestError,
  clearIdempotencyKey,
  getStableIdempotencyKey,
  request,
  unwrap,
} from "@vsolve/api-client";
import { SESSION_STATE } from "@vsolve/query/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getApiClient } from "@vsolve/mobile-core";
import { registrationKeys } from "@/features/capability/queries";
import type {
  CrewMemberInput,
  CrewMemberPatch,
  CrewMemberRecord,
  CrewRoster,
} from "@/features/capability/adapters/wire";

/**
 * The crew roster and its three commands (contract 1.22.0).
 *
 * `M2-FE-107`. Reached at first assignment, never from registration — nothing in
 * `/apply` links here, and the `CREW_ROSTER` gate blocks exactly one action,
 * `crew.assign`, rather than the workspace.
 *
 * ## The roster publishes `membership_id` and a masked phone, and nothing else
 *
 * There is no `crew_member_id` in the payload and there must never be one in a
 * request from this app. Identity is global — `CrewMember.identity_hash` — and
 * handing one agency the global id would let two agencies compare rosters and
 * discover a worker is on both. Every command below takes `membership_id`, which
 * is per-Partner and correlates with nothing.
 *
 * `phone_masked` is four digits, and the full number is never stored server-side
 * at all, so this is not a redaction of something Vsolve holds — it is the whole
 * of what exists. Four digits are what let a Partner tell two people called
 * Ramesh apart.
 */

/* ---------------------------------------------------------------------------
   Read
   --------------------------------------------------------------------------- */

/**
 * This Partner's roster.
 *
 * `SESSION_STATE`: a roster changes when the Partner edits it, or when
 * Operations verifies someone's documents. It carries no deadline, so
 * revalidating on focus is enough and a volatile tier would refetch a list of
 * names on every tab switch during a shift.
 */
export function usePartnerCrew(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled ?? true;

  return useQuery<CrewRoster>({
    queryKey: registrationKeys.crew(),
    queryFn: () => request(() => getApiClient().GET("/api/v1/partner/crew/")),
    enabled,
    ...SESSION_STATE,
    retry: (failureCount, error) =>
      error instanceof ApiRequestError && [401, 403, 404].includes(error.status)
        ? false
        : failureCount < 2,
  });
}

/* ---------------------------------------------------------------------------
   Commands
   --------------------------------------------------------------------------- */

/**
 * The result of adding someone, and whether they were already known.
 *
 * `POST /partner/crew/` answers **`201` for a new membership and `200` for a
 * reinstated one**, because `add_crew_member` un-archives a returning worker
 * rather than failing or duplicating. That status code is the only thing that
 * distinguishes the two outcomes — the body is the same `CrewMember` either way
 * — and seasonal labour makes reinstatement the normal case, not an edge one.
 *
 * Reading it is what lets the screen say "we put Ramesh back on your roster"
 * instead of silently succeeding on a name the Partner thought was gone and
 * leaving them to wonder whether they have created a second entry for the same
 * person. They have not, and being told so is the point.
 */
export interface CrewAddResult {
  readonly member: CrewMemberRecord;
  /** `true` when the server answered `200` — an archived membership came back. */
  readonly wasReinstated: boolean;
}

/**
 * One stable key per person, for the life of that logical add.
 *
 * Scoped to the phone number rather than to the form, because the phone number
 * *is* the identity — `add_crew_member` hashes it to resolve one person across
 * every agency roster they appear on. Two taps on the same person replay; a
 * different person is a different logical command and gets its own key.
 */
function crewAddScope(phoneE164: string): string {
  return `m2-crew:add:${phoneE164}`;
}

export function useAddCrewMember() {
  const queryClient = useQueryClient();

  return useMutation<CrewAddResult, unknown, CrewMemberInput>({
    mutationFn: async (input) => {
      // Not `request()`: that helper returns the body and throws away the
      // response, and the response status is the answer here. `unwrap` applies
      // the identical error and clock handling, so nothing is skipped — only the
      // status survives the call.
      const result = await getApiClient().POST("/api/v1/partner/crew/", {
        params: {
          header: { "Idempotency-Key": getStableIdempotencyKey(crewAddScope(input.phone_e164)) },
        },
        body: input,
      });

      const member = unwrap(result);
      return { member, wasReinstated: result.response.status === 200 };
    },
    onSuccess: async (_result, input) => {
      clearIdempotencyKey(crewAddScope(input.phone_e164));
      // Re-read rather than append. A reinstatement moves an existing row
      // between two lists, and splicing it into `members` locally would leave
      // the same person in both.
      await queryClient.invalidateQueries({ queryKey: registrationKeys.crew() });
    },
    retry: false,
  });
}

export interface CrewPatchInput {
  readonly membershipId: string;
  readonly patch: CrewMemberPatch;
}

/**
 * The name this agency uses, their skills, the supervisor flag and gender
 * (contract 1.58.0).
 *
 * `display_name` writes a **per-roster label**, never the shared `CrewMember`.
 * It used to be unpatchable for a real reason — the global row is shared by
 * every agency that resolved to the same number — but that left a typo with no
 * way out at all: archiving and re-adding resolves by `identity_hash` and hands
 * back the same wrong name. The label is per-membership, so correcting it here
 * cannot touch another agency's roster. Sending `""` clears the override.
 *
 * The mobile number stays unpatchable, and that one is not a gap. It *is* the
 * identity: it is hashed to resolve one person across every agency roster, which
 * is what makes the same-day double-booking check possible. A different number
 * is a different person, and the way to record one is to add them.
 */
export function useUpdateCrewMember() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CrewPatchInput) =>
      request(() =>
        getApiClient().PATCH("/api/v1/partner/crew/{membership_id}/", {
          params: { path: { membership_id: input.membershipId } },
          body: input.patch,
        }),
      ),
    onSuccess: (member) => {
      applyMember(queryClient, member);
    },
    retry: false,
  });
}

/**
 * Take someone off the roster.
 *
 * Archived, not deleted: the membership keeps its history and re-adding the same
 * person reinstates it. The confirmation on the button says so, because "remove"
 * reads as destructive and a Partner who believes it is would rebuild the entry
 * by hand next season — which is exactly what breaks the same-day double-booking
 * check that global identity exists to provide.
 *
 * `m2_crew_conflict` is documented on this route and **cannot currently be
 * returned**: crew assignment is per stage and the stage model arrives with
 * `M2-BE-522`, so there is no future assignment to consult. Handled anyway, so
 * the day it becomes real the screen already names the assignment rather than
 * silently succeeding on a shift that is now short.
 */
export function useArchiveCrewMember() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (membershipId: string) =>
      request(() =>
        getApiClient().POST("/api/v1/partner/crew/{membership_id}/archive/", {
          params: { path: { membership_id: membershipId } },
        }),
      ),
    onSuccess: (member) => {
      applyMember(queryClient, member);
    },
    retry: false,
  });
}

/**
 * Put a removed person back on the roster — the person, not a re-typed number.
 *
 * The Partner only ever sees the last four digits of a number, so re-adding a removed person by
 * phone was never possible; this takes the membership id and needs no number. Restoring somebody
 * who is already active answers `200` with the same record, so a double tap is harmless.
 */
export function useRestoreCrewMember() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (membershipId: string) =>
      request(() =>
        getApiClient().POST("/api/v1/partner/crew/{membership_id}/restore/", {
          params: { path: { membership_id: membershipId } },
        }),
      ),
    onSuccess: (member) => {
      applyMember(queryClient, member);
    },
    retry: false,
  });
}

/**
 * Delete a removed person for good.
 *
 * Allowed only for someone who was never named on any shift-day; anybody who worked a day stays
 * on the list of removed people because that day still reads their name, and the server says so
 * with `m2_crew_has_history`. A repeat answers `404`, which is the same end state, so it is
 * treated as done.
 */
export function useDeleteCrewMember() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (membershipId: string) => {
      try {
        await request(() =>
          getApiClient().DELETE("/api/v1/partner/crew/{membership_id}/", {
            params: { path: { membership_id: membershipId } },
          }),
        );
      } catch (error) {
        if (!(error instanceof ApiRequestError && error.status === 404)) throw error;
      }
      return membershipId;
    },
    onSuccess: (membershipId) => {
      queryClient.setQueryData<CrewRoster>(registrationKeys.crew(), (roster) =>
        roster
          ? {
              ...roster,
              members: roster.members.filter((entry) => entry.membership_id !== membershipId),
            }
          : roster,
      );
    },
    retry: false,
  });
}

/** The person has worked a day, so they stay on the removed list: a refusal worth naming. */
export function isCrewHasHistoryRefusal(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "m2_crew_has_history";
}

function applyMember(
  queryClient: ReturnType<typeof useQueryClient>,
  member: CrewMemberRecord,
): void {
  queryClient.setQueryData<CrewRoster>(registrationKeys.crew(), (roster) =>
    roster
      ? {
          ...roster,
          members: roster.members.map((entry) =>
            entry.membership_id === member.membership_id ? member : entry,
          ),
        }
      : roster,
  );
}

/* ---------------------------------------------------------------------------
   Refusals worth naming
   --------------------------------------------------------------------------- */

/** The roster is not a general address book — it needs an approved capability. */
export function isCrewCapabilityRefusal(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.code === "m2_capability_not_approved" || error.code === "m2_capability_suspended")
  );
}

/** This person is rostered on a day that has not happened yet. */
export function isCrewConflict(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "m2_crew_conflict";
}

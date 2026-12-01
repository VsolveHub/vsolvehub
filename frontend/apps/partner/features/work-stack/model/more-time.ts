import type { PartnerVisit } from "@/features/work/queries";

/**
 * What the job screen says about running late (`apps.fulfilment.more_time`), decided from the
 * server's `more_time` block and the visit's own gate — never from the phone's idea of "late".
 *
 * - `offer`: the partner can say how late they will be. `closed` when "On my way" (or "Arrived")
 *   has already closed: then asking is the main thing on the screen, not a side option.
 * - `waiting`: the customer has not answered yet.
 * - `allowed`: the customer agreed to wait; the partner should go.
 * - `told`: the customer was told the new time and did not need to answer.
 * - `expired`: the customer did not answer; call them (and ask again if any asks are left).
 * - `stuck`: the window is closed and no more asking is possible: call or hand the job back.
 */
export type MoreTimeOption = NonNullable<PartnerVisit["more_time"]>["options"][number];

export type MoreTimeView =
  | { readonly kind: "hidden" }
  | {
      readonly kind: "offer";
      readonly closed: boolean;
      readonly options: readonly MoreTimeOption[];
      /** Asking before the visit's start time is never counted against the partner. */
      readonly beforeStart: boolean;
    }
  | { readonly kind: "waiting"; readonly arriveBy: string; readonly answerBy: string | null }
  | { readonly kind: "allowed"; readonly arriveBy: string }
  | { readonly kind: "told"; readonly arriveBy: string; readonly options: readonly MoreTimeOption[] }
  | { readonly kind: "expired"; readonly options: readonly MoreTimeOption[] }
  | { readonly kind: "stuck"; readonly reason: "NO_ASKS_LEFT" | "TOO_LATE_TODAY" };

/** Whether the step the visit waits on ("On my way", or "Arrived" once on the way) has closed. */
export function wayInClosed(visit: PartnerVisit, serverNowMs: number): boolean {
  if (visit.status === "CONFIRMED") {
    return !visit.allowed_actions.includes("MARK_EN_ROUTE") && serverNowMs > Date.parse(visit.gates.en_route_closes_at);
  }
  if (visit.status === "EN_ROUTE") {
    return !visit.allowed_actions.includes("MARK_ARRIVED") && serverNowMs > Date.parse(visit.gates.arrival_closes_at);
  }
  return false;
}

export function moreTimeView(visit: PartnerVisit, serverNowMs: number): MoreTimeView {
  const state = visit.more_time;
  if (state == null || (visit.status !== "CONFIRMED" && visit.status !== "EN_ROUTE")) return { kind: "hidden" };
  if (state.pending) {
    return { kind: "waiting", arriveBy: state.pending.arrive_by, answerBy: state.pending.expires_at ?? null };
  }
  const options = state.can_ask ? state.options : [];
  const closed = wayInClosed(visit, serverNowMs);
  if (closed) {
    if (state.can_ask) {
      return { kind: "offer", closed: true, options, beforeStart: false };
    }
    if (state.blocked_reason === "NO_ASKS_LEFT" || state.blocked_reason === "TOO_LATE_TODAY") {
      return { kind: "stuck", reason: state.blocked_reason };
    }
    return { kind: "hidden" };
  }
  const latest = state.latest;
  if (latest?.status === "ALLOWED") return { kind: "allowed", arriveBy: latest.arrive_by };
  if (latest?.status === "TOLD") return { kind: "told", arriveBy: latest.arrive_by, options };
  if (latest?.status === "EXPIRED") return { kind: "expired", options };
  if (state.can_ask) {
    return {
      kind: "offer",
      closed: false,
      options,
      beforeStart: serverNowMs < Date.parse(visit.scheduled_start),
    };
  }
  return { kind: "hidden" };
}

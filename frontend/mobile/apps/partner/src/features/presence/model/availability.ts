/**
 * What the availability panel leads with: whether instant jobs can reach this Partner right now,
 * and if not, the one thing that is in the way.
 *
 * "Online" is said only when the server holds a live session for this phone and nothing blocks
 * instant work: the phone is connected, may read its location, has location switched on, and the
 * server has no reason of its own (a stale location, a day off, a pause). Every other state says
 * plainly what will not happen. No ids, codes or times are shown.
 */
import type { PresenceStatus } from "./presence";

export type AvailabilityState =
  | "checking"
  | "connecting"
  | "offline"
  | "missed_offers"
  | "session_expired"
  | "online"
  | "reconnecting"
  | "permission_missing"
  | "gps_disabled"
  | "location_stale"
  | "day_off"
  | "paused";

export interface AvailabilityInput {
  readonly presence: PresenceStatus;
  readonly hasSession: boolean;
  /** Why the server ended the last session, when it did (`readEndReason`). */
  readonly endReason: string | null;
  /** The session's `instant_block_reason`, once the server has answered. */
  readonly blockReason: string | null | undefined;
  readonly networkOnline: boolean;
  /** Null until checked. */
  readonly locationPermission: boolean | null;
  /** Null until checked. */
  readonly locationSwitchOn: boolean | null;
}

export function availabilityState(input: AvailabilityInput): AvailabilityState {
  if (input.presence === "checking") return "checking";
  if (input.presence === "connecting") return "connecting";
  if (input.presence === "location_denied") return "permission_missing";
  if (!input.hasSession) {
    if (input.endReason === "MISSED_OFFERS") return "missed_offers";
    // Going offline by choice is plain offline, even if a background report learnt it late.
    if (input.endReason !== null && input.endReason !== "PARTNER_OFFLINE") return "session_expired";
    return "offline";
  }
  if (!input.networkOnline || input.presence === "stale" || input.presence === "unknown") return "reconnecting";
  if (input.locationPermission === false) return "permission_missing";
  if (input.locationSwitchOn === false) return "gps_disabled";
  switch (input.blockReason) {
    case null:
    case undefined:
      return "online";
    case "location_stale":
      return "location_stale";
    case "on_leave":
      return "day_off";
    case "instant_paused":
      return "paused";
    default:
      // OFFLINE_FOR_SAME_DAY: the server has not heard from this phone recently.
      return "reconnecting";
  }
}

/** Only this state may show green or say "online". */
export function canReceiveInstantJobs(state: AvailabilityState): boolean {
  return state === "online";
}

const KEY: Record<AvailabilityState, string> = {
  checking: "checking",
  connecting: "connecting",
  offline: "offline",
  missed_offers: "missedOffers",
  session_expired: "sessionExpired",
  online: "online",
  reconnecting: "reconnecting",
  permission_missing: "permissionMissing",
  gps_disabled: "gpsDisabled",
  location_stale: "locationStale",
  day_off: "dayOff",
  paused: "paused",
};

/** Catalog keys for a state's heading and line (`presence.state.<state>.title|detail`). */
export function availabilityCopyKeys(state: AvailabilityState): { title: string; detail: string } {
  return { title: `presence.state.${KEY[state]}.title`, detail: `presence.state.${KEY[state]}.detail` };
}

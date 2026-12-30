import type { Schemas } from "@vsolve/api-client";

import { VEHICLE_TYPES } from "./vehicle";

export type CaptainStatus = Schemas["CaptainStatus"];
export type BlockedReason = "suspended" | "not_approved" | "vehicle_missing" | "pass_required";

/**
 * Rides on every platform, so its screens can be tried in a browser or in Expo Go on an iPhone
 * (owner, 28 December 2026). Development only: it needs a development build (`__DEV__`) and
 * `EXPO_PUBLIC_RIDES_ALL_PLATFORMS=true` in the app's local `.env`. A store build keeps Rides on
 * Android, as the brief says: only Android can keep sending the captain's location with the
 * screen off.
 */
export const RIDES_ALL_PLATFORMS = __DEV__ && process.env.EXPO_PUBLIC_RIDES_ALL_PLATFORMS === "true";

/** Whether Rides runs on this platform: Android, or every platform in the preview above. */
export function ridesOnPlatform(os: string, allPlatforms: boolean = RIDES_ALL_PLATFORMS): boolean {
  return os === "android" || allPlatforms;
}

/**
 * Whether this partner gets the Rides workspace instead of the normal tabs (brief Revision 2):
 * an approved captain, on Android (or anywhere in the preview above). Everyone else, every
 * iPhone, and a captain whose application is still a draft, sent or under review keeps the app
 * exactly as it was.
 *
 * Approved only: the Rides pages are for approved partners, so the guard sends anyone else back
 * to Home. Giving them the Rides shell too would send Home on to Rides, and Rides back to Home,
 * forever (a submitted application crashed the app with "Maximum update depth exceeded").
 */
export function isCaptainShell(
  status: CaptainStatus | null | undefined,
  os: string,
  allPlatforms: boolean = RIDES_ALL_PLATFORMS,
): boolean {
  return ridesOnPlatform(os, allPlatforms) && status?.approval === "APPROVED";
}

const BLOCKED_TEXT: Record<BlockedReason, string> = {
  suspended: "Your captain account is suspended. Contact support.",
  not_approved: "You can go on duty once your captain application is approved.",
  vehicle_missing: "Your vehicle details are missing. Contact support to add them.",
  pass_required: "Buy a pass in Wallet to go on duty.",
};

/** Why the captain cannot go on duty, in the order the server gives, as plain sentences. */
export function blockedReasonTexts(reasons: readonly string[]): string[] {
  return reasons.map((reason) => BLOCKED_TEXT[reason as BlockedReason] ?? "You can't go on duty yet.");
}

/** "Bike", "Cab", "Tempo Traveller" and so on for a vehicle type from the server. */
export function vehicleTypeName(type: string): string {
  return VEHICLE_TYPES.find((vehicle) => vehicle.type === type)?.label ?? type;
}

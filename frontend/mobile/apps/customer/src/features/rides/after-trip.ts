// What happens once a trip is over (docs/rides-v3/DECISIONS.md V28): where Done and Back lead, and
// which finished trip the Pick up & Drop home asks the rider to rate.
import type { RideHistoryRow } from "./queries";

/** The Pick up & Drop home's tab for a kind of trip: a parcel goes back to Parcel, and so on. */
export function homeTabFor(kind: string | undefined): "RIDE" | "PARCEL" | "RENTAL" | "OUTSTATION" {
  return kind === "PARCEL" || kind === "RENTAL" || kind === "OUTSTATION" ? kind : "RIDE";
}

/** How long after a trip the home still asks for its rating. */
export const RATE_REMINDER_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The trip to ask about: the newest completed trip, if it had a captain, has no rating yet, ended
 * within the last 3 days and was not waved away. Only that one: older trips are never brought up.
 */
export function tripToRate(rows: readonly RideHistoryRow[], now: Date, dismissedId: string | null): RideHistoryRow | null {
  const last = rows.find((row) => row.state === "COMPLETED");
  if (!last || last.id === dismissedId) return null;
  if (last.captain == null || last.my_rating != null || !last.completed_at) return null;
  const age = now.getTime() - new Date(last.completed_at).getTime();
  return age >= 0 && age <= RATE_REMINDER_MS ? last : null;
}

// Which kinds of trip the search screen can be for (Taxi brief D1, D19). The rider chooses between
// them on the Pick up & Drop home's tabs (docs/rides-v3/DECISIONS.md V29).
import type { RideKind } from "./queries";

export type RideTab = "RIDE" | "RENTAL" | "OUTSTATION";

/**
 * A tab shows only where the server says it can be booked. With neither Rental nor Outstation
 * there is no tab bar (an empty list), and Pick up & Drop never has one.
 */
export function rideTabs(
  availability: { rental: readonly unknown[]; outstation: readonly unknown[] } | undefined,
  kind: RideKind,
): RideTab[] {
  if (kind === "PARCEL" || !availability) return [];
  const tabs: RideTab[] = ["RIDE"];
  if (availability.rental.length > 0) tabs.push("RENTAL");
  if (availability.outstation.length > 0) tabs.push("OUTSTATION");
  return tabs.length > 1 ? tabs : [];
}

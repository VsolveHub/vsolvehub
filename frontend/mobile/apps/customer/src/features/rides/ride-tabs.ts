// Which tabs the Ride screen has (Taxi brief D1, D19). The Rental and Outstation tabs are drawn
// once their screens exist.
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

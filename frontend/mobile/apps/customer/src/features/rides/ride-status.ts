import type { BadgeProps } from "@vsolve/mobile-ui";

type Tone = NonNullable<BadgeProps["tone"]>;

const STATE_LABEL: Record<string, string> = {
  BOOKED: "Booked",
  SEARCHING: "Finding a captain",
  CAPTAIN_ASSIGNED: "Captain on the way",
  CAPTAIN_ARRIVED: "Captain at pickup",
  IN_TRIP: "In trip",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_CAPTAIN_FOUND: "No captain",
  RETURNING: "Returning",
  RETURNED: "Returned",
};

const TONE: Record<string, Tone> = {
  COMPLETED: "success",
  RETURNED: "success",
  CANCELLED: "danger",
  NO_CAPTAIN_FOUND: "neutral",
};

/** A ride that is over: its page is the trip detail, not the live ride screen. */
export const FINISHED_STATES = ["COMPLETED", "CANCELLED", "NO_CAPTAIN_FOUND", "RETURNED"];

/** The chip on a ride: what the rider reads and its colour. A parcel is Delivered where a ride is Completed. */
export function rideStatus(ride: { state: string; kind: string }): { label: string; tone: Tone } {
  const label = ride.kind === "PARCEL" && ride.state === "COMPLETED" ? "Delivered" : STATE_LABEL[ride.state];
  return { label: label ?? ride.state, tone: TONE[ride.state] ?? "info" };
}

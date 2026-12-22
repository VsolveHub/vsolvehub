import type { BadgeProps } from "@vsolve/mobile-ui";

type Tone = NonNullable<BadgeProps["tone"]>;

/** A ride's state in the V3 preview's words, as its history card and trip page show it. */
const STATE_LABEL: Record<string, string> = {
  BOOKED: "Ride scheduled",
  SEARCHING: "Finding your captain",
  CAPTAIN_ASSIGNED: "Captain on the way",
  CAPTAIN_ARRIVED: "Captain at pickup",
  IN_TRIP: "Ride in progress",
  COMPLETED: "Trip complete",
  CANCELLED: "Booking cancelled",
  NO_CAPTAIN_FOUND: "No captain nearby",
  RETURNING: "Returning to sender",
  RETURNED: "Parcel returned",
};

/** Where a parcel's words differ from a ride's. */
const PARCEL_LABEL: Record<string, string> = {
  IN_TRIP: "Parcel picked up",
  COMPLETED: "Parcel delivered",
};

/** A ride that is over: its page is the trip detail, not the live ride screen. */
export const FINISHED_STATES = ["COMPLETED", "CANCELLED", "NO_CAPTAIN_FOUND", "RETURNED"];

/**
 * The chip on a ride: what the rider reads and its colour, as in the preview. A finished trip is
 * green, any other ending grey, and a trip still to come or going blue. A parcel refused for its
 * contents is "Parcel not taken" where the server says why it was cancelled.
 */
export function rideStatus(ride: { state: string; kind: string; cancel_reason?: string }): { label: string; tone: Tone } {
  const parcel = ride.kind === "PARCEL";
  const refused = parcel && ride.state === "CANCELLED" && ride.cancel_reason === "ITEM_NOT_ALLOWED";
  const label = refused ? "Parcel not taken" : ((parcel ? PARCEL_LABEL[ride.state] : undefined) ?? STATE_LABEL[ride.state]);
  const tone: Tone = ride.state === "COMPLETED" ? "success" : FINISHED_STATES.includes(ride.state) ? "neutral" : "info";
  return { label: label ?? ride.state, tone };
}

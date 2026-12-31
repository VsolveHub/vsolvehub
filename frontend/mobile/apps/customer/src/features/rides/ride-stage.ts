/** What the rider's ride screen shows for each ride state (brief §5.11, rider items 4–8). */
export type RideStage =
  | "booked"
  | "searching"
  | "no_captain"
  | "coming"
  | "arrived"
  | "in_trip"
  | "pay"
  | "returning"
  | "returned"
  | "cancelled";

export function rideStage(state: string): RideStage {
  switch (state) {
    case "BOOKED":
      return "booked";
    case "SEARCHING":
      return "searching";
    case "NO_CAPTAIN_FOUND":
      return "no_captain";
    case "CAPTAIN_ASSIGNED":
      return "coming";
    case "CAPTAIN_ARRIVED":
      return "arrived";
    case "IN_TRIP":
      return "in_trip";
    case "COMPLETED":
      return "pay";
    case "RETURNING":
      return "returning";
    case "RETURNED":
      return "returned";
    default:
      return "cancelled";
  }
}

/** The rider may cancel until the trip starts; after that only support can (V1 rule). A trip
 * booked for later is free to cancel (Taxi brief D9). */
export function canRiderCancel(stage: RideStage): boolean {
  return stage === "booked" || stage === "searching" || stage === "coming" || stage === "arrived";
}

/** The reasons the server accepts for a rider's cancel (agreed on Day 5). */
export const RIDER_CANCEL_REASONS: readonly { code: string; label: string }[] = [
  { code: "CHANGED_MIND", label: "Changed my mind" },
  { code: "CAPTAIN_DELAYED", label: "Captain is late" },
  { code: "WRONG_PICKUP", label: "Wrong pickup" },
  { code: "OTHER", label: "Other" },
];

/** What a trip that found no captain says, under its headline and on its trip page. */
export const NO_CAPTAIN_TEXT = "Every captain near you is busy right now.";

export function cancelledText(cancelledBy: string): string {
  if (cancelledBy === "RIDER") return "You cancelled this ride.";
  if (cancelledBy === "OPERATIONS") return "VSolve support cancelled this ride.";
  return "This ride was cancelled.";
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** "Arriving in about 4 min", or null when the server doesn't know (never guessed). */
export function etaText(etaSeconds: number | null | undefined): string | null {
  if (etaSeconds == null) return null;
  return `Arriving in about ${Math.max(1, Math.round(etaSeconds / 60))} min`;
}

interface LiveRide {
  state: string;
  kind?: string;
  captain: { name: string; eta_s?: number | null; vehicle: { make_model: string } } | null;
}

/**
 * The live sheet's headline while the captain comes (DECISIONS.md V27): the time to the pickup
 * first when the server knows it ("Pickup in 4 min", with who is coming under it), then "Ravi is at
 * the pickup". Null for any other moment, which keeps its own words.
 */
export function liveHeadline(ride: LiveRide): { headline: string; detail: string } | null {
  const captain = ride.captain;
  if (!captain) return null;
  const first = firstName(captain.name);
  const parcel = ride.kind === "PARCEL";
  if (ride.state === "CAPTAIN_ASSIGNED") {
    if (captain.eta_s == null) {
      return {
        headline: `${first} is on the way`,
        detail: parcel ? "Give the pickup PIN to your captain when you meet." : "Your captain is heading to the pickup.",
      };
    }
    const who = parcel ? `${first} is coming for your parcel` : `${first} is on the way`;
    return {
      headline: `Pickup in ${Math.max(1, Math.round(captain.eta_s / 60))} min`,
      detail: `${who} · ${captain.vehicle.make_model}`,
    };
  }
  if (ride.state === "CAPTAIN_ARRIVED") {
    return {
      headline: `${first} is at the pickup`,
      detail: parcel ? "Have the parcel ready and give the pickup PIN." : "Meet your captain and share your start code.",
    };
  }
  return null;
}

interface ShareableRide {
  pickup: { address: string };
  drop: { address: string };
  captain: { name: string; vehicle: { registration_number: string; make_model: string; colour: string } } | null;
}

/** What Share trip sends (brief §5.9): captain's first name, vehicle, pickup and drop. */
export function shareTripText(ride: ShareableRide): string {
  const lines = ["I'm on a VSolve ride."];
  if (ride.captain) {
    const { vehicle } = ride.captain;
    lines.push(
      `Captain: ${firstName(ride.captain.name)}`,
      `Vehicle: ${vehicle.registration_number} (${vehicle.make_model}, ${vehicle.colour})`,
    );
  }
  lines.push(`From: ${ride.pickup.address}`, `To: ${ride.drop.address}`);
  return lines.join("\n");
}

import type { Trip, TripPoint } from "./queries";

/** What the Where-to screen hands to the next one, as route parameters. */
export type TripParams = Record<
  "pickupLat" | "pickupLng" | "pickupLabel" | "dropLat" | "dropLng" | "dropLabel",
  string
> & {
  /** A later pickup time (ISO); absent for now. */
  pickupAt?: string;
  /** A rental: the package in hours; absent for any other trip. */
  rentalHours?: string;
  /** "1" for an outstation trip; then "1" in `roundTrip` with its `returnAt` (ISO). */
  outstation?: string;
  roundTrip?: string;
  returnAt?: string;
};

function point(lat?: string, lng?: string, address?: string): TripPoint | null {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !address) return null;
  return { latitude: latitude.toFixed(6), longitude: longitude.toFixed(6), address };
}

/** A rental's trip: the pickup only, or null if it is missing (Taxi brief D10). */
export function pickupTripFrom(params: Partial<TripParams>): { pickup: TripPoint } | null {
  const pickup = point(params.pickupLat, params.pickupLng, params.pickupLabel);
  return pickup ? { pickup } : null;
}

/** The trip from the Where-to screen, or null if any part is missing or not a number. */
export function tripFrom(params: Partial<TripParams>): Trip | null {
  const pickup = point(params.pickupLat, params.pickupLng, params.pickupLabel);
  const drop = point(params.dropLat, params.dropLng, params.dropLabel);
  return pickup && drop ? { pickup, drop } : null;
}

import type { Ride, Trip, TripPoint } from "./queries";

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
  /** Book again: the vehicle to select first, when it is still offered. */
  vehicle?: string;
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

/** The same kind of trip again, always for now (a booked time may have passed). */
export function sameTripParams(ride: Ride): Record<string, string> {
  const pickup = { pickupLat: ride.pickup.latitude, pickupLng: ride.pickup.longitude, pickupLabel: ride.pickup.address };
  const drop = { dropLat: ride.drop.latitude ?? "", dropLng: ride.drop.longitude ?? "", dropLabel: ride.drop.address };
  if (ride.kind === "RENTAL") return { ...pickup, rentalHours: String(ride.rental_hours) };
  if (ride.kind === "OUTSTATION") {
    return {
      ...pickup,
      ...drop,
      outstation: "1",
      ...(ride.round_trip && ride.return_at ? { roundTrip: "1", returnAt: ride.return_at } : {}),
    };
  }
  return { ...pickup, ...drop };
}

/**
 * The way back (DECISIONS.md V28): the drop becomes the pickup and the pickup the drop, for now.
 * Null when the trip has no drop to start from (a rental).
 */
export function returnTripParams(ride: Ride): Record<string, string> | null {
  if (ride.kind === "RENTAL" || ride.kind === "OUTSTATION" || ride.kind === "PARCEL") return null;
  if (!ride.drop.latitude || !ride.drop.longitude || !ride.drop.address) return null;
  return {
    pickupLat: ride.drop.latitude,
    pickupLng: ride.drop.longitude,
    pickupLabel: ride.drop.address,
    dropLat: ride.pickup.latitude,
    dropLng: ride.pickup.longitude,
    dropLabel: ride.pickup.address,
  };
}

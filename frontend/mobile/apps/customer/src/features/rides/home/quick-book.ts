// What the Rides and Parcel tabs of the Pick up & Drop home show (docs/rides-v3/DECISIONS.md).
// Pure rules: every vehicle, limit and time comes from the server's availability answer.
import type { Schemas } from "@vsolve/api-client";

import type { VehicleType } from "../vehicles";

type Availability = Schemas["Availability"];

/** Home shows the first three ride vehicles, as the preview's "Choose your ride" does. */
const RIDE_TILES = 3;

/** Before the place is known, the vehicles Rides is built for (the tile page listed the same). */
const RIDE_DEFAULT: VehicleType[] = ["BIKE", "AUTO", "CAB"];
const PARCEL_DEFAULT: VehicleType[] = ["BIKE", "AUTO"];

export interface Tile {
  type: VehicleType;
  /** "Up to 10 kg" for a parcel vehicle, from its card; null for a ride or while not known. */
  limit: string | null;
}

/** "Up to 10 kg", "Up to 2.5 kg". */
export function weightText(grams: number): string {
  const kg = grams / 1000;
  return `Up to ${Number.isInteger(kg) ? kg : kg.toFixed(1)} kg`;
}

/** The ride vehicles to show as tiles, cheapest first (the server's order). */
export function rideTiles(availability: Availability | undefined): Tile[] {
  const types = availability ? availability.vehicle_types.slice(0, RIDE_TILES) : RIDE_DEFAULT;
  return types.map((type) => ({ type, limit: null }));
}

/** The parcel vehicles, each with the weight its card allows. */
export function parcelTiles(availability: Availability | undefined): Tile[] {
  if (!availability) return PARCEL_DEFAULT.map((type) => ({ type, limit: null }));
  return availability.parcel.map((limits) => ({ type: limits.vehicle_type, limit: weightText(limits.max_weight_grams) }));
}

/** Book for later, only where Rides runs here (V6): the server's limits, or null to hide it. */
export function laterLimits(availability: Availability | undefined): Schemas["BookAhead"] | null {
  return availability && availability.vehicle_types.length > 0 ? availability.book_ahead : null;
}

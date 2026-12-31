// The approved captain preview's artwork (Partner-Captain-Premium-V3.html), the same pictures the
// Customer app's Rides screens use (apps/customer/src/features/rides/art.ts). About 310 x 270 px.
import type { VehicleType } from "./model/vehicle";

/** A bundled picture, as Metro hands it out. */
type Art = number;

export const VEHICLE_ART: Record<VehicleType, Art> = {
  BIKE: require("../../../assets/rides/bike.png"),
  AUTO: require("../../../assets/rides/auto.png"),
  CAB: require("../../../assets/rides/cab.png"),
  EV_CAB: require("../../../assets/rides/ev-cab.png"),
  PREMIUM: require("../../../assets/rides/premium.png"),
  SUV: require("../../../assets/rides/suv.png"),
  INNOVA: require("../../../assets/rides/innova.png"),
  // No Tempo Traveller picture yet (as in the Customer app): the SUV stands in.
  TEMPO: require("../../../assets/rides/suv.png"),
};

export const PARCEL_ART: Art = require("../../../assets/rides/parcel.png");
export const RENTAL_ART: Art = require("../../../assets/rides/rental.png");
export const OUTSTATION_ART: Art = require("../../../assets/rides/outstation.png");

/** Width over height of the pictures. */
export const ART_RATIO = 310 / 273;

/** The picture for a trip: a parcel, rental or outstation trip has its own, a ride shows its vehicle. */
export function tripArt(trip: { kind?: string | null; vehicle_type?: string | null }): Art {
  if (trip.kind === "PARCEL") return PARCEL_ART;
  if (trip.kind === "RENTAL") return RENTAL_ART;
  if (trip.kind === "OUTSTATION") return OUTSTATION_ART;
  return VEHICLE_ART[(trip.vehicle_type ?? "BIKE") as VehicleType] ?? VEHICLE_ART.BIKE;
}

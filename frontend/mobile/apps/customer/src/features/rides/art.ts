// The preview's artwork (docs/rides-v3/DECISIONS.md V10), cut from its one picture with a clear
// background. Each is about 310 x 270 px: drawn at most ~150 pt wide.
import type { VehicleType } from "./vehicles";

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
  // No Tempo Traveller picture yet: it rides on Rental and Outstation only, which keep their icons.
  TEMPO: require("../../../assets/rides/suv.png"),
};

export const TAB_ART = {
  RIDE: require("../../../assets/rides/cab.png"),
  PARCEL: require("../../../assets/rides/parcel.png"),
  OUTSTATION: require("../../../assets/rides/outstation.png"),
  RENTAL: require("../../../assets/rides/rental.png"),
} as const satisfies Record<string, Art>;

export const PARCEL_ART: Art = require("../../../assets/rides/parcel.png");
export const PLAN_AHEAD_ART: Art = require("../../../assets/rides/plan-ahead.jpg");

/** Width over height of the vehicle pictures. */
export const ART_RATIO = 310 / 273;

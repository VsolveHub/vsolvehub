import { useState } from "react";

import { useCurrentRide } from "../queries";
import { OutstationTripScreen } from "./outstation-trip-screen";
import { ParcelTripScreen } from "./parcel-trip-screen";
import { TripScreen } from "./trip-screen";

/**
 * The captain's job screen: the parcel screen for a Pick up & Drop job, the outstation pages for a
 * private trip between cities, the Rides trip screen for any other ride. The first job's kind is
 * kept after the server stops returning it as current, so its last page is not swapped away.
 */
export function TripRouter() {
  const current = useCurrentRide();
  const kind = current.data?.ride?.kind;
  const [seen, setSeen] = useState(kind);
  // React's "adjust state while rendering": remember it, so the screen is not swapped later.
  if (kind && kind !== seen) setSeen(kind);
  const shown = kind ?? seen;
  if (shown === "PARCEL") return <ParcelTripScreen />;
  return shown === "OUTSTATION" ? <OutstationTripScreen /> : <TripScreen />;
}

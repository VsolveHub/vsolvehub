import { VEHICLE_PAGES, vehiclePath, type VehiclePage as PageName } from "@vsolve/query/vehicle-listing";
import { Redirect, useLocalSearchParams } from "expo-router";

import { VehiclePage } from "@/features/vehicles/vehicle-page";

/** `/rentals/vehicles/{id}/{details|papers|price|preview|status}` (P13 to P17). */
export default function VehicleStep() {
  const { vehicleId, page } = useLocalSearchParams<{ vehicleId: string; page: string }>();
  if (!(VEHICLE_PAGES as readonly string[]).includes(page)) {
    return <Redirect href={vehiclePath(vehicleId) as never} />;
  }
  return <VehiclePage key={`${vehicleId}/${page}`} vehicleId={vehicleId} page={page as PageName} />;
}

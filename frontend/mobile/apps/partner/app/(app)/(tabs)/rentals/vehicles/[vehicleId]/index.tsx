import { useLocalSearchParams } from "expo-router";

import { VehiclePage } from "@/features/vehicles/vehicle-page";

/** `/rentals/vehicles/{id}` (P18). */
export default function EditVehicle() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  return <VehiclePage key={vehicleId} vehicleId={vehicleId} page="edit" />;
}

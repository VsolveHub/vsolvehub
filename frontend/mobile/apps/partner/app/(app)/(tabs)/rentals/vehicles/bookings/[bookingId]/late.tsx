import { useLocalSearchParams } from "expo-router";

import { VehicleLatePage } from "@/features/vehicles/vehicle-road";

/** `/rentals/vehicles/bookings/{id}/late` (P29). */
export default function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <VehicleLatePage key={bookingId} bookingId={bookingId} />;
}

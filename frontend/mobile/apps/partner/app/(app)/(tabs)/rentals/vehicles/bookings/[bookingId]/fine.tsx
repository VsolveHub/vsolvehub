import { useLocalSearchParams } from "expo-router";

import { VehicleFinePage } from "@/features/vehicles/vehicle-after";

/** `/rentals/vehicles/bookings/{id}/fine` (P36). */
export default function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <VehicleFinePage key={bookingId} bookingId={bookingId} />;
}

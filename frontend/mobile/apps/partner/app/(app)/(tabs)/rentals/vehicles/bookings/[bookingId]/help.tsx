import { useLocalSearchParams } from "expo-router";

import { VehicleHelpPage } from "@/features/vehicles/vehicle-road";

/** `/rentals/vehicles/bookings/{id}/help` (P30). */
export default function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <VehicleHelpPage key={bookingId} bookingId={bookingId} />;
}

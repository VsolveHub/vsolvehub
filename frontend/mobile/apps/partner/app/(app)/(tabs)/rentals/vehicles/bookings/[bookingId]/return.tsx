import { useLocalSearchParams } from "expo-router";

import { VehicleReturnPage } from "@/features/vehicles/vehicle-return";

/** `/rentals/vehicles/bookings/{id}/return` (P31 to P35). */
export default function ReturnPage() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <VehicleReturnPage key={bookingId} bookingId={bookingId} />;
}

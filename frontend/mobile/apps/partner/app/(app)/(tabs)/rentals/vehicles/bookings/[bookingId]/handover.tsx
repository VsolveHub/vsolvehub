import { useLocalSearchParams } from "expo-router";

import { VehicleHandover } from "@/features/vehicles/vehicle-handover";

/** `/rentals/vehicles/bookings/{id}/handover` (P25 and P26). */
export default function Page() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <VehicleHandover key={bookingId} bookingId={bookingId} />;
}

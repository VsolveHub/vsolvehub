import { useLocalSearchParams } from "expo-router";

import { VehicleBooking } from "@/features/vehicles/vehicle-booking";

/** `/rentals/vehicles/bookings/{id}` (P22 to P24). */
export default function Page() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <VehicleBooking key={bookingId} bookingId={bookingId} />;
}

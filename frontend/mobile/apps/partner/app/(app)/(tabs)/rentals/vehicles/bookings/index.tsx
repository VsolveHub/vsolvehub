import { partnerTabFrom } from "@vsolve/query/partner-vehicle-booking";
import { useLocalSearchParams } from "expo-router";

import { VehicleBookings } from "@/features/vehicles/vehicle-bookings";

/** `/rentals/vehicles/bookings` (P21). */
export default function Page() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <VehicleBookings key={tab} initialTab={partnerTabFrom(tab)} />;
}

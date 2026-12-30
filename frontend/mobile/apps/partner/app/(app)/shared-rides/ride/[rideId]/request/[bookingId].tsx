import { useLocalSearchParams } from "expo-router";

import { OwnerRequestScreen } from "@/features/shared-rides/request-screens";

export default function Route() {
  const { rideId, bookingId } = useLocalSearchParams<{ rideId: string; bookingId: string }>();
  return <OwnerRequestScreen rideId={rideId} bookingId={bookingId} />;
}

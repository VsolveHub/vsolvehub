import { useLocalSearchParams } from "expo-router";

import { OwnerTripScreen } from "@/features/shared-rides/trip-screen";

export default function Route() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  return <OwnerTripScreen rideId={rideId} />;
}

import { useLocalSearchParams } from "expo-router";

import { OwnerRideScreen } from "@/features/shared-rides/ride-screen";

export default function Route() {
  const { rideId, published } = useLocalSearchParams<{ rideId: string; published?: string }>();
  return <OwnerRideScreen rideId={rideId} published={published === "1"} />;
}

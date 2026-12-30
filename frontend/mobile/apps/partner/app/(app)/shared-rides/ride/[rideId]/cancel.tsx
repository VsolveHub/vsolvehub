import { useLocalSearchParams } from "expo-router";

import { OwnerCancelScreen } from "@/features/shared-rides/ride-screen";

export default function Route() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  return <OwnerCancelScreen rideId={rideId} />;
}

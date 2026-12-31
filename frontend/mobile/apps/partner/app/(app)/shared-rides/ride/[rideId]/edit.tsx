import { useLocalSearchParams } from "expo-router";

import { OwnerEditScreen } from "@/features/shared-rides/post-screen";

export default function Route() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  return <OwnerEditScreen rideId={rideId} />;
}

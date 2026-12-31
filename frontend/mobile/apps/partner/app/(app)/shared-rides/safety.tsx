import { useLocalSearchParams } from "expo-router";

import { OwnerSafetyScreen } from "@/features/shared-rides/care-screens";

export default function Route() {
  const { ride } = useLocalSearchParams<{ ride?: string }>();
  return <OwnerSafetyScreen rideId={ride} />;
}

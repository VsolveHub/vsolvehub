import { useLocalSearchParams } from "expo-router";

import { RideScreen } from "@/features/outstation/ride";

export default function Route() {
  const { rideId, from, to } = useLocalSearchParams<{ rideId: string; from?: string; to?: string }>();
  return <RideScreen rideId={rideId} from={from ?? ""} to={to ?? ""} />;
}

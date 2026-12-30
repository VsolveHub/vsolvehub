import { useLocalSearchParams } from "expo-router";

import { DriverScreen } from "@/features/outstation/ride";

export default function Route() {
  const { rideId, from, to } = useLocalSearchParams<{ rideId: string; from?: string; to?: string }>();
  return <DriverScreen rideId={rideId} from={from ?? ""} to={to ?? ""} />;
}

import { useLocalSearchParams } from "expo-router";

import { PassengersScreen } from "@/features/outstation/passengers";

export default function Route() {
  const { rideId, from, to } = useLocalSearchParams<{ rideId: string; from?: string; to?: string }>();
  return <PassengersScreen rideId={rideId} from={from ?? ""} to={to ?? ""} />;
}

import { useLocalSearchParams } from "expo-router";

import { TripDetailsScreen } from "@/features/rides/view/trip-details-screen";

export default function RidesTripDetailsRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <TripDetailsScreen id={id ?? ""} />;
}

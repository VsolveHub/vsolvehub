import { useLocalSearchParams } from "expo-router";

import { DetailsScreen } from "@/features/outstation/booking";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <DetailsScreen id={bookingId} />;
}

import { useLocalSearchParams } from "expo-router";

import { TrackScreen } from "@/features/outstation/booking";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <TrackScreen id={bookingId} />;
}

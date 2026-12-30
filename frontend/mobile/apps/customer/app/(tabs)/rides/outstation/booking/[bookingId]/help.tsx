import { useLocalSearchParams } from "expo-router";

import { HelpScreen } from "@/features/outstation/trip-care";

export default function Route() {
  const { bookingId, dispute } = useLocalSearchParams<{ bookingId: string; dispute?: string }>();
  return <HelpScreen id={bookingId} dispute={dispute === "1"} />;
}

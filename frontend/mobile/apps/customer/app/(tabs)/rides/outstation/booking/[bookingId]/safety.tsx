import { useLocalSearchParams } from "expo-router";

import { SafetyScreen } from "@/features/outstation/trip-care";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <SafetyScreen id={bookingId} />;
}

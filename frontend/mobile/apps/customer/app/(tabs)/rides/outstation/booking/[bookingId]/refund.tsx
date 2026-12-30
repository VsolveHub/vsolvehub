import { useLocalSearchParams } from "expo-router";

import { RefundScreen } from "@/features/outstation/cancel";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <RefundScreen id={bookingId} />;
}

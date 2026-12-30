import { useLocalSearchParams } from "expo-router";

import { PayScreen } from "@/features/outstation/pay";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <PayScreen id={bookingId} />;
}

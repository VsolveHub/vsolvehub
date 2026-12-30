import { useLocalSearchParams } from "expo-router";

import { ReceiptScreen } from "@/features/outstation/booking";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <ReceiptScreen id={bookingId} />;
}

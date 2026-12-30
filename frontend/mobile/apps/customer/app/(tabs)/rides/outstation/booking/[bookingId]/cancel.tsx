import { useLocalSearchParams } from "expo-router";

import { CancelScreen } from "@/features/outstation/cancel";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <CancelScreen id={bookingId} />;
}

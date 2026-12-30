import { useLocalSearchParams } from "expo-router";

import { BookingScreen } from "@/features/outstation/booking";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <BookingScreen id={bookingId} />;
}

import { useLocalSearchParams } from "expo-router";

import { ChatScreen } from "@/features/outstation/trip-care";

export default function Route() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  return <ChatScreen id={bookingId} />;
}

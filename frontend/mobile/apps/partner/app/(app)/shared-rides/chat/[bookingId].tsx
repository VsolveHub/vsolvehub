import { useLocalSearchParams } from "expo-router";

import { OwnerChatScreen } from "@/features/shared-rides/care-screens";

export default function Route() {
  const { bookingId, ride } = useLocalSearchParams<{ bookingId: string; ride?: string }>();
  return <OwnerChatScreen bookingId={bookingId} rideId={ride} />;
}

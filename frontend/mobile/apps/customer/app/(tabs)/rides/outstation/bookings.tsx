import { useLocalSearchParams } from "expo-router";

import { BookingsScreen } from "@/features/outstation/bookings";

export default function OutstationBookingsRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <BookingsScreen tab={tab === "past" || tab === "alerts" ? tab : "upcoming"} />;
}

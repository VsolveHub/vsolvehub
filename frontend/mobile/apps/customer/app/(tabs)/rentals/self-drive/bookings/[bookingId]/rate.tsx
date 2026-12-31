import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { RateScreen } from "@/features/self-drive/after-screens";

/** `/rentals/self-drive/bookings/{id}/rate` (C41). */
function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <RateScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(Page);

import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { FinesScreen } from "@/features/self-drive/after-screens";

/** `/rentals/self-drive/bookings/{id}/fines` (C40). */
function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <FinesScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(Page);

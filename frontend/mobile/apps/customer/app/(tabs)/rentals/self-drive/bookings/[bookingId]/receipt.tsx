import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { ReceiptScreen } from "@/features/self-drive/after-screens";

/** `/rentals/self-drive/bookings/{id}/receipt` (C42). */
function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <ReceiptScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(Page);

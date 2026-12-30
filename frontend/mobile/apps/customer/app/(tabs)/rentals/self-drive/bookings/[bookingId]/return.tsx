import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { ReturnScreen } from "@/features/self-drive/return-screen";

/** `/rentals/self-drive/bookings/{id}/return` (C34 to C39). */
function ReturnPage() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <ReturnScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(ReturnPage);

import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { ExtendScreen } from "@/features/self-drive/extend-screen";

/** `/rentals/self-drive/bookings/{id}/extend` (C31). */
function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <ExtendScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(Page);

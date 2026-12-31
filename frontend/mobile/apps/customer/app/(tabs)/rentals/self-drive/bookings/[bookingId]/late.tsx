import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { LateScreen } from "@/features/self-drive/late-screen";

/** `/rentals/self-drive/bookings/{id}/late` (C32). */
function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <LateScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(Page);

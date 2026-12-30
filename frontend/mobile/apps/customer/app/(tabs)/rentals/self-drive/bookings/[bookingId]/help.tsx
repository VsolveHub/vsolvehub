import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { HelpScreen } from "@/features/self-drive/help-screen";

/** `/rentals/self-drive/bookings/{id}/help` (C33). */
function Page() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <HelpScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(Page);

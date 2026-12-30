import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { ConditionScreen } from "@/features/self-drive/condition-screen";

/** `/rentals/self-drive/bookings/{id}/condition` (C29). */
function ConditionPage() {
  const { bookingId = "" } = useLocalSearchParams<{ bookingId: string }>();
  return <ConditionScreen key={bookingId} id={bookingId} />;
}

export default withSoftType(ConditionPage);

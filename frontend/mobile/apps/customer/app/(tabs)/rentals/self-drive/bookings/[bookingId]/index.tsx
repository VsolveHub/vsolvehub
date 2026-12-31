import { landedFrom } from "@vsolve/query/vehicle-booking";
import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { RentalScreen } from "@/features/self-drive/rental-screen";

function RentalPage() {
  const { bookingId = "", pay } = useLocalSearchParams<{ bookingId: string; pay?: string }>();
  return <RentalScreen id={bookingId} landed={landedFrom(pay)} />;
}

export default withSoftType(RentalPage);

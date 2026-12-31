import { tabFrom } from "@vsolve/query/vehicle-booking";
import { useLocalSearchParams } from "expo-router";

import { withSoftType } from "@/features/pickup-drop/soft";
import { RentalsScreen } from "@/features/self-drive/rentals-screen";

/** Not behind the launch switch: a rental that has been booked can always be followed. */
function MyRentalsPage() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <RentalsScreen initialTab={tabFrom(tab)} />;
}

export default withSoftType(MyRentalsPage);

import { useLocalSearchParams } from "expo-router";

import { OwnerReceiptScreen } from "@/features/shared-rides/receipt-screen";

export default function Route() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  return <OwnerReceiptScreen rideId={rideId} />;
}

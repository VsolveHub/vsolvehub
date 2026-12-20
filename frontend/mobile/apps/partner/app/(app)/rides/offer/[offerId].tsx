import { useLocalSearchParams } from "expo-router";

import { RideOfferScreen } from "@/features/rides/view/ride-offer-screen";

export default function RidesOfferRoute() {
  const { offerId, action } = useLocalSearchParams<{ offerId: string; action?: string }>();
  return <RideOfferScreen key={offerId} offerId={offerId} action={action} />;
}

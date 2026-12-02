import { useLocalSearchParams } from "expo-router";

import { isAlertAction } from "@/features/offers/view/offer-inbox";
import { OffersGate } from "@/features/offers/view/offers-gate";

export default function Screen() {
  // `?offer=` opens the list on one offer (a Home card, a job alert); `?action=` is an answer
  // already given on the alert's own Accept / Not for me buttons.
  const { offer, action } = useLocalSearchParams<{ offer?: string; action?: string }>();
  return (
    <OffersGate
      focusOfferId={typeof offer === "string" && offer !== "" ? offer : null}
      alertAction={isAlertAction(action) ? action : null}
    />
  );
}

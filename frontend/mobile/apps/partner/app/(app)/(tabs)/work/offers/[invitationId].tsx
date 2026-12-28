import { useLocalSearchParams } from "expo-router";

import { OfferDetailScreen } from "@/features/crew-offer/view/offer-detail-screen";

export default function Screen() {
  const { invitationId, action } = useLocalSearchParams<{ invitationId: string; action?: string }>();
  // `action` comes from the offer card's Accept or Decline (partner app 1.5.3): that dialog opens.
  const initialAnswer = action === "accept" || action === "decline" ? action : undefined;
  return <OfferDetailScreen invitationId={invitationId} initialAnswer={initialAnswer} />;
}

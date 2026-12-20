import { useLocalSearchParams } from "expo-router";

import { EnquiryOfferLinkView } from "@/features/enquiry-offer-link/enquiry-offer-link-view";

/** The Android enquiry alert's link, `vsolvepartner://enquiry-offer?invitation=<id>&action=<answer>`. */
export default function EnquiryOfferRoute() {
  const { invitation, action } = useLocalSearchParams<{ invitation?: string; action?: string }>();
  return <EnquiryOfferLinkView key={invitation} invitationId={invitation} action={action} />;
}

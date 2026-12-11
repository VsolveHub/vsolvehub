import { Redirect, useLocalSearchParams, type Href } from "expo-router";

/** The Android ride alert's link, `vsolvepartner://rides/offer?offer=<id>&action=<answer>`. */
export default function RidesOfferLinkRoute() {
  const { offer, action } = useLocalSearchParams<{ offer?: string; action?: string }>();
  if (!offer) return <Redirect href="/rides" />;
  const answer = action === "accept" || action === "decline" ? `?action=${action}` : "";
  return <Redirect href={`/rides/offer/${encodeURIComponent(offer)}${answer}` as Href} />;
}

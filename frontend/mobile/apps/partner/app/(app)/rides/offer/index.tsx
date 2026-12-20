import { Redirect, useFocusEffect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback } from "react";

/** The Android ride alert's link, `vsolvepartner://rides/offer?offer=<id>&action=<answer>`. */
export default function RidesOfferLinkRoute() {
  const router = useRouter();
  const { offer, action } = useLocalSearchParams<{ offer?: string; action?: string }>();
  const answer = action === "accept" || action === "decline" ? `?action=${action}` : "";
  const href = offer ? `/rides/offer/${encodeURIComponent(offer)}${answer}` : null;

  // `dismissTo` goes back to a request screen that is already open, else takes this one's place.
  useFocusEffect(
    useCallback(() => {
      if (href) router.dismissTo(href as Href);
    }, [href, router]),
  );

  return href ? null : <Redirect href="/rides" />;
}

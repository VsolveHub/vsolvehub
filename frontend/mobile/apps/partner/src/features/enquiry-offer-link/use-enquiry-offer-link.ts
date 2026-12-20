import { useRouter, type Href } from "expo-router";
import { useEffect, useRef } from "react";

import { useAcceptEnquiry, useDeclineEnquiry } from "@/features/enquiry/queries";

/**
 * No reason is asked on a lock-screen "Not for me", and the server requires one: `OTHER` is the
 * published code for a pass with no reason.
 */
const PASS_REASON = "OTHER" as const;

export type EnquiryOfferAction = "accept" | "decline" | null;

export function readEnquiryOfferAction(value: string | undefined): EnquiryOfferAction {
  return value === "accept" || value === "decline" ? value : null;
}

/**
 * The enquiry offer alert's link (`vsolvepartner://enquiry-offer?invitation=<id>&action=<answer>`).
 * With an answer it is sent once, then the Partner lands on the enquiry (taken) or on Work (passed);
 * with none it just opens the enquiry. A failure stays here so the screen can say why.
 */
export function useEnquiryOfferLink(invitationId: string | undefined, action: EnquiryOfferAction) {
  const router = useRouter();
  const id = invitationId ?? "";
  const accept = useAcceptEnquiry(id);
  const decline = useDeclineEnquiry(id);
  // One send per link, however often this re-renders.
  const handled = useRef<string | null>(null);

  useEffect(() => {
    const link = `${id}:${action ?? ""}`;
    if (handled.current === link) return;
    handled.current = link;
    if (id === "") {
      router.replace("/work" as Href);
    } else if (action === "accept") {
      accept.mutate(undefined, { onSuccess: () => router.replace(`/work/enquiries/${id}` as Href) });
    } else if (action === "decline") {
      decline.mutate({ reasonCode: PASS_REASON }, { onSuccess: () => router.replace("/work" as Href) });
    } else {
      router.replace(`/work/enquiries/${id}` as Href);
    }
  }, [id, action, accept, decline, router]);

  const error = action === "accept" ? accept.error : action === "decline" ? decline.error : null;
  return { error, openEnquiry: () => router.replace(`/work/enquiries/${id}` as Href), leave: () => router.replace("/work" as Href) };
}

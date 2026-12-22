import { ErrorState, Spinner, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { View } from "react-native";

import {
  isCommandInProgress,
  isEnquiryExpired,
  isEnquiryForbidden,
  isSlotsExhausted,
} from "@/features/enquiry/queries";

import { readEnquiryOfferAction, useEnquiryOfferLink } from "./use-enquiry-offer-link";

/** Sends the answer from an enquiry offer alert, or shows why it could not be sent. */
export function EnquiryOfferLinkView({ invitationId, action }: { invitationId?: string; action?: string }) {
  const t = useT();
  const link = useEnquiryOfferLink(invitationId, readEnquiryOfferAction(action));

  if (link.error) {
    const shown = describeError(link.error, "mutation");
    // A same-key request is still running: the enquiry itself says how it ended, so open it.
    const reread = isCommandInProgress(link.error);
    const settled = isEnquiryExpired(link.error) || isSlotsExhausted(link.error) || isEnquiryForbidden(link.error);
    return (
      <ErrorState
        title={shown.title}
        message={shown.message}
        severity={settled || reread ? "info" : "error"}
        actionLabel={t("common.back")}
        onAction={reread ? link.openEnquiry : link.leave}
      />
    );
  }

  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t("common.loading")} className="flex-1 items-center justify-center bg-canvas">
      <Spinner size="lg" />
    </View>
  );
}

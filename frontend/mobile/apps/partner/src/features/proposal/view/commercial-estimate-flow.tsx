// Ported from frontend/apps/partner/features/proposal/view/commercial-estimate-flow.tsx
import { describeError } from "@vsolve/query/native";
import { Button, Card, ErrorState, Text, useT } from "@vsolve/mobile-ui";
import { router } from "expo-router";
import { ScrollView } from "react-native";

import type { EnquiryRecord } from "@/features/enquiry/model/wire";
import { isVisitNotCompleted } from "@/features/visit/queries";
import type { SiteVisit } from "@/features/visit/model/visit-state";

import {
  commercialEstimateFromProposal,
  type ProposalRequest,
} from "../model/commercial-estimate-draft";
import {
  isCustomTitleScreened,
  isProposalWindowClosed,
  isRateOutsideBand,
  useSubmitProposal,
  type Proposal,
} from "../queries";
import { clearSavedCommercialEstimate } from "./commercial-estimate-composer";
import { RateCardEstimateComposer } from "./rate-card-estimate-composer";
import { EstimateClosedDialog } from "./rate-card/estimate-closed-dialog";

/**
 * The item-wise / labour-wise estimate, wired to the submit that already works.
 *
 * Mounts the rate-card composer over the autosaved per-invitation draft and owns the guards
 * around sending: the visit must be closed, the window must be open, and a sent estimate must
 * not reappear as a half-filled form on the vendor's next visit to the enquiry.
 *
 * The submit body comes back from the composer itself rather than being rebuilt here, because
 * the composer only enables Send once the server's own preview has priced exactly that body.
 */

export interface CommercialEstimateFlowProps {
  readonly enquiry: EnquiryRecord;
  readonly visit: SiteVisit | null;
  readonly enquiryHref: string;
  readonly supersedesRevision: number;
  readonly currentProposal: Proposal | null;
  readonly onSubmitted: (proposal: Proposal) => void;
}

export function CommercialEstimateFlow({
  enquiry,
  visit,
  enquiryHref,
  supersedesRevision,
  currentProposal,
  onSubmitted,
}: CommercialEstimateFlowProps) {
  const t = useT();
  const submit = useSubmitProposal();

  const visitIsOpen = visit !== null && visit.status !== "COMPLETED";
  const refusedForVisit = isVisitNotCompleted(submit.error);
  const windowClosed = isProposalWindowClosed(submit.error);
  // A line-level refusal (1.48.0) is rendered beside the line by the composer, not as a banner
  // above it: the banner would name the range and the row would not, which is the wrong way round.
  const lineRefusal = isRateOutsideBand(submit.error) || isCustomTitleScreened(submit.error);
  const presentation =
    submit.error && !refusedForVisit && !windowClosed
      ? describeError(submit.error, "mutation")
      : null;
  const materialMode = enquiry.materialFulfilmentMode;

  function handleSend(request: ProposalRequest): void {
    if (visit === null || submit.isPending) return;
    submit.mutate(
      {
        body: request,
        supersedesRevision,
        requirementId: enquiry.requirementId,
        invitationId: enquiry.id,
      },
      {
        onSuccess: (proposal) => {
          void clearSavedCommercialEstimate(enquiry.id);
          onSubmitted(proposal);
        },
      },
    );
  }

  if (visit === null) {
    return (
      <ScrollView className="flex-1" contentContainerClassName="px-4 py-4">
        <Card className="gap-3 p-4">
          <Text accessibilityRole="header" className="text-base font-semibold text-text">
            {t("proposal.commercialFlow.noVisitTitle")}
          </Text>
          <Text className="text-sm leading-6 text-text-secondary">
            {t("proposal.commercialFlow.noVisitBody")}
          </Text>
          <Button onClick={() => router.replace(enquiryHref as never)}>
            {t("proposal.commercialFlow.backToEnquiry")}
          </Button>
        </Card>
      </ScrollView>
    );
  }

  if (materialMode !== "CUSTOMER_PROCURES" && materialMode !== "PARTNER_TURNKEY") {
    return (
      <ScrollView className="flex-1" contentContainerClassName="px-4 py-4">
        <ErrorState
          title={t("proposal.commercialFlow.notConfiguredTitle")}
          message={t("proposal.commercialFlow.notConfiguredMessage")}
          actionLabel={t("proposal.commercialFlow.backToEnquiry")}
          onAction={() => router.replace(enquiryHref as never)}
          severity="warning"
        />
      </ScrollView>
    );
  }

  const blockingNotice =
    visitIsOpen || refusedForVisit ? (
      <ErrorState
        inline
        title={t("proposal.commercialFlow.closeVisitTitle")}
        message={t("proposal.commercialFlow.closeVisitMessage")}
        severity="warning"
        actionLabel={t("proposal.commercialFlow.goToEnquiry")}
        onAction={() => router.replace(enquiryHref as never)}
      />
    ) : presentation && !lineRefusal ? (
      <ErrorState
        inline
        title={presentation.title}
        message={presentation.message}
        severity={presentation.severity}
        actionLabel={t("common.tryAgain")}
        onAction={() => submit.reset()}
        reference={presentation.reference}
      />
    ) : null;
  const notice = (
    <>
      {currentProposal !== null ? (
        <ErrorState
          inline
          severity="info"
          title={t("proposal.commercialFlow.revisingTitle", { revision: currentProposal.revision })}
          message={t("proposal.commercialFlow.revisingMessage", { next: currentProposal.revision + 1 })}
        />
      ) : null}
      {blockingNotice}
    </>
  );

  return (
    <>
      <RateCardEstimateComposer
        onExit={() => router.replace(enquiryHref as never)}
        invitationId={enquiry.id}
        siteVisitId={visit.id}
        serviceName={enquiry.serviceName}
        brief={enquiry.brief}
        pricingSkillCode={enquiry.pricingSkillCode}
        materialFulfilmentMode={materialMode}
        visitCompleted={visit.status === "COMPLETED"}
        initialDraft={
          currentProposal === null ? null : commercialEstimateFromProposal(currentProposal)
        }
        isSubmitting={submit.isPending}
        submitError={submit.error}
        onSend={handleSend}
        notice={notice}
      />
      {windowClosed ? <EstimateClosedDialog /> : null}
    </>
  );
}

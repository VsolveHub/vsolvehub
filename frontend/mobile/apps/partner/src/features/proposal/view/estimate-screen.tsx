// Ported from frontend/apps/partner/features/proposal/view/onsite-screen.tsx
import { describeError } from "@vsolve/query/native";
import { Button, Card, ErrorState, Spinner, Text, useT, COLOR_TOKENS} from "@vsolve/mobile-ui";
import { router } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { planVisitOf, readEnquiryRecord } from "@/features/enquiry/model/wire";
import { isEnquiryForbidden, usePartnerEnquiry } from "@/features/enquiry/queries";

import { traceForInvitation, type Proposal } from "../model/proposal-state";
import { useMyProposals } from "../queries";
import { CommercialEstimateFlow } from "./commercial-estimate-flow";

/**
 * The route half of the on-site estimate.
 *
 * A screen of its own rather than a section of the enquiry: it is opened at a different
 * moment, standing in the customer's flat with the tape measure still out.
 *
 * The revision it is superseding comes from the server (`GET /proposals/?requirement=`): a
 * submission whose `supersedesRevision` is wrong would replay the first estimate through the
 * idempotency key, so the composer mounts only once that read has answered.
 */
export function EstimateScreen({ invitationId }: { invitationId: string }) {
  const t = useT();
  const [sent, setSent] = useState<Proposal | null>(null);
  const query = usePartnerEnquiry(invitationId);
  const enquiryHref = `/work/enquiries/${invitationId}`;

  const back = (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.replace(enquiryHref as never)}
      className="min-h-11 flex-row items-center gap-2 self-start"
    >
      <ArrowLeft size={16} color={COLOR_TOKENS.text} />
      <Text className="text-sm font-semibold text-action-secondary">
        {t("proposal.screens.onsite.backToEnquiry")}
      </Text>
    </Pressable>
  );

  if (query.isPending) {
    return (
      <View className="flex-1 gap-4 bg-canvas px-4 py-4">
        {back}
        <View
          accessibilityLabel={t("proposal.screens.onsite.loading")}
          className="flex-row items-center justify-center gap-2 py-8"
        >
          <Spinner size="sm" />
          <Text className="text-text-secondary">{t("proposal.screens.onsite.loading")}</Text>
        </View>
      </View>
    );
  }

  if (query.isError || query.data === undefined) {
    // No error object means the read answered with nothing: say so in the catalogue's words.
    const presentation = query.error
      ? describeError(query.error, "read")
      : {
          title: t("proposal.screens.onsite.didNotLoad"),
          message: t("proposal.screens.onsite.didNotLoad"),
          severity: "error" as const,
          reference: null,
        };
    const forbidden = isEnquiryForbidden(query.error);
    return (
      <View className="flex-1 gap-4 bg-canvas px-4 py-4">
        {back}
        <ErrorState
          title={forbidden ? t("proposal.screens.onsite.forbidden.title") : presentation.title}
          message={
            forbidden ? t("proposal.screens.onsite.forbidden.message") : presentation.message
          }
          severity={presentation.severity}
          actionLabel={forbidden ? undefined : t("common.tryAgain")}
          onAction={forbidden ? undefined : () => void query.refetch()}
          reference={presentation.reference}
        />
      </View>
    );
  }

  const record = readEnquiryRecord(query.data);

  return (
    <View className="flex-1 bg-canvas">
      {sent ? (
        <SentConfirmation proposal={sent} enquiryHref={enquiryHref} />
      ) : (
        <EstimateWithRevision enquiry={record} enquiryHref={enquiryHref} onSubmitted={setSent} />
      )}
    </View>
  );
}

/**
 * Waits for the revision number before mounting the composer. A failed read says so rather
 * than defaulting to revision 0.
 */
function EstimateWithRevision({
  enquiry,
  enquiryHref,
  onSubmitted,
}: {
  readonly enquiry: ReturnType<typeof readEnquiryRecord>;
  readonly enquiryHref: string;
  readonly onSubmitted: (proposal: Proposal) => void;
}) {
  const t = useT();
  const mine = useMyProposals(enquiry.requirementId);

  if (mine.isPending) {
    return (
      <View
        accessibilityLabel={t("proposal.screens.onsite.checking")}
        className="flex-1 flex-row items-center justify-center gap-2"
      >
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("proposal.screens.onsite.checking")}</Text>
      </View>
    );
  }

  if (mine.isError) {
    const presentation = describeError(mine.error, "read");
    return (
      <View className="px-4 py-4">
        <Button variant="ghost" onPress={() => router.replace(enquiryHref as never)}>
          {t("proposal.screens.onsite.backToEnquiry")}
        </Button>
        <ErrorState
          title={t("proposal.screens.onsite.checkFailed.title")}
          message={t("proposal.screens.onsite.checkFailed.message", { message: presentation.message })}
          severity={presentation.severity}
          actionLabel={t("common.tryAgain")}
          onAction={() => void mine.refetch()}
          reference={presentation.reference}
        />
      </View>
    );
  }

  const trace = traceForInvitation({ proposals: mine.data.results, invitationId: enquiry.id });
  const visit = planVisitOf(enquiry.siteVisits);
  const supersedesRevision = trace.current?.revision ?? 0;

  return (
    <CommercialEstimateFlow
      enquiry={enquiry}
      visit={visit}
      enquiryHref={enquiryHref}
      supersedesRevision={supersedesRevision}
      currentProposal={trace.current}
      onSubmitted={onSubmitted}
    />
  );
}

/**
 * What a sent estimate says. The revision shown is the server's echo of what it accepted.
 */
function SentConfirmation({
  proposal,
  enquiryHref,
}: {
  readonly proposal: Proposal;
  readonly enquiryHref: string;
}) {
  const t = useT();
  return (
    <ScrollView className="flex-1" contentContainerClassName="px-4 py-4">
      <Card className="gap-3 p-4">
        <Text accessibilityRole="header" className="text-base font-semibold text-text">
          {t("proposal.screens.onsite.sent.title")}
        </Text>
        <Text className="text-sm leading-5 text-text-secondary">
          {t("proposal.screens.onsite.sent.waiting")}
        </Text>
        <Text className="text-sm leading-6 text-text-secondary">
          {t("proposal.screens.onsite.sent.revision", {
            revision: proposal.revision,
            when: new Date(proposal.submitted_at).toLocaleString(),
          })}
        </Text>
        <Button onClick={() => router.replace("/work/all" as never)}>
          {t("proposal.screens.onsite.sent.goToWork")}
        </Button>
        <Button variant="outline" onClick={() => router.replace(enquiryHref as never)}>
          {t("proposal.screens.onsite.sent.viewEnquiry")}
        </Button>
      </Card>
    </ScrollView>
  );
}

// Ported from frontend/apps/partner/features/proposal/view/onsite-screen.tsx
import { describeError } from "@vsolve/query/native";
import { Button, ErrorState, Spinner, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";

import { planVisitOf, readEnquiryRecord } from "@/features/enquiry/model/wire";
import { isEnquiryForbidden, usePartnerEnquiry } from "@/features/enquiry/queries";
import { CommercialEstimateComposer, clearSavedCommercialEstimate } from "@/features/proposal/view/commercial-estimate-composer";
import type { ProposalRequest } from "@/features/proposal/model/commercial-estimate-draft";
import { useMyProposals, useSubmitProposal } from "@/features/proposal/queries";
import { visitPermissionsFor } from "@/features/visit/model/visit-state";

export function EstimateScreen({ invitationId }: { invitationId: string }) {
  const t = useT();
  const enquiry = usePartnerEnquiry(invitationId);
  if (enquiry.isPending) {
    return (
      <View className="flex-1 flex-row items-center justify-center gap-2 bg-canvas">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("screens.loadingThisEstimate")}</Text>
      </View>
    );
  }
  if (enquiry.isError || enquiry.data === undefined) {
    const forbidden = isEnquiryForbidden(enquiry.error);
    return (
      <ErrorState
        title={forbidden ? "This enquiry is not yours" : "We could not load this estimate"}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={forbidden ? undefined : "Try again"}
        onAction={forbidden ? undefined : () => void enquiry.refetch()}
      />
    );
  }
  return <EstimateForm invitationId={invitationId} detail={enquiry.data} />;
}

function EstimateForm({
  invitationId,
  detail,
}: {
  invitationId: string;
  detail: NonNullable<ReturnType<typeof usePartnerEnquiry>["data"]>;
}) {
  const t = useT();
  const router = useRouter();
  const record = readEnquiryRecord(detail);
  const visit = planVisitOf(record.siteVisits);
  const permissions = visitPermissionsFor(visit);
  const proposals = useMyProposals(record.requirementId);
  const submit = useSubmitProposal();
  const latest = proposals.data?.results?.[0];
  const supersedes = latest?.revision ?? 0;

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-3 px-4 py-6">
      <Text className="text-2xl font-extrabold text-text">{t("stays.enquiry.estimate")}</Text>
      {latest ? (
        <Text className="text-sm text-text-secondary">
          {t("screens.lastQuoteRevision", { formatMoney: formatMoney(latest.total_paise), revision: latest.revision })}</Text>
      ) : null}
      {permissions.canEstimate && visit ? (
        <>
          <CommercialEstimateComposer
            invitationId={invitationId}
            siteVisitId={visit.id}
            serviceName={record.serviceName}
            archetype={record.archetype}
            isSubmitting={submit.isPending}
            onSend={(request: ProposalRequest) => {
              if (submit.isPending) return;
              submit.mutate(
                { body: request, supersedesRevision: supersedes, requirementId: record.requirementId, invitationId },
                {
                  onSuccess: () => {
                    clearSavedCommercialEstimate(invitationId);
                    router.replace(`/work/enquiries/${invitationId}` as never);
                  },
                },
              );
            }}
          />
          {submit.error ? <Text className="text-sm text-danger-text">{describeError(submit.error, "mutation").message}</Text> : null}
        </>
      ) : (
        <Text className="text-sm text-text-secondary">{t("screens.finishTheVisitBeforeSendingAn")}</Text>
      )}
      <Button variant="ghost" onPress={() => router.replace(`/work/enquiries/${invitationId}` as never)}>
        {t("proposal.tap.composer.backToEnquiry")}
      </Button>
    </ScrollView>
  );
}

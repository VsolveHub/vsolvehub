// Ported from frontend/apps/partner/features/visit/view/visit-screen.tsx
import { describeError } from "@vsolve/query/native";
import { Button, ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { planVisitOf, readEnquiryRecord } from "@/features/enquiry/model/wire";
import { isEnquiryForbidden, usePartnerEnquiry } from "@/features/enquiry/queries";
import { describeVisitStatus, visitPermissionsFor } from "@/features/visit/model/visit-state";
import { useCompleteVisit, useReportCustomerNoShow } from "@/features/visit/queries";

export function VisitScreen({ invitationId }: { invitationId: string }) {
  const t = useT();
  const router = useRouter();
  const enquiry = usePartnerEnquiry(invitationId);
  const complete = useCompleteVisit(invitationId);
  const noShow = useReportCustomerNoShow(invitationId);
  if (enquiry.isPending) {
    return (
      <View className="flex-1 flex-row items-center justify-center gap-2 bg-canvas">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("visit.arrival.loading")}</Text>
      </View>
    );
  }
  if (enquiry.isError || enquiry.data === undefined) {
    const forbidden = isEnquiryForbidden(enquiry.error);
    return (
      <ErrorState
        title={forbidden ? t("visit.screen.forbidden.title") : t("visit.screen.unavailable.title")}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={forbidden ? undefined : t("common.tryAgain")}
        onAction={forbidden ? undefined : () => void enquiry.refetch()}
      />
    );
  }
  const record = readEnquiryRecord(enquiry.data);
  const visit = planVisitOf(record.siteVisits);
  const permissions = visitPermissionsFor(visit);
  const copy = visit ? describeVisitStatus(visit.status, t) : null;

  return (
    <View className="flex-1 gap-3 bg-canvas px-4 py-6">
      <Text className="text-2xl font-extrabold text-text">{copy?.label ?? t("visit.screen.noVisit.title")}</Text>
      {copy ? <Text className="text-sm text-text-secondary">{copy.meaning}</Text> : null}
      {complete.error ? <Text className="text-sm text-danger-text">{describeError(complete.error, "mutation").message}</Text> : null}
      {permissions.canComplete && visit ? (
        <Button
          loading={complete.isPending}
          loadingLabel={t("proposal.presets.work.snagging")}
          onPress={() => complete.mutate({ siteVisitId: visit.id })}
        >
          {t("visit.actionBar.finishVisit")}
        </Button>
      ) : null}
      {permissions.canReportCustomerNoShow && visit ? (
        <Button
          variant="ghost"
          loading={noShow.isPending}
          onPress={() => noShow.mutate({ siteVisitId: visit.id })}
        >
          {t("screens.customerWasNotThere")}
        </Button>
      ) : null}
      {permissions.canEstimate ? (
        <Button onPress={() => router.push(`/work/enquiries/${invitationId}/estimate` as never)}>{t("visit.actionBar.writeEstimate")}</Button>
      ) : null}
      <Button variant="ghost" onPress={() => router.replace(`/work/enquiries/${invitationId}` as never)}>
        {t("proposal.tap.composer.backToEnquiry")}
      </Button>
    </View>
  );
}

// Ported from the focused-stage branch of frontend/apps/partner/features/engagement/view/engagement-detail.tsx
import { describeError, isEngagementNotFound, orderedStages } from "@vsolve/query/native";
import { Badge, Card, Disclosure, ErrorState, Skeleton, SkeletonRegion, Text, useT, COLOR_TOKENS} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { describeEngagementStatus, getProjectWording } from "@/features/engagement/model/engagement-copy";
import { usePartnerEngagement } from "@/features/engagement/queries";
import { BookingSupport } from "@/features/work-stack/view/booking-support";
import { CompletionRating } from "@/features/work-stack/view/completion-rating";

import { AgreementPanel } from "./agreement-panel";
import { AmendmentPanel } from "./amendment-panel";
import { EngagementHistory } from "./engagement-history";
import { PayoutPanel } from "./payout-panel";
import { StagePanel } from "./stage-panel";

/** One project stage as a focused workspace: the stage, then agreement, changes and history behind taps. */
export function EngagementStageScreen({ engagementId, stageId }: { engagementId: string; stageId: string }) {
  const t = useT();
  const router = useRouter();
  const query = usePartnerEngagement(engagementId);
  const wording = getProjectWording(t);

  const back = (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t("work.engagementDetail.allParentMany", { parentMany: wording.parentMany })}
      onPress={() => router.push("/work" as never)}
      className="min-h-11 flex-row items-center gap-2 self-start py-1"
    >
      <ArrowLeft size={16} color={COLOR_TOKENS.action} />
      <Text className="text-sm font-semibold text-action">
        {t("work.engagementDetail.allParentMany", { parentMany: wording.parentMany })}
      </Text>
    </Pressable>
  );

  if (query.isPending) {
    return (
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 p-4">
        {back}
        <SkeletonRegion loading label={t("work.engagementDetail.loading", { parent: wording.parent })}>
          <View className="gap-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-32 w-full" />
          </View>
        </SkeletonRegion>
      </ScrollView>
    );
  }

  if (query.isError) {
    const presentation = describeError(query.error, "read");
    const gone = isEngagementNotFound(query.error);
    return (
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 p-4">
        {back}
        <ErrorState
          title={gone ? t("work.engagementDetail.notYours.title", { parent: wording.parent }) : presentation.title}
          message={gone ? t("work.engagementDetail.notYours.message", { parent: wording.parent }) : presentation.message}
          severity={presentation.severity}
          actionLabel={gone ? undefined : t("common.tryAgain")}
          onAction={gone ? undefined : () => void query.refetch()}
          reference={presentation.reference}
        />
      </ScrollView>
    );
  }

  const engagement = query.data;
  const stage = orderedStages(engagement).find((row) => row.id === stageId) ?? null;

  if (stage === null) {
    return (
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 p-4">
        {back}
        <ErrorState
          title={t("work.engagementDetail.stageNotPart.title")}
          message={t("work.engagementDetail.stageNotPart.message")}
          severity="warning"
        />
      </ScrollView>
    );
  }

  const status = describeEngagementStatus(engagement, wording, t);

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 p-4">
      {back}

      <View className="gap-2">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-xl font-semibold text-text">{t("work.engagementDetail.stageWorkspace")}</Text>
          {status ? (
            <Badge tone={status.tone} dot>
              {status.label}
            </Badge>
          ) : (
            <Badge tone="neutral">{t("work.engagementDetail.statusUnknown")}</Badge>
          )}
        </View>
        <Text className="text-sm text-text-secondary">{t("work.engagementDetail.stageWorkspaceHint")}</Text>
      </View>

      <View className="gap-3">
        <Text className="text-xs font-semibold uppercase text-text-muted">{t("work.engagementDetail.currentStage")}</Text>
        <StagePanel engagement={engagement} stage={stage} wording={wording} dayHref={null} compact workspace="project" />
      </View>

      <Card className="gap-3 p-4">
        <Disclosure
          summary={t("work.engagementDetail.disclosure.agreementAndPayment")}
          hint={t("work.engagementDetail.disclosure.jobDetails")}
        >
          <View className="gap-3">
            <AgreementPanel engagement={engagement} wording={wording} />
            <PayoutPanel engagement={engagement} wording={wording} />
          </View>
        </Disclosure>
        <Disclosure summary={t("work.engagementDetail.disclosure.changeAgreedWork")} hint={t("common.optional")}>
          <AmendmentPanel engagement={engagement} wording={wording} />
        </Disclosure>
        <Disclosure
          summary={t("work.engagementDetail.disclosure.jobHistory")}
          hint={t("work.engagementDetail.disclosure.timeline")}
        >
          <EngagementHistory engagement={engagement} wording={wording} />
        </Disclosure>
      </Card>

      <BookingSupport reference={engagement.id} />
      <CompletionRating
        subject="engagement"
        id={engagement.id}
        isComplete={["COMPLETED", "WARRANTY", "CLOSED"].includes(engagement.status)}
      />
    </ScrollView>
  );
}

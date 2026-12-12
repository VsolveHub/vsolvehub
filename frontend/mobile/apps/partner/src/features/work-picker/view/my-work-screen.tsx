// Ported from frontend/apps/partner/features/work-picker/view/my-work-screen.tsx
import { Badge, Button, ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { myWorkGroups, type MyWorkGroup, type OfferableService, type WorkGroupStatus } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { Linking, Pressable, ScrollView, View } from "react-native";

import { usePartnerApplication } from "@/features/application/queries";
import { useWorkCatalog } from "@/features/catalog/queries";
import { PARTNER_SUPPORT_PHONE } from "@/features/support/contact";

import { useWorkRequests } from "../queries";
import { WorkKindTag } from "./work-kind-tag";

const STATUS_TONE: Record<WorkGroupStatus, "success" | "info" | "warning" | "neutral" | "danger"> = {
  LIVE: "success",
  CHECKING: "info",
  NEEDS_FIX: "warning",
  PAUSED: "neutral",
  NOT_APPROVED: "danger",
};

/** Me › My work: every group the Partner works in, and one word for where it stands. */
export function MyWorkScreen() {
  const t = useT();
  const router = useRouter();
  const catalog = useWorkCatalog();
  const application = usePartnerApplication();
  const work = useWorkRequests();

  const isPending = catalog.isPending || application.isPending || work.isPending;
  const isError = catalog.isError || application.isError || work.isError;

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-4 py-5">
      <View className="gap-2">
        <Text className="text-xl font-bold text-navy-900">{t("work.mine.title")}</Text>
        <Text className="text-sm text-text-secondary">{t("work.mine.description")}</Text>
        <Button className="self-start" onPress={() => router.push("/me/work/add" as never)}>
          {t("work.mine.add")}
        </Button>
      </View>

      {isPending ? (
        <View className="flex-row items-center gap-2 py-4">
          <Spinner size="sm" />
          <Text className="text-sm text-text-secondary">{t("work.mine.loading")}</Text>
        </View>
      ) : isError ? (
        <ErrorState
          title={t("work.mine.loadError")}
          message={t("apply.common.checkConnectionAndRetry")}
          actionLabel={t("common.tryAgain")}
          onAction={() => {
            void catalog.refetch();
            void application.refetch();
            void work.refetch();
          }}
        />
      ) : (
        <GroupList
          groups={myWorkGroups({
            services: catalog.data?.services ?? ([] as OfferableService[]),
            fixedVariantIds: application.data?.service_variant_ids ?? [],
            applicationApproved: application.data?.status === "APPROVED",
            workRequests: work.data?.work_requests ?? [],
          })}
          hasFixedPrice={(application.data?.service_variant_ids.length ?? 0) > 0}
          onFix={(key) => router.push(`/me/work/add?fix=${encodeURIComponent(key)}` as never)}
        />
      )}
    </ScrollView>
  );
}

function GroupList({
  groups,
  hasFixedPrice,
  onFix,
}: {
  groups: readonly MyWorkGroup[];
  hasFixedPrice: boolean;
  onFix: (key: string) => void;
}) {
  const t = useT();
  if (groups.length === 0) {
    return (
      <Text className="rounded-card border border-line bg-surface p-4 text-sm text-text-secondary">
        {t("work.mine.empty")}
      </Text>
    );
  }
  return (
    <View className="gap-2.5">
      {groups.map((group) => (
        <View key={group.key} className="gap-2 rounded-card border border-line bg-surface p-3.5">
          <Badge tone={STATUS_TONE[group.status]}>{t(`work.mine.status.${group.status}`)}</Badge>
          <View>
            <Text className="text-xs font-semibold text-text-muted">{group.categoryName}</Text>
            <Text className="text-base font-bold text-navy-900">{group.name}</Text>
          </View>
          <View className="flex-row flex-wrap gap-1">
            {group.kinds.map((kind) => (
              <WorkKindTag key={kind} kind={kind} />
            ))}
          </View>
          <Text className="text-xs text-text-secondary">
            {t("work.mine.liveCount", { live: group.liveJobs, total: group.totalJobs })}
          </Text>
          {group.note ? (
            <Text className="rounded-control bg-warning-surface px-3 py-2 text-sm text-warning-text">
              {group.note}
            </Text>
          ) : null}
          {group.status === "NEEDS_FIX" ? (
            <Button variant="outline" size="sm" className="self-start" onPress={() => onFix(group.key)}>
              {t("work.mine.fix")}
            </Button>
          ) : null}
        </View>
      ))}
      {hasFixedPrice ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`tel:${PARTNER_SUPPORT_PHONE}`)}>
          <Text className="text-xs text-text-muted underline">{t("work.mine.fixedNote")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

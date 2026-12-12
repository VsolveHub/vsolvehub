// Ported from frontend/apps/partner/features/work-picker/view/add-work-screen.tsx
import { Button, ErrorState, Spinner, Text, useT, useToast } from "@vsolve/mobile-ui";
import {
  allDetailsComplete,
  describeError,
  applyPicks,
  unavailableForAddWork,
  workGroupKey,
  workRequestDrafts,
  type MainCategory,
  type OfferableService,
  type WorkKind,
  type WorkRequestDraft,
} from "@vsolve/query/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { usePartnerApplication } from "@/features/application/queries";
import { useWorkCatalog } from "@/features/catalog/queries";

import { useSendWorkRequests, useWorkRequests } from "../queries";
import { WorkDetailsForm } from "./work-details-form";
import { WorkGroupPicker } from "./work-group-picker";

/** "Add work" offers the work that needs a check; fixed-price jobs are changed through support. */
const ADD_WORK_KINDS: readonly WorkKind[] = ["TEAM_WORK", "VISIT_AND_QUOTE"];

/**
 * Me › My work › Add work: the same picker as signup, team and project work only, with its
 * details below and one "Send for review". `?fix=<group>` opens a group Operations sent back.
 */
export function AddWorkScreen() {
  const t = useT();
  const router = useRouter();
  const catalog = useWorkCatalog();
  const application = usePartnerApplication();
  const work = useWorkRequests();
  const { fix } = useLocalSearchParams<{ fix?: string }>();

  if (catalog.isPending || application.isPending || work.isPending) {
    return (
      <View className="flex-1 flex-row items-center gap-2 bg-canvas px-4 py-6">
        <Spinner size="sm" />
        <Text className="text-sm text-text-secondary">{t("work.mine.loading")}</Text>
      </View>
    );
  }
  if (catalog.isError || application.isError || work.isError || !catalog.data) {
    return (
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
    );
  }

  const status = application.data?.status;
  if (status !== "SUBMITTED" && status !== "UNDER_REVIEW" && status !== "APPROVED") {
    return (
      <View className="flex-1 gap-3 bg-canvas px-4 py-5">
        <Text className="text-xl font-bold text-navy-900">{t("work.add.title")}</Text>
        <Text className="rounded-card border border-info-line bg-info-surface p-4 text-sm text-info-text">
          {t("work.add.notSent")}
        </Text>
        <Button className="self-start" onPress={() => router.push("/apply/work" as never)}>
          {t("work.add.openApplication")}
        </Button>
      </View>
    );
  }

  const rows = work.data?.work_requests ?? [];
  const fixing = fix
    ? workRequestDrafts(
        rows.filter(
          (row) => row.status === "CHANGES_REQUIRED" && workGroupKey(row.category_name, row.group_name) === fix,
        ),
      )
    : [];

  return (
    <AddWorkForm
      mainCategories={catalog.data.mainCategories}
      services={catalog.data.services}
      locked={unavailableForAddWork(rows)}
      initial={fixing}
      isFix={fixing.length > 0}
    />
  );
}

function AddWorkForm({
  mainCategories,
  services,
  locked,
  initial,
  isFix,
}: {
  mainCategories: readonly MainCategory[];
  services: readonly OfferableService[];
  locked: ReadonlySet<string>;
  initial: readonly WorkRequestDraft[];
  isFix: boolean;
}) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const send = useSendWorkRequests();
  const [drafts, setDrafts] = useState<WorkRequestDraft[]>(() => [...initial]);
  const picked = useMemo(() => drafts.map((row) => row.variantId), [drafts]);
  const complete = drafts.length > 0 && allDetailsComplete(drafts, services);

  function change(next: string[]) {
    setDrafts(applyPicks({ picked: next, services, previous: drafts, categories: [], skills: [] }).workRequests);
  }

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView className="flex-1" contentContainerClassName="gap-4 px-4 py-5" keyboardShouldPersistTaps="handled">
        <View className="gap-1">
          <Text className="text-xl font-bold text-navy-900">
            {isFix ? t("work.add.fixTitle") : t("work.add.title")}
          </Text>
          <Text className="text-sm text-text-secondary">{t("work.add.description")}</Text>
        </View>

        <WorkGroupPicker
          mainCategories={mainCategories}
          services={services}
          picked={picked}
          onChange={change}
          kinds={ADD_WORK_KINDS}
          locked={locked}
          disabled={send.isPending}
        />

        {drafts.length > 0 ? (
          <View className="gap-2">
            <Text className="text-base font-bold text-navy-900">{t("work.details.title")}</Text>
            <Text className="text-sm text-text-secondary">{t("work.details.description")}</Text>
            <WorkDetailsForm
              workRequests={drafts}
              services={services}
              onChange={setDrafts}
              disabled={send.isPending}
              insuranceHref="/apply/insurance"
            />
          </View>
        ) : null}

        {send.isError ? (
          <ErrorState inline title={t("work.add.sendFailed")} message={describeError(send.error, "mutation").message} />
        ) : null}
      </ScrollView>

      <View className="gap-1.5 border-t border-line bg-surface px-4 py-3">
        <Button
          block
          size="lg"
          disabled={!complete}
          loading={send.isPending}
          loadingLabel={t("work.add.sending")}
          onPress={() =>
            send.mutate(drafts, {
              onSuccess: () => {
                toast.notify(t("work.add.sent"));
                router.replace("/me/work" as never);
              },
            })
          }
        >
          {t("work.add.send")}
        </Button>
        {drafts.length === 0 ? (
          <Text className="text-center text-xs text-text-muted">{t("work.add.pickFirst")}</Text>
        ) : null}
      </View>
    </View>
  );
}

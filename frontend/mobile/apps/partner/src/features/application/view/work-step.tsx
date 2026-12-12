// Ported from frontend/apps/partner/features/application/view/work-step.tsx
import { ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { allPickedIds, applyPicks, groupsNotOpenYet, workGroups } from "@vsolve/query/native";
import { useMemo } from "react";
import { View } from "react-native";

import type { MainCategory, OfferableService } from "@/features/catalog/queries";
import { WorkGroupPicker } from "@/features/work-picker/view/work-group-picker";

import { useApplicationReference } from "../reference-queries";
import { useApplicationEditor, useProceedDisabled } from "./application-editor";

export interface WorkStepProps {
  mainCategories: readonly MainCategory[];
  services: readonly OfferableService[];
}

/**
 * "Work you do": every kind of work on one screen, as the photo tiles a customer taps.
 *
 * Fixed-price jobs are saved as the application's services; team work and visit-then-quote work
 * are saved as work requests that Operations approves with the application (contract 1.138.0).
 * Their few details are asked on the next screen, once per group.
 */
export function WorkStep({ mainCategories, services }: WorkStepProps) {
  const t = useT();
  const { draft, update, isReadOnly } = useApplicationEditor();
  const reference = useApplicationReference();

  const picked = useMemo(
    () => allPickedIds(draft.serviceVariantIds, draft.workRequests),
    [draft.serviceVariantIds, draft.workRequests],
  );
  const groups = useMemo(() => workGroups(services), [services]);
  const notOpenYet = useMemo(
    () => groupsNotOpenYet(groups, picked, reference.skills, services),
    [groups, picked, reference.skills, services],
  );
  const known = useMemo(() => new Set(services.map((row) => row.variantId)), [services]);

  useProceedDisabled(!picked.some((id) => known.has(id)) || notOpenYet.size > 0);

  function change(next: string[]) {
    update(
      applyPicks({
        picked: next,
        services,
        previous: draft.workRequests,
        categories: mainCategories,
        skills: reference.skills,
      }),
    );
  }

  if (reference.isPending) {
    return (
      <View className="flex-row items-center gap-2 py-4">
        <Spinner size="sm" />
        <Text className="text-sm text-text-secondary">{t("work.picker.loading")}</Text>
      </View>
    );
  }
  if (reference.isError) {
    return (
      <ErrorState
        inline
        title={t("work.picker.loadError")}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={t("common.tryAgain")}
        onAction={reference.refetch}
      />
    );
  }

  return (
    <View className="gap-3">
      <WorkGroupPicker
        mainCategories={mainCategories}
        services={services}
        picked={picked}
        onChange={change}
        disabled={isReadOnly}
        notOpenYet={notOpenYet}
      />
      {draft.workRequests.length > 0 ? (
        <Text className="text-xs leading-5 text-text-muted">{t("work.picker.checkedNote")}</Text>
      ) : null}
    </View>
  );
}

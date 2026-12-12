import { ErrorState, Text, useT } from "@vsolve/mobile-ui";

import { ApplicationEditor } from "@/features/application/view/application-editor";
import { WorkDetailsStep } from "@/features/application/view/work-details-step";
import { useWorkCatalog } from "@/features/catalog/queries";

/** Team and project work's details, between "Work you do" and "Where you work". */
export default function WorkDetailsPage() {
  const t = useT();
  const catalog = useWorkCatalog();
  if (catalog.isPending) return <Text className="px-4 py-8 text-text-secondary">{t("work.picker.loading")}</Text>;
  if (catalog.isError || !catalog.data) {
    return (
      <ErrorState
        title={t("work.picker.loadError")}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void catalog.refetch()}
      />
    );
  }
  return (
    <ApplicationEditor title={t("work.details.title")} description={t("work.details.description")}>
      <WorkDetailsStep services={catalog.data.services} />
    </ApplicationEditor>
  );
}

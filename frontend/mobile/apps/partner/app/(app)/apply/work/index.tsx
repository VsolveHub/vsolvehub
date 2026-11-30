import { ErrorState, Text, useT } from "@vsolve/mobile-ui";

import { ApplicationEditor } from "@/features/application/view/application-editor";
import { WorkStep } from "@/features/application/view/work-step";
import { useWorkCatalog } from "@/features/catalog/queries";

export default function WorkPage() {
  const t = useT();
  const catalog = useWorkCatalog();
  if (catalog.isPending) return <Text className="px-4 py-8 text-text-secondary">{t("apply.work.loading")}</Text>;
  if (catalog.isError || !catalog.data) {
    return (
      <ErrorState
        title={t("apply.work.loadError.title")}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void catalog.refetch()}
      />
    );
  }
  return (
    <ApplicationEditor
      title={t("home.workHome.title")}
      description={t("screens.pickYourTradesAndTheJobs")}
    >
      <WorkStep mainCategories={catalog.data.mainCategories} services={catalog.data.services} />
    </ApplicationEditor>
  );
}

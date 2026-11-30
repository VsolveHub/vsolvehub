import { AreasStep } from "@/features/application/view/areas-step";
import { ApplicationEditor } from "@/features/application/view/application-editor";

import { useT } from "@vsolve/mobile-ui";
export default function AreasPage() {
  const t = useT();
  return (
    <ApplicationEditor
      title={t("apply.steps.areas")}
      description={t("screens.pickTheAreasYouCanTravel")}
    >
      <AreasStep />
    </ApplicationEditor>
  );
}

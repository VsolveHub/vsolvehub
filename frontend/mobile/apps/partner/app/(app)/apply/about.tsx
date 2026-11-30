import { AboutStep } from "@/features/application/view/about-step";
import { ApplicationEditor } from "@/features/application/view/application-editor";
import { EmployerAboutRedirect } from "@/features/application/view/employer-guard";

import { useT } from "@vsolve/mobile-ui";
export default function AboutPage() {
  const t = useT();
  return (
    <EmployerAboutRedirect>
      <ApplicationEditor
        title={t("apply.about.pageTitle")}
        description={t("apply.about.pageDescription")}
      >
        <AboutStep />
      </ApplicationEditor>
    </EmployerAboutRedirect>
  );
}

// Ported from EstimateClosedDialog in frontend/apps/partner/features/proposal/view/tap-estimate-composer.tsx
import { router } from "expo-router";
import { Button, Dialog, useT } from "@vsolve/mobile-ui";

/** The proposal window has closed: the one way out is back to the work list. */
export function EstimateClosedDialog() {
  const t = useT();
  return (
    <Dialog
      open
      dismissable={false}
      onOpenChange={() => {}}
      title={t("proposal.tap.composer.closedTitle")}
      description={t("proposal.tap.composer.closedMessage")}
      footer={
        <Button block onClick={() => router.replace("/work/all" as never)}>
          {t("proposal.tap.composer.backToWork")}
        </Button>
      }
    />
  );
}

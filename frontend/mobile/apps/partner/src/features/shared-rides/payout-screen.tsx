// D5, where the owner is paid. The form and its checks are every partner's; only the page is ours.
import { useT } from "@vsolve/mobile-ui";
import { Wallet } from "lucide-react-native";

import { BankAccountScreen } from "@/features/earnings/view/bank-account-screen";

import { Action, Note, Page, Panel, StepBar, Title } from "./kit";
import { OWNER } from "./routes";

export function OwnerPayoutScreen() {
  const t = useT();
  return (
    <BankAccountScreen
      frame={({ fields, save, saving, first, errorScroll }) => (
        <Page
          title={t("owner.text.52")}
          backTo={OWNER.home}
          errorScroll={errorScroll}
          footer={<Action label={t("owner.payout.save")} busy={saving} onPress={save} />}
        >
          {first ? <StepBar step={3} of={3} /> : null}
          <Title detail={t("owner.payout.detail")}>{t("owner.payout.title")}</Title>
          <Panel>{fields}</Panel>
          <Note icon={Wallet}>{t("owner.payout.when")}</Note>
        </Page>
      )}
    />
  );
}

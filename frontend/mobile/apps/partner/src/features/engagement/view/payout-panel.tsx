// Ported from frontend/apps/partner/features/engagement/view/payout-panel.tsx
import { orderedStages, payoutSummary, stagePayoutState } from "@vsolve/query/native";
import { Card, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { isNoPayoutAccount, usePartnerPayoutAccount } from "@/features/earnings/queries";
import { BANK_ACCOUNT_ROUTE } from "@/features/earnings/view/payout-account-card";
import type { Engagement, EngagementStage } from "@/features/engagement/queries";

import { stageTitle, type StageWording } from "../model/engagement-copy";

/**
 * Payout holds, retention and disputes. A professional with no bank details has still earned the
 * money; no release date is ever invented. Style follows cancellation-request-card.tsx.
 */

export interface PayoutPanelProps {
  readonly engagement: Engagement;
  readonly wording: StageWording;
}

function shortDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export function PayoutPanel({ engagement, wording }: PayoutPanelProps) {
  const t = useT();
  const router = useRouter();
  const totals = payoutSummary(engagement);

  if (engagement.commercial_mode === "LEAD_ONLY") {
    return (
      <Card className="gap-2 p-4">
        <Header />
        <Text className="text-sm leading-6 text-text-secondary">
          {t("work.payoutPanel.leadOnly", { parent: wording.parent, one: wording.one })}
        </Text>
      </Card>
    );
  }

  return (
    <Card className="gap-4 p-4">
      <Header />

      <View className="flex-row flex-wrap gap-x-4 gap-y-3">
        <Figure label={t("work.payoutPanel.figure.earned")} value={formatMoney(totals.earnedPaise)} />
        <Figure label={t("work.payoutPanel.figure.stillHeld")} value={formatMoney(totals.heldPaise)} />
        <Figure label={t("work.payoutPanel.figure.released")} value={formatMoney(totals.releasedPaise)} />
      </View>
      <Text className="text-xs leading-5 text-text-muted">
        {t("work.payoutPanel.figuresExplanation", { parent: wording.parent })}
        {totals.refundedPaise === 0
          ? ""
          : ` ${t("work.payoutPanel.refunded", { amount: formatMoney(totals.refundedPaise) })}`}
      </Text>

      <PayoutAccountNotice />

      <View className="gap-2">
        <Text accessibilityRole="header" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          {t("work.payoutPanel.byStage", { one: wording.one })}
        </Text>
        <View>
          {orderedStages(engagement).map((stage, index) => (
            <View key={stage.id} className={`gap-0.5 py-2 ${index === 0 ? "" : "border-t border-line"}`}>
              <View className="flex-row items-baseline justify-between gap-3">
                <Text className="min-w-0 flex-1 text-sm text-text">{stageTitle(stage, wording, t)}</Text>
                <Text className="shrink-0 text-sm text-text">{formatMoney(stage.amount_paise)}</Text>
              </View>
              <Text className="text-xs leading-5 text-text-secondary">
                {describePayout(engagement, stage, wording, t)}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <View className="gap-1">
        <Text className="text-sm leading-6 text-text-secondary">
          {t("work.payoutPanel.statementNote", { parentMany: wording.parentMany })}
        </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("work.payoutPanel.openMoney")}
          onPress={() => router.push("/money" as never)}
          className="min-h-touch justify-center self-start"
        >
          <Text className="text-sm font-semibold text-action">{t("work.payoutPanel.openMoney")}</Text>
        </Pressable>
        <Text className="text-sm leading-6 text-text-secondary">{t("work.payoutPanel.statementNoteSuffix")}</Text>
      </View>
    </Card>
  );
}

function Header() {
  const t = useT();
  return (
    <Text accessibilityRole="header" className="text-base font-semibold text-text">
      {t("work.payoutPanel.heading")}
    </Text>
  );
}

function Figure({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <View className="min-w-[96px] flex-1 gap-0.5">
      <Text className="text-xs text-text-muted">{label}</Text>
      <Text className="text-sm font-semibold text-text">{value}</Text>
    </View>
  );
}

/** One stage's money in the professional's words; never a date nobody configured. */
function describePayout(
  engagement: Engagement,
  stage: EngagementStage,
  wording: StageWording,
  t: ReturnType<typeof useT>,
): string {
  switch (stagePayoutState(engagement, stage)) {
    case "paid_direct":
      return t("work.payoutPanel.describe.paidDirect");
    case "not_earned":
      return t("work.payoutPanel.describe.notEarned", { one: wording.one });
    case "held_until_date":
      return stage.payout_release_due_at === null
        ? t("work.payoutPanel.describe.heldNoDateShort")
        : t("work.payoutPanel.describe.heldUntilDate", { date: shortDate(stage.payout_release_due_at) });
    case "held_no_date":
      return t("work.payoutPanel.describe.heldNoDate");
    case "released":
      return stage.released_at === null
        ? t("work.payoutPanel.describe.releasedNoDate")
        : t("work.payoutPanel.describe.releasedOnDate", { date: shortDate(stage.released_at) });
    default:
      return "";
  }
}

/** Whether Vsolve has anywhere to send the money. Any failure other than "none yet" says nothing. */
function PayoutAccountNotice() {
  const t = useT();
  const router = useRouter();
  const account = usePartnerPayoutAccount();

  if (account.isPending) return null;

  if (account.isError) {
    if (!isNoPayoutAccount(account.error)) return null;
    return (
      <View className="gap-1 rounded-card border border-dashed border-line p-3">
        <Text className="text-sm leading-6 text-text-secondary">{t("work.payoutPanel.accountNotice.missing")}</Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("work.payoutPanel.accountNotice.addBankDetails")}
          onPress={() => router.push(BANK_ACCOUNT_ROUTE as never)}
          className="min-h-touch justify-center self-start"
        >
          <Text className="text-sm font-semibold text-action">{t("work.payoutPanel.accountNotice.addBankDetails")}</Text>
        </Pressable>
      </View>
    );
  }

  if (account.data.is_payable_now) return null;

  return (
    <View className="rounded-card border border-dashed border-line p-3">
      <Text className="text-sm leading-6 text-text-secondary">
        {account.data.verified_at === null
          ? t("work.payoutPanel.accountNotice.notVerified")
          : t("work.payoutPanel.accountNotice.notPayable")}
      </Text>
    </View>
  );
}

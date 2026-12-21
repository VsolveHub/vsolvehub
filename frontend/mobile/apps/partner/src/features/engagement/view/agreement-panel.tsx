// Ported from frontend/apps/partner/features/engagement/view/agreement-panel.tsx
import { agreedTotals, orderedStages } from "@vsolve/query/native";
import { Card, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

import type { Engagement } from "@/features/engagement/queries";

import { stageTitle, type StageWording } from "../model/engagement-copy";

/**
 * The immutable agreement: what the professional is held to. Agreed, changed by and now owed
 * are all server values, rendered directly (no sums on the phone). Style follows
 * cancellation-request-card.tsx.
 */

export interface AgreementPanelProps {
  readonly engagement: Engagement;
  readonly wording: StageWording;
}

function shortDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export function AgreementPanel({ engagement, wording }: AgreementPanelProps) {
  const t = useT();
  const totals = agreedTotals(engagement);
  const stages = orderedStages(engagement);
  const managed = engagement.commercial_mode === "MANAGED_PAYMENT_REQUIRED";

  const changed =
    totals.changedByPaise === 0
      ? t("work.agreementPanel.term.nothing")
      : `${totals.changedByPaise > 0 ? "+" : "−"}${formatMoney(Math.abs(totals.changedByPaise))}`;
  const commission =
    engagement.commission_paise === 0
      ? managed
        ? t("work.agreementPanel.term.commissionNoneRecorded")
        : t("work.agreementPanel.term.commissionNoneCollected")
      : formatMoney(engagement.commission_paise);

  return (
    <Card className="gap-4 p-4">
      <View className="gap-1">
        <Text accessibilityRole="header" className="text-base font-semibold text-text">
          {t("work.agreementPanel.title")}
        </Text>
        <Text className="text-sm leading-6 text-text-secondary">{t("work.agreementPanel.intro")}</Text>
      </View>

      <View className="flex-row flex-wrap gap-x-4 gap-y-3">
        <Term label={t("work.agreementPanel.term.agreedThen")} value={formatMoney(totals.agreedPaise)} />
        <Term label={t("work.agreementPanel.term.changedSince")} value={changed} />
        <Term label={t("work.agreementPanel.term.owedNow")} value={formatMoney(totals.owedPaise)} />
        <Term
          label={
            totals.taxBasis.trim() === ""
              ? t("work.agreementPanel.term.tax")
              : t("work.agreementPanel.term.taxWithBasis", { basis: totals.taxBasis })
          }
          value={formatMoney(totals.taxPaise)}
        />
        <Term
          label={t("work.agreementPanel.term.paidBy")}
          value={managed ? t("work.agreementPanel.term.paidByManaged") : t("work.agreementPanel.term.paidByDirect")}
        />
        <Term label={t("work.agreementPanel.term.commission")} value={commission} />
      </View>

      {engagement.commission_treatment.trim() === "" ? null : (
        <Text className="text-xs leading-5 text-text-muted">
          {t("work.agreementPanel.commissionTreatment", { treatment: engagement.commission_treatment })}
        </Text>
      )}

      <View className="gap-2">
        <Text accessibilityRole="header" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          {t("work.agreementPanel.stagesHeading", { many: wording.many })}
        </Text>
        <View>
          {stages.map((stage, index) => (
            <View
              key={stage.id}
              className={`flex-row items-baseline justify-between gap-3 py-2 ${index === 0 ? "" : "border-t border-line"}`}
            >
              <View className="min-w-0 flex-1">
                <Text className="text-sm text-text">{stageTitle(stage, wording, t)}</Text>
                {stage.scheduled_on === null ? null : (
                  <Text className="text-xs text-text-muted">{shortDate(stage.scheduled_on)}</Text>
                )}
              </View>
              <Text className="shrink-0 text-sm text-text">{formatMoney(stage.amount_paise)}</Text>
            </View>
          ))}
        </View>
        <Text className="text-xs leading-5 text-text-muted">
          {t("work.agreementPanel.stagesFooter", { one: wording.one })}
        </Text>
      </View>

      <View className="gap-1">
        <Text accessibilityRole="header" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          {t("work.agreementPanel.protections.heading")}
        </Text>
        <Text className="text-sm leading-6 text-text-secondary">
          {t("work.agreementPanel.protections.body", { one: wording.one })}
        </Text>
      </View>
    </Card>
  );
}

function Term({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <View className="min-w-[120px] flex-1 basis-[40%] gap-0.5">
      <Text className="text-xs text-text-muted">{label}</Text>
      <Text className="text-sm font-medium text-text">{value}</Text>
    </View>
  );
}

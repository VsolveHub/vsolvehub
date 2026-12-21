// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx (ReviewStep)
import { View } from "react-native";
import { describeError } from "@vsolve/query/native";
import { Button, ErrorState, Text, formatMoney, useT } from "@vsolve/mobile-ui";

import {
  itemLineAmount,
  labourLineAmount,
  type CommercialEstimateDraft,
} from "../../model/commercial-estimate-draft";
import type { ProposalFinancialSummary } from "../../queries";
import { chargeLabel } from "./parts";

type Step = 1 | 2 | 3 | 4 | 5;

/** The shell's `LineRefusal`, as far as this step reads it. */
interface LineRefusal {
  readonly message: string;
  readonly itemLineIds: readonly string[];
}

function SummaryRow({ label, value, strong, success }: { label: string; value: string; strong?: boolean; success?: boolean }) {
  const tone = success ? "text-success-text" : "text-text";
  return (
    <View className="flex-row justify-between gap-3 py-0.5">
      <Text className={`min-w-0 flex-1 text-sm ${strong ? `font-bold ${tone}` : "text-text-muted"}`}>{label}</Text>
      <Text className={`shrink-0 text-right text-sm ${strong ? "font-bold" : ""} ${tone}`}>{value}</Text>
    </View>
  );
}

export function ReviewStep({
  draft,
  preview,
  isChecking,
  previewError,
  blocked,
  errors,
  lineErrors,
  materialCount,
  partnerTurnkey,
  onFix,
}: {
  draft: CommercialEstimateDraft;
  preview: ProposalFinancialSummary | undefined;
  isChecking: boolean;
  previewError: unknown;
  blocked: boolean;
  errors: Readonly<Record<string, string>>;
  lineErrors: LineRefusal | null;
  materialCount: number;
  partnerTurnkey: boolean;
  onFix: (step: Step) => void;
}) {
  const t = useT();
  const lines =
    draft.mode === "LABOUR_WISE"
      ? draft.labourLines.map((line) => ({
          id: line.id,
          title: line.role,
          detail: t("proposal.ratecard.review.labourDetail", {
            members: line.memberCount,
            count: line.dayCount,
          }),
          amount: labourLineAmount(line),
          error: null as string | null,
        }))
      : draft.itemLines.map((line) => ({
          id: line.id,
          title: line.title,
          detail: `${line.quantity} × ${line.ratePaise === null ? "—" : formatMoney(line.ratePaise)}`,
          amount: itemLineAmount(line),
          error: lineErrors?.itemLineIds.includes(line.id) ? lineErrors.message : null,
        }));
  const firstError = Object.values(errors)[0];
  let position = 0;
  const divider = () => (position++ > 0 ? "border-t border-line" : "");

  return (
    <View className="gap-4">
      <View className="rounded-card border border-line bg-surface">
        {lines.map((line) => (
          <View key={line.id} className={`gap-1 px-3 py-2 ${divider()}`}>
            <View className="flex-row justify-between gap-3">
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-semibold text-text">{line.title}</Text>
                <Text className="text-xs text-text-muted">{line.detail}</Text>
              </View>
              <Text className="shrink-0 text-sm font-bold text-text">
                {line.amount === null ? "—" : formatMoney(line.amount)}
              </Text>
            </View>
            {line.error ? (
              <Text accessibilityRole="alert" className="text-xs font-semibold text-danger-text">
                {line.error}
              </Text>
            ) : null}
          </View>
        ))}
        {draft.otherCharges.map((charge) => (
          <View key={charge.id} className={`flex-row justify-between gap-3 px-3 py-2 ${divider()}`}>
            <Text className="min-w-0 flex-1 text-sm text-text">{chargeLabel(charge.code, charge.label, t)}</Text>
            <Text className="shrink-0 text-sm font-bold text-text">
              {charge.amountPaise === null ? "—" : formatMoney(charge.amountPaise)}
            </Text>
          </View>
        ))}
      </View>

      {lineErrors ? (
        <Button variant="outline" size="sm" className="self-start" onClick={() => onFix(2)}>
          {t("proposal.ratecard.review.fixOnWorkStep")}
        </Button>
      ) : null}

      {preview ? (
        <View className="rounded-card border border-line bg-surface p-3">
          <SummaryRow
            label={
              draft.mode === "LABOUR_WISE"
                ? t("proposal.ratecard.review.labourSubtotal")
                : t("proposal.ratecard.review.itemSubtotal")
            }
            value={formatMoney(preview.line_subtotal_paise)}
          />
          <SummaryRow label={t("proposal.ratecard.review.charges")} value={formatMoney(preview.authorized_charges_paise)} />
          <SummaryRow label={t("proposal.ratecard.review.tax")} value={formatMoney(preview.partner_service_tax_paise)} />
          <SummaryRow strong label={t("proposal.ratecard.review.customerTotal")} value={formatMoney(preview.customer_total_paise)} />
          <SummaryRow strong success label={t("proposal.ratecard.review.youReceive")} value={formatMoney(preview.partner_net_paise)} />
        </View>
      ) : isChecking ? (
        <Text accessibilityRole="progressbar" className="text-sm text-text-muted">
          {t("proposal.ratecard.review.checking")}
        </Text>
      ) : blocked && firstError ? (
        <ErrorState inline severity="warning" title={t("proposal.ratecard.review.notReady")} message={firstError} />
      ) : null}

      {previewError && !lineErrors ? (
        <ErrorState
          inline
          title={t("proposal.ratecard.review.couldNotCheck")}
          message={describeError(previewError, "read").message}
          severity="error"
        />
      ) : null}

      <Text className="text-sm text-text-secondary">
        {partnerTurnkey
          ? t("proposal.ratecard.review.includedMaterials", { count: materialCount })
          : t("proposal.ratecard.review.materialsToBuy", { count: materialCount })}
      </Text>
    </View>
  );
}

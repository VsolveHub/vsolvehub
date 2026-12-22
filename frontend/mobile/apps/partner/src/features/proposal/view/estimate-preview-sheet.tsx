// Ported from frontend/apps/partner/features/proposal/view/estimate-preview-sheet.tsx
import type { ReactNode } from "react";
import { View } from "react-native";
import { PackageCheck } from "lucide-react-native";
import { Button, Sheet, Text, cn, formatMoney, useT } from "@vsolve/mobile-ui";

import {
  itemLineAmount,
  labourLineAmount,
  materialLineAmount,
  type CommercialEstimateDraft,
  type MaterialListLineDraft,
} from "../model/commercial-estimate-draft";
import type { Proposal, ProposalFinancialSummary } from "../queries";

export function EstimatePreviewSheet({
  open,
  onClose,
  draft,
  preview,
  vendorName,
  materialList = [],
  partnerTurnkey = false,
  title: titleProp,
  description: descriptionProp,
  closeLabel: closeLabelProp,
}: {
  open: boolean;
  onClose: () => void;
  draft: CommercialEstimateDraft;
  preview:
    | (Pick<ProposalFinancialSummary, "customer_total_paise" | "stages"> &
        Partial<Pick<Proposal, "discount_bps" | "discount_base_paise" | "discount_paise">>)
    | undefined;
  vendorName: string;
  materialList?: readonly MaterialListLineDraft[];
  partnerTurnkey?: boolean;
  title?: string;
  description?: string;
  closeLabel?: string;
}) {
  const t = useT();
  const title = titleProp ?? t("proposal.screens.sheet.title");
  const description = descriptionProp ?? t("proposal.screens.sheet.description");
  const closeLabel = closeLabelProp ?? t("proposal.screens.sheet.close");
  const lines =
    draft.mode === "ITEM_WISE"
      ? draft.itemLines.map((line) => ({ title: line.title || t("proposal.screens.sheet.untitled"), note: `${line.quantity} × ${formatMoney(line.ratePaise ?? 0)}`, amount: itemLineAmount(line) }))
      : draft.labourLines.map((line) => ({ title: line.team ? `${line.role} — ${line.team}` : line.role || t("proposal.screens.sheet.untitled"), note: t("proposal.screens.sheet.labourNote", { members: line.memberCount, days: line.dayCount, rate: formatMoney(line.ratePaisePerDay ?? 0) }), amount: labourLineAmount(line) }));
  const first = draft.installments[0] ?? null;
  const firstDue = preview?.stages[0]?.total_due_paise ?? first?.amountPaise ?? null;
  const hasDiscount = (preview?.discount_paise ?? 0) > 0;

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose(); }} title={title} description={description} footer={<Button onPress={onClose}>{closeLabel}</Button>}>
      <View className="flex-col gap-3">
        <View className="rounded-[14px] bg-navy-900 p-4">
          <Text className="text-xs font-bold uppercase tracking-[0.1em] text-signal-300">{vendorName}</Text>
          <Text className="mt-1 text-[28px] font-extrabold leading-none text-surface">{preview ? formatMoney(preview.customer_total_paise) : "—"}</Text>
          {hasDiscount && preview ? (
            <View className="mt-2 flex-row flex-wrap items-center gap-x-3 gap-y-1">
              <Text className="text-sm text-surface/60 line-through">{formatMoney(preview.discount_base_paise ?? 0)}</Text>
              <Text className="text-sm font-bold text-success-200">
                {preview.discount_bps !== null && preview.discount_bps !== undefined
                  ? `${t("proposal.status.percentOff", { percent: preview.discount_bps / 100 })} · `
                  : ""}
                {t("proposal.screens.sheet.save", { amount: formatMoney(preview.discount_paise ?? 0) })}
              </Text>
            </View>
          ) : null}
          <View className="mt-3 flex-row gap-3 border-t border-surface/15 pt-3">
            <View className="flex-1">
              <Text className="text-xs uppercase text-surface/60">{t("proposal.screens.sheet.payToStart")}</Text>
              <Text className="font-bold text-surface">{firstDue ? formatMoney(firstDue) : t("proposal.screens.sheet.notStated")}</Text>
            </View>
            <View className="flex-1">
              <Text className="text-xs uppercase text-surface/60">{t("proposal.screens.sheet.timeline")}</Text>
              <Text className="font-bold text-surface">{draft.installments.at(-1)?.endsOn ? t("proposal.screens.sheet.ends", { date: draft.installments.at(-1)!.endsOn! }) : t("proposal.screens.sheet.notDated")}</Text>
            </View>
          </View>
        </View>
        {partnerTurnkey ? (
          <View className="flex-row gap-3 rounded-card border border-success-line bg-success-surface p-3">
            <PackageCheck size={20} color="#166534" />
            <View className="flex-1">
              <Text className="text-sm font-bold text-success-text">{t("proposal.screens.sheet.turnkey.title")}</Text>
              <Text className="mt-0.5 text-xs leading-5 text-success-text">{t("proposal.screens.sheet.turnkey.body")}</Text>
            </View>
          </View>
        ) : null}
        <Block title={t("proposal.screens.sheet.whatYouGet")}>
          {draft.scopeSummary.trim() === "" ? (
            <Text className="text-sm text-warning-text">{t("proposal.screens.sheet.noScope")}</Text>
          ) : (
            <Text className="text-sm leading-6 text-text">“{draft.scopeSummary.trim()}”</Text>
          )}
          <View className="mt-2 flex-row gap-2">
            <View className="flex-1">
              {draft.inclusions.filter(Boolean).map((line) => (
                <Text key={line} className="text-sm text-text">✓ {line}</Text>
              ))}
              {draft.inclusions.filter(Boolean).length === 0 ? <Text className="text-sm text-text-muted">{t("proposal.screens.sheet.noInclusions")}</Text> : null}
            </View>
            <View className="flex-1">
              {draft.exclusions.filter(Boolean).map((line) => (
                <Text key={line} className="text-sm text-text">✗ {line}</Text>
              ))}
            </View>
          </View>
        </Block>
        <Block title={draft.mode === "ITEM_WISE" ? t("proposal.screens.sheet.priceBuilt.itemWise") : draft.mode === "LABOUR_WISE" ? t("proposal.screens.sheet.priceBuilt.labourWise") : t("proposal.screens.sheet.priceBuilt")}>
          {lines.map((line, index) => (
            <View key={index} className="flex-row justify-between gap-3 border-b border-line py-1.5">
              <View className="flex-1">
                <Text className="text-sm font-medium text-text">{line.title}</Text>
                <Text className="text-xs text-text-muted">{line.note}</Text>
              </View>
              <Text className="text-sm font-semibold text-text">{line.amount === null ? "—" : formatMoney(line.amount)}</Text>
            </View>
          ))}
          {draft.otherCharges.map((charge) => (
            <View key={charge.id} className="flex-row justify-between gap-3 border-b border-line py-1.5">
              <Text className="text-sm text-text">{charge.label || t("proposal.screens.sheet.namedCharge")}</Text>
              <Text className="text-sm font-semibold text-text">{charge.amountPaise === null ? "—" : formatMoney(charge.amountPaise)}</Text>
            </View>
          ))}
          {draft.materialLines.map((material) => (
            <View key={material.id} className="flex-row justify-between gap-3 border-b border-line py-1.5">
              <View className="flex-1">
                <Text className="text-sm text-text">{material.title || t("proposal.screens.sheet.material")}</Text>
                <Text className="text-xs text-text-muted">{t("proposal.screens.sheet.materialAdvance")}</Text>
              </View>
              <Text className="text-sm font-semibold text-text">{materialLineAmount(material) === null ? "—" : formatMoney(materialLineAmount(material)!)}</Text>
            </View>
          ))}
        </Block>
        {materialList.length > 0 ? (
          <Block title={partnerTurnkey ? t("proposal.screens.sheet.materialsIncluded") : t("proposal.screens.sheet.whatToBuy")}>
            <Text className="text-xs text-text-muted">
              {partnerTurnkey
                ? t("proposal.screens.sheet.turnkeySupplied")
                : t("proposal.screens.sheet.youBuy", {
                    tier:
                      draft.materialBrandTier === "PREMIUM"
                        ? t("proposal.screens.sheet.tier.premium")
                        : draft.materialBrandTier === "STANDARD"
                          ? t("proposal.screens.sheet.tier.standard")
                          : t("proposal.screens.sheet.tier.any"),
                  })}
            </Text>
            {materialList.map((row) => (
              <View key={`${row.title}|${row.unit}`} className="flex-row justify-between gap-3 border-b border-line py-1.5">
                <View className="flex-1">
                  <Text className="text-sm font-medium text-text">{row.title}</Text>
                  {row.spec ? <Text className="text-xs text-text-muted">{row.spec}</Text> : null}
                </View>
                <Text className="text-sm font-semibold text-text">{row.quantity} {row.unit}</Text>
              </View>
            ))}
          </Block>
        ) : null}
        <Block title={t("proposal.screens.sheet.howTheyPay")}>
          {draft.installments.map((row, index) => {
            const due = preview?.stages[index]?.total_due_paise ?? row.amountPaise;
            return (
              <View key={row.id} className="flex-row justify-between gap-3 py-1">
                <View className="flex-1">
                  <Text className="text-sm text-text">{index + 1}. {row.title || t("proposal.screens.sheet.stage", { n: index + 1 })}</Text>
                  {row.deliverable ? <Text className="text-xs text-text-muted">{row.deliverable}</Text> : null}
                </View>
                <Text className="text-sm font-semibold text-text">{due === null ? "—" : formatMoney(due)}</Text>
              </View>
            );
          })}
        </Block>
        <Block title={t("proposal.screens.sheet.terms")}>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Text className="text-xs text-text-muted">{t("proposal.screens.sheet.warranty")}</Text>
              <Text className={cn("text-sm", draft.warrantyTerms.trim() === "" && "text-warning-text")}>{draft.warrantyTerms.trim() || t("proposal.screens.sheet.notStated")}</Text>
            </View>
            <View className="flex-1">
              <Text className="text-xs text-text-muted">{t("proposal.screens.sheet.validUntil")}</Text>
              <Text className={cn("text-sm", draft.validUntil === null && "text-warning-text")}>{draft.validUntil ? draft.validUntil.slice(0, 10) : t("proposal.screens.sheet.noValidity")}</Text>
            </View>
          </View>
        </Block>
      </View>
    </Sheet>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="rounded-card border border-line bg-surface p-3">
      <Text className="text-xs font-extrabold uppercase tracking-[0.1em] text-text-muted">{title}</Text>
      <View className="mt-2">{children}</View>
    </View>
  );
}

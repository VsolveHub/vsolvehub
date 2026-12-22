// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx (TermsStep, CustomInstallments)
import { Plus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Button, COLOR_TOKENS, Disclosure, Field, Input, Text, formatMoney, useT } from "@vsolve/mobile-ui";

import {
  composeScopeSummary,
  type ChargeCode,
  type CommercialEstimateDraft,
  type PaymentTemplate,
} from "../../model/commercial-estimate-draft";
import { EXCLUSION_CHOICES, WARRANTY_CHOICES } from "../../model/estimate-presets";
import { paiseToRupeeInput, rupeesToPaise } from "../../model/proposal-draft";
import { Chip, TermGroup, Tile } from "./parts";

type Change = (change: (current: CommercialEstimateDraft) => CommercialEstimateDraft) => void;

const VALIDITY_DAYS = [7, 15, 30] as const;

/** Three answers cover most jobs; anything else goes behind Custom (same as the website). */
const COMPLETION_DAY_CHOICES = [
  { days: 3, labelKey: "proposal.ratecard.terms.days2to3" },
  { days: 7, labelKey: "proposal.ratecard.terms.oneWeek" },
  { days: 14, labelKey: "proposal.ratecard.terms.twoWeeks" },
] as const;

/** True when the figure is real but not one of the presets: the Custom tile's state. */
export function isCustomCompletion(days: number | null | undefined): boolean {
  return (
    days !== null &&
    days !== undefined &&
    !COMPLETION_DAY_CHOICES.some((choice) => choice.days === days)
  );
}

export function validUntilFor(days: number): string {
  const end = new Date();
  end.setDate(end.getDate() + days);
  end.setHours(23, 59, 59, 0);
  return end.toISOString();
}

export function validityDaysOf(validUntil: string | null): number | null {
  if (validUntil === null) return null;
  const ms = new Date(validUntil).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  const days = Math.round(ms / 86_400_000);
  return VALIDITY_DAYS.find((option) => 2 > Math.abs(option - days)) ?? null;
}

const TEMPLATES: readonly { value: PaymentTemplate; labelKey: string }[] = [
  { value: "HALF", labelKey: "proposal.ratecard.terms.templateHalf" },
  { value: "THIRDS", labelKey: "proposal.ratecard.terms.templateThirds" },
  { value: "COMPLETION", labelKey: "proposal.ratecard.terms.templateCompletion" },
];

const CHARGE_CHIPS: readonly { code: ChargeCode; labelKey: string }[] = [
  { code: "TRANSPORT", labelKey: "proposal.ratecard.terms.chargeTransport" },
  { code: "DISPOSAL", labelKey: "proposal.ratecard.terms.chargeDebris" },
];

/**
 * The app's preset lists do not carry the website's `labelKey` yet. Use it when it is there,
 * and the English `label` until it is (the lead ports the key onto the presets).
 */
function choiceLabel(t: (key: string) => string, choice: { label: string }): string {
  const key = (choice as { labelKey?: string }).labelKey;
  return key ? t(key) : choice.label;
}

export function TermsStep({
  draft,
  onChange,
  onCharge,
  newId,
}: {
  draft: CommercialEstimateDraft;
  onChange: Change;
  onCharge: (code: ChargeCode) => void;
  newId: (kind: string) => string;
}) {
  const t = useT();
  const validity = validityDaysOf(draft.validUntil);
  const composed = composeScopeSummary(draft);
  // `?? null`: a draft saved before this field existed carries no key for it.
  const completionDays = draft.completionDays ?? null;
  const [customOpen, setCustomOpen] = useState(isCustomCompletion(draft.completionDays));
  const custom = customOpen || isCustomCompletion(completionDays);

  return (
    <View className="gap-5">
      <TermGroup title={t("proposal.ratecard.terms.notIncluded")}>
        <View className="flex-row flex-wrap gap-2">
          {EXCLUSION_CHOICES.map((choice) => {
            const on = draft.exclusions.includes(choice.sentence);
            return (
              <Chip
                key={choice.code}
                on={on}
                onClick={() =>
                  onChange((current) => ({
                    ...current,
                    exclusions: on
                      ? current.exclusions.filter((line) => line !== choice.sentence)
                      : [...current.exclusions, choice.sentence],
                  }))
                }
              >
                {choiceLabel(t, choice)}
              </Chip>
            );
          })}
        </View>
      </TermGroup>

      <TermGroup title={t("proposal.ratecard.terms.duration")}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t("proposal.ratecard.terms.duration")} className="flex-row flex-wrap gap-2">
          {COMPLETION_DAY_CHOICES.map((choice) => (
            <View key={choice.days} className="min-w-[22%] flex-1">
              <Tile
                on={!custom && completionDays === choice.days}
                onClick={() => {
                  setCustomOpen(false);
                  onChange((current) => ({ ...current, completionDays: choice.days }));
                }}
              >
                {t(choice.labelKey)}
              </Tile>
            </View>
          ))}
          <View className="min-w-[22%] flex-1">
            <Tile
              on={custom}
              onClick={() => {
                setCustomOpen(true);
                // Opens blank: an estimate must not quietly agree to a duration nobody chose.
                onChange((current) => ({
                  ...current,
                  completionDays: isCustomCompletion(current.completionDays)
                    ? current.completionDays
                    : null,
                }));
              }}
            >
              {t("proposal.ratecard.custom")}
            </Tile>
          </View>
        </View>
        {custom ? (
          <View className="mt-2 flex-row flex-wrap items-center gap-2">
            <Input
              keyboardType="number-pad"
              autoFocus
              accessibilityLabel={t("proposal.ratecard.terms.workingDaysToComplete")}
              value={completionDays === null ? "" : String(completionDays)}
              onChangeText={(next) => {
                if (!/^\d*$/.test(next)) return;
                const parsed = Number(next);
                onChange((current) => ({
                  ...current,
                  completionDays:
                    next === "" ? null : Number.isSafeInteger(parsed) && parsed > 0 ? parsed : current.completionDays,
                }));
              }}
              className="min-h-11 w-20 text-center font-bold"
            />
            <Text className="shrink text-sm text-text-secondary">{t("proposal.ratecard.terms.workingDays")}</Text>
          </View>
        ) : null}
        {completionDays !== null ? (
          <View className="mt-2 rounded-control bg-surface-sunken px-3 py-2">
            <Text className="text-sm leading-5 text-text-secondary">
              {t("proposal.ratecard.terms.durationPromise", { count: completionDays })}
            </Text>
          </View>
        ) : null}
      </TermGroup>

      <TermGroup title={t("proposal.ratecard.terms.guarantee")}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t("proposal.ratecard.terms.guarantee")} className="flex-row flex-wrap gap-2">
          {WARRANTY_CHOICES.map((choice) => (
            <View key={choice.code} className="min-w-[22%] flex-1">
              <Tile
                on={draft.warrantyTerms === choice.terms}
                onClick={() => onChange((current) => ({ ...current, warrantyTerms: choice.terms }))}
              >
                {choiceLabel(t, choice)}
              </Tile>
            </View>
          ))}
        </View>
      </TermGroup>

      <TermGroup title={t("proposal.ratecard.terms.validFor")}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t("proposal.ratecard.terms.validFor")} className="flex-row flex-wrap gap-2">
          {VALIDITY_DAYS.map((days) => (
            <View key={days} className="min-w-[28%] flex-1">
              <Tile
                on={validity === days}
                onClick={() => onChange((current) => ({ ...current, validUntil: validUntilFor(days) }))}
              >
                {t("proposal.ratecard.terms.validityDays", { count: days })}
              </Tile>
            </View>
          ))}
        </View>
      </TermGroup>

      <TermGroup title={t("proposal.ratecard.terms.payment")}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t("proposal.ratecard.terms.payment")} className="gap-2">
          {TEMPLATES.map((template) => (
            <Tile
              key={template.value}
              on={draft.paymentTemplate === template.value}
              onClick={() => onChange((current) => ({ ...current, paymentTemplate: template.value }))}
            >
              {t(template.labelKey)}
            </Tile>
          ))}
        </View>
        <View className="mt-2 rounded-card border border-line bg-surface">
          {draft.installments.map((row, index) => (
            <View
              key={row.id}
              className={`flex-row justify-between gap-3 px-3 py-2 ${index > 0 ? "border-t border-line" : ""}`}
            >
              <Text className="min-w-0 flex-1 text-sm text-text">
                {index + 1}. {row.title || t("proposal.status.partN", { n: index + 1 })}
              </Text>
              <Text className="shrink-0 text-sm font-bold text-text">
                {row.amountPaise === null ? "—" : formatMoney(row.amountPaise)}
              </Text>
            </View>
          ))}
        </View>
        {draft.paymentTemplate === "CUSTOM" ? (
          <CustomInstallments draft={draft} onChange={onChange} newId={newId} />
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 self-start"
            onClick={() => onChange((current) => ({ ...current, paymentTemplate: "CUSTOM" }))}
          >
            {t("proposal.ratecard.terms.customise")}
          </Button>
        )}
      </TermGroup>

      <TermGroup title={t("proposal.ratecard.terms.extraCharges")}>
        <View className="flex-row flex-wrap gap-2">
          {CHARGE_CHIPS.map((chip) => {
            const charge = draft.otherCharges.find((row) => row.code === chip.code);
            return (
              <Chip key={chip.code} on={charge !== undefined} onClick={() => onCharge(chip.code)}>
                {t(chip.labelKey)}
                {charge?.amountPaise ? ` · ${formatMoney(charge.amountPaise)}` : ""}
              </Chip>
            );
          })}
        </View>
      </TermGroup>

      <Disclosure
        summary={t("proposal.ratecard.terms.scope")}
        hint={
          draft.scopeSummary.trim() === ""
            ? t("proposal.ratecard.terms.scopeAuto")
            : t("proposal.ratecard.terms.scopeEdited")
        }
      >
        <View className="pt-2">
          <Input
            value={draft.scopeSummary}
            maxLength={2000}
            multiline
            placeholder={composed || t("proposal.ratecard.terms.scopePlaceholder")}
            accessibilityLabel={t("proposal.ratecard.terms.scope")}
            onChangeText={(next) => onChange((current) => ({ ...current, scopeSummary: next }))}
          />
        </View>
      </Disclosure>
    </View>
  );
}

export function CustomInstallments({
  draft,
  onChange,
  newId,
}: {
  draft: CommercialEstimateDraft;
  onChange: Change;
  newId: (kind: string) => string;
}) {
  const t = useT();
  const patch = (index: number, next: Partial<CommercialEstimateDraft["installments"][number]>) =>
    onChange((current) => ({
      ...current,
      installments: current.installments.map((row, position) => (position === index ? { ...row, ...next } : row)),
    }));
  return (
    <View className="mt-2 gap-3">
      {draft.installments.map((row, index) => (
        <View key={row.id} className="flex-row items-end gap-2">
          <View className="min-w-0 flex-1">
            <Field label={t("proposal.status.partN", { n: index + 1 })}>
              <Input value={row.title} onChangeText={(next) => patch(index, { title: next })} />
            </Field>
          </View>
          <View className="w-28">
            <Field label="₹">
              <Input
                keyboardType="decimal-pad"
                value={paiseToRupeeInput(row.amountPaise)}
                onChangeText={(next) => patch(index, { amountPaise: rupeesToPaise(next) })}
              />
            </Field>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("proposal.ratecard.terms.removePart", { n: index + 1 })}
            accessibilityState={{ disabled: draft.installments.length <= 1 }}
            disabled={draft.installments.length <= 1}
            onPress={() =>
              onChange((current) => ({
                ...current,
                installments: current.installments.filter((_, position) => position !== index),
              }))
            }
            className="h-11 w-11 items-center justify-center rounded-control disabled:opacity-40"
          >
            <Trash2 size={16} color={COLOR_TOKENS.dangerText} />
          </Pressable>
        </View>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        icon={<Plus size={16} />}
        onClick={() =>
          onChange((current) => ({
            ...current,
            installments: [
              ...current.installments,
              { id: newId("installment"), title: "", deliverable: "", amountPaise: null, endsOn: null },
            ],
          }))
        }
      >
        {t("proposal.ratecard.terms.addPart")}
      </Button>
    </View>
  );
}

// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx (ItemsStep, ItemRow, iconForGroup, CustomItemSheet)
import { describeError } from "@vsolve/query/native";
import {
  Button,
  COLOR_TOKENS,
  ErrorState,
  Field,
  Input,
  QuantityStepper,
  Select,
  Sheet,
  Skeleton,
  SkeletonRegion,
  Text,
  cn,
  formatMoney,
  useT,
} from "@vsolve/mobile-ui";
import { Cable, Check, LayoutGrid, Lightbulb, ToggleRight, Users, Wrench, Zap, type LucideIcon } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import {
  ESTIMATE_UNITS,
  activeQuickSet,
  bundleKeysOf,
  bundleLabel,
  bundleQuantityOf,
  catalogueLineId,
  checkBand,
  isLabourEntry,
  itemLineAmount,
  type CommercialEstimateDraft,
  type EstimateUnit,
  type ItemLineDraft,
  type PriceBookEntry,
} from "@/features/proposal/model/commercial-estimate-draft";

import { AddRow, InlineQuantityControl, MoneyPad, unitShort } from "./parts";
import type { LineRefusal } from "../rate-card-estimate-composer";

/* --------------------------------------------------------------------------
   Step 2 — item-wise
   -------------------------------------------------------------------------- */

const GROUP_ICONS: Record<string, LucideIcon> = {
  points: Zap,
  boards: LayoutGrid,
  "mcb / db": ToggleRight,
  conduit: Cable,
  fixtures: Lightbulb,
  labour: Users,
};

export function iconForGroup(group: string | undefined): LucideIcon {
  return GROUP_ICONS[(group ?? "").trim().toLowerCase()] ?? Wrench;
}

/** The group a catalogue row without one is filed under. An id, not copy. */
const OTHER_GROUP = "Other";

export function ItemsStep({
  draft,
  entries,
  loading,
  loadError,
  onRetry,
  rateCardUnavailable,
  lineErrors,
  onQuickSet,
  onQuantity,
  onRate,
  onCustomQuantity,
  onCustomRate,
  onAddCustom,
}: {
  draft: CommercialEstimateDraft;
  entries: readonly PriceBookEntry[];
  loading: boolean;
  loadError: unknown;
  onRetry: () => void;
  rateCardUnavailable: boolean;
  lineErrors: LineRefusal | null;
  onQuickSet: (key: string) => void;
  onQuantity: (entry: PriceBookEntry, quantity: number) => void;
  onRate: (entry: PriceBookEntry) => void;
  onCustomQuantity: (lineId: string, quantity: number) => void;
  onCustomRate: (lineId: string) => void;
  onAddCustom: () => void;
}) {
  const t = useT();
  const items = useMemo(() => entries.filter((entry) => !isLabourEntry(entry)), [entries]);
  const groups = useMemo(() => {
    const names: string[] = [];
    for (const entry of items) {
      const name = entry.work_item.group?.trim() || OTHER_GROUP;
      if (!names.includes(name)) names.push(name);
    }
    return names;
  }, [items]);
  const [tab, setTab] = useState<string | null>(null);
  const activeTab = tab !== null && groups.includes(tab) ? tab : (groups[0] ?? null);
  const bundles = useMemo(() => bundleKeysOf(items), [items]);
  const activeBundle = useMemo(() => activeQuickSet(draft, items), [draft, items]);
  const custom = draft.itemLines.filter((line) => line.isCustom);

  if (loading) {
    return (
      <SkeletonRegion loading label={t("proposal.ratecard.loadingRateCard")}>
        <View className="gap-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </View>
      </SkeletonRegion>
    );
  }

  if (loadError) {
    const presentation = describeError(loadError, "read");
    return (
      <ErrorState
        title={t("proposal.ratecard.rateCardFailed")}
        message={presentation.message}
        severity={presentation.severity}
        actionLabel={t("common.tryAgain")}
        onAction={onRetry}
        reference={presentation.reference}
      />
    );
  }

  return (
    <View className="gap-4">
      {rateCardUnavailable ? (
        <ErrorState
          inline
          severity="warning"
          title={t("proposal.ratecard.ratesUnpublished")}
          message={t("proposal.ratecard.ratesUnpublishedItems")}
        />
      ) : null}

      {bundles.length > 0 ? (
        <View accessibilityLabel={t("proposal.ratecard.quickSets")} className="flex-row flex-wrap gap-2">
          {bundles.map((key) => {
            const selected = activeBundle === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={bundleLabel(key)}
                accessibilityState={{ selected }}
                onPress={() => onQuickSet(key)}
                className={cn(
                  "min-h-11 flex-row items-center gap-1.5 rounded-full px-4",
                  // The set on the estimate right now reads as chosen; the others stay quiet.
                  // A tick too, not colour alone.
                  selected
                    ? "border-2 border-action-secondary bg-action-secondary"
                    : "border border-info-line bg-info-surface active:bg-surface-hover",
                )}
              >
                {selected ? (
                  <Check size={16} color={COLOR_TOKENS.actionSecondaryText} />
                ) : (
                  <LayoutGrid size={16} color={COLOR_TOKENS.infoText} />
                )}
                <Text className={cn("shrink text-sm font-medium", selected ? "text-action-secondary-text" : "text-info-text")}>
                  {bundleLabel(key)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {groups.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          accessibilityLabel={t("proposal.ratecard.workGroups")}
          contentContainerClassName="gap-2 pb-1"
        >
          {groups.map((name) => {
            const on = name === activeTab;
            const label = name === OTHER_GROUP ? t("proposal.ratecard.groupOther") : name;
            return (
              <Pressable
                key={name}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected: on }}
                onPress={() => setTab(name)}
                className={cn(
                  "min-h-11 justify-center rounded-full border px-4",
                  on ? "border-action-secondary bg-selected-surface" : "border-line bg-surface",
                )}
              >
                <Text className={cn("text-sm font-medium", on ? "text-text" : "text-text-secondary")}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {items.length === 0 && custom.length === 0 ? (
        <View className="items-center gap-3 py-6">
          <Wrench color={COLOR_TOKENS.text} size={32} />
          <Text className="text-center text-lg font-semibold text-text">{t("proposal.ratecard.firstItem")}</Text>
          <Text className="text-center text-sm text-text-secondary">{t("proposal.ratecard.noCatalogueItems")}</Text>
          <Button size="xl" block onPress={onAddCustom}>{t("proposal.ratecard.addWork")}</Button>
        </View>
      ) : null}

      <View className="gap-2">
        {items
          .filter((entry) => (entry.work_item.group?.trim() || OTHER_GROUP) === activeTab)
          .map((entry) => {
            const line = draft.itemLines.find((row) => row.id === catalogueLineId(entry.work_item.id));
            const rate = line?.ratePaise ?? entry.partner_rate_paise ?? entry.reference_rate_paise;
            const quantity = line === undefined ? 0 : Number(line.quantity) || 0;
            const refusal = line !== undefined && lineErrors?.itemLineIds.includes(line.id) ? lineErrors : null;
            const band = line === undefined ? "ok" : checkBand(line, line.ratePaise);
            return (
              <ItemRow
                key={entry.work_item.id}
                icon={iconForGroup(entry.work_item.group)}
                name={entry.work_item.name}
                rateLabel={
                  rate === null
                    ? t("proposal.ratecard.setRate")
                    : `${formatMoney(rate)}/${unitShort(entry.work_item.unit, t)}`
                }
                rateWarning={band === "below" || band === "above" ? t("proposal.ratecard.outsideRange") : null}
                quantity={quantity}
                selected={quantity > 0}
                amount={line === undefined ? null : itemLineAmount(line)}
                bundleHint={
                  bundles.length > 0
                    ? bundles
                        .map((key) => {
                          const value = bundleQuantityOf(entry, key);
                          return value === null ? null : `${bundleLabel(key)} ${value}`;
                        })
                        .filter(Boolean)
                        .join(" · ")
                    : ""
                }
                error={refusal?.message ?? null}
                onQuantity={(next) => onQuantity(entry, next)}
                onRate={() => onRate(entry)}
              />
            );
          })}
      </View>

      {custom.length > 0 ? (
        <View className="gap-2">
          <Text accessibilityRole="header" className="text-xs font-medium uppercase tracking-wider text-text-muted">
            {t("proposal.ratecard.notInCatalogue")}
          </Text>
          {custom.map((line) => {
            const refusal = lineErrors?.itemLineIds.includes(line.id) ? lineErrors : null;
            return (
              <ItemRow
                key={line.id}
                icon={Wrench}
                name={line.title}
                chip={t("proposal.ratecard.custom")}
                rateLabel={
                  line.ratePaise === null
                    ? t("proposal.ratecard.setRate")
                    : `${formatMoney(line.ratePaise)}/${unitShort(line.unit, t)}`
                }
                rateWarning={null}
                quantity={Number(line.quantity) || 0}
                selected
                amount={itemLineAmount(line)}
                bundleHint=""
                error={refusal?.message ?? null}
                onQuantity={(next) => onCustomQuantity(line.id, next)}
                onRate={() => onCustomRate(line.id)}
              />
            );
          })}
        </View>
      ) : null}

      {items.length > 0 || custom.length > 0 ? (
        <AddRow label={t("proposal.ratecard.somethingNotListed")} onClick={onAddCustom} />
      ) : null}
    </View>
  );
}

export function ItemRow({
  icon: Icon,
  name,
  chip,
  rateLabel,
  rateWarning,
  quantity,
  selected,
  amount,
  bundleHint,
  error,
  onQuantity,
  onRate,
}: {
  icon: LucideIcon;
  name: string;
  chip?: string;
  rateLabel: string;
  rateWarning: string | null;
  quantity: number;
  selected: boolean;
  amount: number | null;
  bundleHint: string;
  error: string | null;
  onQuantity: (quantity: number) => void;
  onRate: () => void;
}) {
  const t = useT();
  return (
    <View
      className={cn(
        "gap-2 rounded-card bg-surface p-3",
        error ? "border-2 border-danger-line" : selected ? "border-2 border-action" : "border border-line",
      )}
    >
      {/* The name and rate take the first line; the quantity control drops below at large text. */}
      <View className="flex-row flex-wrap items-center gap-3">
        <View className="min-w-0 flex-1 flex-row items-center gap-3" style={{ minWidth: 160 }}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className={cn(
              "size-10 shrink-0 items-center justify-center rounded-control",
              selected ? "bg-action-surface" : "bg-surface-sunken",
            )}
          >
            <Icon size={20} color={selected ? COLOR_TOKENS.actionActive : COLOR_TOKENS.textMuted} />
          </View>
          <View className="min-w-0 flex-1">
            <View className="flex-row flex-wrap items-center gap-1.5">
              <Text className="shrink text-sm font-medium text-text">{name}</Text>
              {chip ? (
                <View className="rounded-full bg-surface-sunken px-2 py-0.5">
                  <Text className="text-xs font-medium uppercase text-text-muted">{chip}</Text>
                </View>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${rateLabel} ${t("proposal.ratecard.changeRateFor", { name })}`}
              onPress={onRate}
              className="min-h-11 justify-center self-start"
            >
              <Text className={cn("text-sm font-semibold underline", rateWarning ? "text-danger-text" : "text-action-secondary")}>
                {rateLabel}
              </Text>
            </Pressable>
          </View>
        </View>
        <InlineQuantityControl
          label={t("proposal.ratecard.quantityFor", { name })}
          value={quantity}
          onChange={onQuantity}
          decrementLabel={t("proposal.ratecard.oneFewer", { name })}
          incrementLabel={t("proposal.ratecard.oneMore", { name })}
        />
      </View>
      {bundleHint || amount !== null ? (
        <View className="flex-row flex-wrap items-baseline justify-between gap-2">
          <Text className="min-w-0 flex-1 text-xs text-text-muted">{bundleHint}</Text>
          {amount !== null ? <Text className="max-w-full text-sm font-medium text-text">{formatMoney(amount)}</Text> : null}
        </View>
      ) : null}
      {rateWarning && !error ? <Text className="text-xs text-danger-text">{rateWarning}</Text> : null}
      {error ? (
        <Text accessibilityRole="alert" className="text-xs font-semibold text-danger-text">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/* --------------------------------------------------------------------------
   Custom item sheet
   -------------------------------------------------------------------------- */

export function CustomItemSheet({
  onAdd,
  onClose,
  newId,
}: {
  onAdd: (line: ItemLineDraft) => void;
  onClose: () => void;
  newId: () => string;
}) {
  const t = useT();
  const [title, setTitle] = useState("");
  const [unit, setUnit] = useState<EstimateUnit>("each");
  const [quantity, setQuantity] = useState(1);
  const [rate, setRate] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const ready = title.trim() !== "" && rate !== null;

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("proposal.ratecard.somethingNotListed")}
    >
      <MoneyPad
        title={title.trim() === "" ? t("proposal.ratecard.customItem") : title.trim()}
        icon="price"
        amountPaise={rate}
        onChange={setRate}
        onDone={() => {
          setTried(true);
          if (!ready) return;
          onAdd({
            id: newId(),
            category: "",
            title: title.trim(),
            unit,
            quantity: String(quantity),
            ratePaise: rate,
            workItemId: null,
            isCustom: true,
          });
        }}
      >
        <View className="gap-3">
          <Field
            label={t("proposal.ratecard.sheet.whatIsIt")}
            error={tried && title.trim() === "" ? t("proposal.ratecard.sheet.nameItem") : undefined}
          >
            <Input testID="custom-item-title" value={title} maxLength={120} onChangeText={setTitle} />
          </Field>
          <Field label={t("proposal.ratecard.sheet.unit")}>
            <Select
              value={unit}
              options={ESTIMATE_UNITS.map((option) => ({ value: option.value, label: option.label }))}
              onChange={(event) => setUnit(event.target.value as EstimateUnit)}
            />
          </Field>
          <View className="rounded-control border border-line bg-surface-sunken px-3 py-2">
            <QuantityStepper
              label={t("proposal.ratecard.sheet.howMany")}
              value={quantity}
              onChange={setQuantity}
              min={1}
              decrementLabel={t("proposal.ratecard.sheet.oneFewer")}
              incrementLabel={t("proposal.ratecard.sheet.oneMore")}
            />
          </View>
          <Text className="text-xs text-text-muted">
            {t("proposal.ratecard.sheet.ratePerBelow", { unit: unitShort(unit, t) })}
          </Text>
        </View>
      </MoneyPad>
    </Sheet>
  );
}

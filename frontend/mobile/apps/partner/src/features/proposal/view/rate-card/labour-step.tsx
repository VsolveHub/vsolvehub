// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx
// (LabourStep, LabourRow, CustomLabourSheet). Modelled on ../commercial-estimate-composer.tsx.
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { Check, Users } from "lucide-react-native";
import {
  ErrorState,
  Field,
  Input,
  QuantityStepper,
  Sheet,
  Skeleton,
  SkeletonRegion,
  Text,
  cn,
  formatMoney,
  useT,
  COLOR_TOKENS,
} from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";

import {
  catalogueLineId,
  checkBand,
  isLabourEntry,
  labourLineAmount,
  type CommercialEstimateDraft,
  type LabourLineDraft,
  type PriceBookEntry,
} from "../../model/commercial-estimate-draft";
import { AddRow, MoneyPad } from "./parts";

export function LabourStep({
  draft,
  entries,
  loading,
  loadError,
  onRetry,
  rateCardUnavailable,
  onToggle,
  onChange,
  onRemove,
  onRate,
  onAddRole,
}: {
  draft: CommercialEstimateDraft;
  entries: readonly PriceBookEntry[];
  loading: boolean;
  loadError: unknown;
  onRetry: () => void;
  rateCardUnavailable: boolean;
  onToggle: (entry: PriceBookEntry) => void;
  onChange: (lineId: string, patch: Partial<LabourLineDraft>) => void;
  onRemove: (lineId: string) => void;
  onRate: (lineId: string) => void;
  onAddRole: () => void;
}) {
  const t = useT();
  const roles = useMemo(() => entries.filter(isLabourEntry), [entries]);
  const custom = draft.labourLines.filter((line) => !line.workItemId);

  if (loading) {
    return (
      <SkeletonRegion loading label={t("proposal.ratecard.loadingRateCard")}>
        <View className="gap-2">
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
    <View className="gap-3">
      {rateCardUnavailable ? (
        <ErrorState
          inline
          severity="warning"
          title={t("proposal.ratecard.ratesUnpublished")}
          message={t("proposal.ratecard.ratesUnpublishedLabour")}
        />
      ) : null}
      {roles.length === 0 && custom.length === 0 ? (
        <Text className="text-sm leading-6 text-text-secondary">{t("proposal.ratecard.noLabourRoles")}</Text>
      ) : null}
      <View className="gap-2">
        {roles.map((entry) => {
          const line = draft.labourLines.find((row) => row.id === catalogueLineId(entry.work_item.id));
          const rate = line?.ratePaisePerDay ?? entry.partner_rate_paise ?? entry.reference_rate_paise;
          return (
            <LabourRow
              key={entry.work_item.id}
              name={entry.work_item.name}
              line={line ?? null}
              rateLabel={
                rate === null || rate === undefined
                  ? t("proposal.ratecard.setRate")
                  : t("proposal.ratecard.perDayRate", { amount: formatMoney(rate) })
              }
              onToggle={() => onToggle(entry)}
              onChange={(patch) => {
                if (line) onChange(line.id, patch);
              }}
              onRate={() => {
                if (line === undefined) onToggle(entry);
                onRate(catalogueLineId(entry.work_item.id));
              }}
            />
          );
        })}
        {custom.map((line) => (
          <LabourRow
            key={line.id}
            name={line.role}
            chip={t("proposal.ratecard.custom")}
            line={line}
            rateLabel={
              line.ratePaisePerDay === null
                ? t("proposal.ratecard.setRate")
                : t("proposal.ratecard.perDayRate", { amount: formatMoney(line.ratePaisePerDay) })
            }
            onToggle={() => onRemove(line.id)}
            onChange={(patch) => onChange(line.id, patch)}
            onRate={() => onRate(line.id)}
          />
        ))}
      </View>
      <AddRow label={t("proposal.ratecard.addRole")} onClick={onAddRole} />
    </View>
  );
}

export function LabourRow({
  name,
  chip,
  line,
  rateLabel,
  onToggle,
  onChange,
  onRate,
}: {
  name: string;
  chip?: string;
  line: LabourLineDraft | null;
  rateLabel: string;
  onToggle: () => void;
  onChange: (patch: Partial<LabourLineDraft>) => void;
  onRate: () => void;
}) {
  const t = useT();
  const selected = line !== null;
  const amount = line === null ? null : labourLineAmount(line);
  const band = line === null ? "ok" : checkBand(line, line.ratePaisePerDay);
  const outside = band === "below" || band === "above";
  return (
    <View className={cn("gap-2 rounded-card bg-surface p-3", selected ? "border-2 border-action" : "border border-line")}>
      <View className="flex-row items-center gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected }}
          accessibilityLabel={
            selected ? t("proposal.ratecard.removeNamed", { name }) : t("proposal.ratecard.addNamed", { name })
          }
          onPress={onToggle}
          className={cn(
            "h-11 w-11 items-center justify-center rounded-control",
            selected ? "bg-action-surface" : "bg-surface-sunken",
          )}
        >
          {selected ? <Check size={20} color={COLOR_TOKENS.success} /> : <Users size={20} color={COLOR_TOKENS.textMuted} />}
        </Pressable>
        <View className="min-w-0 flex-1">
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Text className="shrink text-sm font-bold text-text">{name}</Text>
            {chip ? (
              <Text className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-bold uppercase text-text-muted">
                {chip}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${rateLabel} ${t("proposal.ratecard.changeDayRateFor", { name })}`}
            onPress={onRate}
            className="min-h-11 justify-center self-start"
          >
            <Text className={cn("text-sm font-semibold underline", outside ? "text-danger-text" : "text-action-secondary")}>
              {rateLabel}
            </Text>
          </Pressable>
        </View>
        {amount !== null ? <Text className="text-base font-extrabold text-text">{formatMoney(amount)}</Text> : null}
      </View>
      {line !== null ? (
        <View className="gap-2">
          <QuantityStepper
            label={t("proposal.ratecard.people")}
            value={line.memberCount}
            onChange={(memberCount) => onChange({ memberCount })}
            min={1}
            decrementLabel={t("proposal.ratecard.oneFewer", { name })}
            incrementLabel={t("proposal.ratecard.oneMore", { name })}
          />
          <QuantityStepper
            label={t("proposal.ratecard.days")}
            value={line.dayCount}
            onChange={(dayCount) => onChange({ dayCount })}
            min={1}
            decrementLabel={t("proposal.ratecard.dayFewerFor", { name })}
            incrementLabel={t("proposal.ratecard.dayMoreFor", { name })}
          />
        </View>
      ) : null}
      {outside ? <Text className="text-xs text-danger-text">{t("proposal.ratecard.outsideRange")}</Text> : null}
    </View>
  );
}

export function CustomLabourSheet({
  onAdd,
  onClose,
  newId,
}: {
  onAdd: (line: LabourLineDraft) => void;
  onClose: () => void;
  newId: () => string;
}) {
  const t = useT();
  const [role, setRole] = useState("");
  const [people, setPeople] = useState(1);
  const [days, setDays] = useState(1);
  const [rate, setRate] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const ready = role.trim() !== "" && rate !== null;

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("proposal.ratecard.addRole")}
    >
      <MoneyPad
        title={
          role.trim() === ""
            ? t("proposal.ratecard.sheet.ratePerDay")
            : t("proposal.ratecard.sheet.rolePerDay", { role: role.trim() })
        }
        icon="crew"
        amountPaise={rate}
        onChange={setRate}
        onDone={() => {
          setTried(true);
          if (!ready) return;
          onAdd({
            id: newId(),
            role: role.trim(),
            team: "",
            memberCount: people,
            dayCount: days,
            ratePaisePerDay: rate,
            workItemId: null,
          });
        }}
      >
        <View className="gap-2">
          <Field
            label={t("proposal.ratecard.role")}
            error={tried && role.trim() === "" ? t("proposal.ratecard.sheet.nameRole") : undefined}
          >
            <Input
              value={role}
              maxLength={80}
              placeholder={t("proposal.ratecard.sheet.rolePlaceholder")}
              onChangeText={setRole}
            />
          </Field>
          <View className="gap-1 rounded-control border border-line/60 bg-surface-sunken/40 px-2.5 py-1">
            <QuantityStepper
              label={t("proposal.ratecard.people")}
              value={people}
              onChange={setPeople}
              min={1}
              decrementLabel={t("proposal.ratecard.sheet.oneFewerPerson")}
              incrementLabel={t("proposal.ratecard.sheet.oneMorePerson")}
            />
            <View className="border-t border-line/40" />
            <QuantityStepper
              label={t("proposal.ratecard.days")}
              value={days}
              onChange={setDays}
              min={1}
              decrementLabel={t("proposal.ratecard.sheet.oneDayFewer")}
              incrementLabel={t("proposal.ratecard.sheet.oneMoreDay")}
            />
          </View>
        </View>
      </MoneyPad>
    </Sheet>
  );
}

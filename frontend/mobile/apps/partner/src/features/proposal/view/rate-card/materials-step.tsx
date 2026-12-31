// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx
// (MaterialsStep, MaterialSheet). Modelled on ../commercial-estimate-composer.tsx.
import { useState } from "react";
import { Keyboard, Pressable, View } from "react-native";
import { Check, ChevronDown, PackageCheck, Trash2 } from "lucide-react-native";
import {
  Button,
  Field,
  Input,
  QuantityStepper,
  Sheet,
  Skeleton,
  SkeletonRegion,
  Text,
  cn,
  useT,
  COLOR_TOKENS,
} from "@vsolve/mobile-ui";

import {
  materialKey,
  type MaterialBrandTier,
  type MaterialListLineDraft,
} from "../../model/commercial-estimate-draft";
import { AddRow, DecimalStepper } from "./parts";

export function MaterialsStep({
  rows,
  waiting,
  tier,
  labourWise,
  partnerTurnkey,
  onTier,
  onQuantity,
  onRemove,
  onAdd,
}: {
  rows: readonly MaterialListLineDraft[];
  waiting: boolean;
  tier: MaterialBrandTier;
  labourWise: boolean;
  partnerTurnkey: boolean;
  onTier: (tier: MaterialBrandTier) => void;
  onQuantity: (row: MaterialListLineDraft, quantity: string) => void;
  onRemove: (row: MaterialListLineDraft) => void;
  onAdd: () => void;
}) {
  const t = useT();
  const tiers = [
    ["STANDARD", "proposal.ratecard.materials.standard"],
    ["PREMIUM", "proposal.ratecard.materials.premium"],
  ] as const;
  return (
    <View className="gap-4">
      <Text className="text-sm leading-6 text-text-secondary">
        {partnerTurnkey
          ? labourWise
            ? t("proposal.ratecard.materials.turnkeyLabour")
            : t("proposal.ratecard.materials.turnkeyItems")
          : labourWise
            ? t("proposal.ratecard.materials.customerLabour")
            : t("proposal.ratecard.materials.customerItems")}
      </Text>

      {partnerTurnkey ? (
        <View className="flex-row gap-2 rounded-card border border-info-line bg-info-surface p-3">
          <PackageCheck size={20} color={COLOR_TOKENS.info} />
          <Text className="min-w-0 flex-1 text-xs leading-5 text-info-text">
            {t("proposal.ratecard.materials.turnkeyNote")}
          </Text>
        </View>
      ) : (
        <View accessibilityRole="radiogroup" accessibilityLabel={t("proposal.ratecard.materials.brandTier")} className="flex-row flex-wrap gap-2">
          {tiers.map(([value, label]) => {
            const on = tier === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={t(label)}
                onPress={() => onTier(on ? "" : value)}
                className={cn(
                  "min-h-12 grow basis-32 items-center justify-center rounded-card border px-2 py-2",
                  on ? "border-2 border-action bg-action-surface" : "border-line bg-surface",
                )}
              >
                <Text className={cn("text-center text-sm font-medium", on ? "text-action-active" : "text-text-secondary")}>
                  {t(label)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {waiting && rows.length === 0 ? (
        <SkeletonRegion
          loading
          label={
            partnerTurnkey
              ? t("proposal.ratecard.materials.buildingSchedule")
              : t("proposal.ratecard.materials.workingOut")
          }
        >
          <View className="gap-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </View>
        </SkeletonRegion>
      ) : null}

      {!waiting && rows.length === 0 ? (
        <Text className="text-sm leading-6 text-text-muted">
          {partnerTurnkey
            ? t("proposal.ratecard.materials.noneIncluded")
            : t("proposal.ratecard.materials.nothingToBuy")}
        </Text>
      ) : null}

      <View className="gap-2">
        {rows.map((row) => (
          <View key={materialKey(row)} className="gap-2 rounded-card border border-line bg-surface p-3">
            <View className="flex-row items-center gap-3">
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-medium text-text">{row.title}</Text>
                {row.spec ? <Text className="text-xs text-text-muted">{row.spec}</Text> : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("proposal.ratecard.removeNamed", { name: row.title })}
                onPress={() => onRemove(row)}
                className="h-11 w-11 items-center justify-center rounded-control"
              >
                <Trash2 size={18} color={COLOR_TOKENS.danger} />
              </Pressable>
            </View>
            <DecimalStepper
              name={row.title}
              value={row.quantity}
              unit={row.unit}
              onChange={(quantity) => onQuantity(row, quantity)}
            />
          </View>
        ))}
      </View>

      <AddRow
        label={
          partnerTurnkey
            ? t("proposal.ratecard.materials.addIncluded")
            : t("proposal.ratecard.materials.add")
        }
        onClick={onAdd}
      />
    </View>
  );
}

// Keep wire units independent of the device language.
const MATERIAL_UNITS = [
  ["pieces", "proposal.ratecard.pieces"],
  ["coils", "proposal.presets.unit.coils"],
  ["boxes", "proposal.presets.unit.boxes"],
  ["bags", "proposal.presets.unit.bags"],
  ["rolls", "proposal.ratecard.rolls"],
  ["m", "proposal.ratecard.metres"],
  ["sq ft", "proposal.ratecard.sqft"],
  ["L", "proposal.ratecard.litres"],
  ["kg", "proposal.ratecard.kilograms"],
  ["cans", "proposal.presets.unit.cans"],
  ["sheets", "proposal.presets.unit.sheets"],
  ["sets", "proposal.presets.unit.sets"],
  ["other", "proposal.ratecard.otherUnit"],
  ["", "proposal.ratecard.noUnit"],
] as const;

export function MaterialSheet({
  onAdd,
  onClose,
}: {
  onAdd: (row: MaterialListLineDraft) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [title, setTitle] = useState("");
  const [unit, setUnit] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [customUnit, setCustomUnit] = useState("");
  const selected = MATERIAL_UNITS.find(([value]) => value === unit);
  const [quantity, setQuantity] = useState(1);
  const [tried, setTried] = useState(false);

  // Switch content in the same native modal so Android back returns to the draft.
  if (choosing) {
    return (
      <Sheet open measureKeyboardOverlap title={t("proposal.ratecard.chooseUnit")} onOpenChange={setChoosing}>
        {MATERIAL_UNITS.map(([value, key]) => (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityState={{ checked: unit === value }}
            onPress={() => { setUnit(value); setChoosing(false); }}
            className={cn("min-h-12 flex-row items-center gap-2 border-b border-line px-3 py-2", unit === value && "bg-action-surface")}
          >
            <Text className="flex-1 text-base text-text">{t(key)}</Text>
            {unit === value ? <Check size={18} color={COLOR_TOKENS.text} /> : null}
          </Pressable>
        ))}
      </Sheet>
    );
  }

  return (
    <Sheet
      open
      measureKeyboardOverlap
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("proposal.ratecard.materials.add")}
      footer={
        <View className="flex-row flex-wrap justify-end gap-2">
          <Button variant="ghost" onPress={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            onPress={() => {
              setTried(true);
              if (title.trim() === "") return;
              onAdd({ title: title.trim(), spec: "", unit: unit === "other" ? customUnit.trim() : unit, quantity: String(quantity), note: "" });
            }}
          >
            {t("proposal.ratecard.sheet.add")}
          </Button>
        </View>
      }
    >
      <View className="gap-3">
        <Field
          required label={t("proposal.ratecard.sheet.material")}
          error={tried && title.trim() === "" ? t("proposal.ratecard.sheet.nameMaterial") : undefined}
        >
          <Input testID="material-title" value={title} maxLength={120} onChangeText={setTitle} />
        </Field>
        <Field label={t("proposal.ratecard.sheet.unit")}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("proposal.ratecard.chooseUnit")}
            accessibilityValue={{ text: selected && unit ? t(selected[1]) : t("proposal.ratecard.noUnit") }}
            onPress={() => { Keyboard.dismiss(); setChoosing(true); }}
            className="min-h-12 flex-row items-center gap-2 rounded-control border border-line-strong px-3 py-2"
          >
            <Text className="flex-1 text-base text-text">{selected && unit ? t(selected[1]) : t("proposal.ratecard.chooseUnit")}</Text>
            <ChevronDown size={18} color={COLOR_TOKENS.text} />
          </Pressable>
        </Field>
        {unit === "other" ? (
          <Input testID="material-unit" accessibilityLabel={t("proposal.ratecard.otherUnit")} value={customUnit} maxLength={32} onChangeText={setCustomUnit} />
        ) : null}
        <QuantityStepper
          label={t("proposal.ratecard.sheet.howMany")}
          value={quantity}
          onChange={setQuantity}
          min={1}
          decrementLabel={t("proposal.ratecard.sheet.oneFewer")}
          incrementLabel={t("proposal.ratecard.sheet.oneMore")}
        />
      </View>
    </Sheet>
  );
}

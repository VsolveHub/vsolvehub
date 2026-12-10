// Ported from frontend/apps/partner/features/stays/view/amenity-checklist.tsx
import { Text, useT } from "@vsolve/mobile-ui";
import { Plus, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { ErrorNote, Toggle, ink } from "./room-management-ui";
import { Button, Input } from "./stays-controls";

/** Longest custom entry the server keeps (proposal 0032). */
const MAX_CUSTOM_LENGTH = 30;

/** The server's fixed list of facilities, plus the ones the host types themselves. */
export function AmenityChecklist({
  options,
  value,
  onChange,
  custom,
  onCustomChange,
}: {
  options: readonly { key: string; label: string }[] | undefined;
  value: Record<string, boolean>;
  onChange: (next: Record<string, boolean>) => void;
  custom: readonly string[];
  onCustomChange: (next: string[]) => void;
}) {
  const t = useT();
  const width = useWindowDimensions().width;
  return (
    <View className="gap-3">
      <Text className="text-sm font-semibold text-text">{t("stays.amenities.legend")}</Text>
      <View className="flex-row flex-wrap gap-2">
        {(options ?? []).map(({ key, label }) => (
          <View key={key} style={{ width: width >= 768 ? "32%" : width >= 360 ? "48%" : "100%" }}>
            <Toggle label={label} checked={value[key] === true} onChange={() => onChange({ ...value, [key]: value[key] !== true })} />
          </View>
        ))}
      </View>
      <CustomChips label={t("stays.custom.addYourOwn")} placeholder={t("stays.custom.amenityPlaceholder")} values={custom} onChange={onCustomChange} max={15} />
    </View>
  );
}

/** A host's own short labels as removable chips with one "Add" box. */
export function CustomChips({
  label,
  placeholder,
  values,
  onChange,
  max,
}: {
  label: string;
  placeholder: string;
  values: readonly string[];
  onChange: (next: string[]) => void;
  max: number;
}) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  function add() {
    const text = draft.trim().replace(/\s+/g, " ");
    if (text.length < 2) return setError(t("stays.custom.tooShort"));
    if (values.some((item) => item.toLowerCase() === text.toLowerCase())) return setError(t("stays.custom.duplicate"));
    if (values.length >= max) return setError(t("stays.custom.tooMany", { n: max }));
    setError("");
    setDraft("");
    onChange([...values, text]);
  }

  return (
    <View className="gap-2">
      <Text className="text-xs font-semibold text-text-secondary">{label}</Text>
      {values.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {values.map((item) => (
            <View key={item} className="min-h-11 max-w-full flex-row items-center gap-1 rounded-full border border-selected bg-selected-surface pl-3 pr-1">
              <Text className="shrink text-sm font-semibold text-navy-700">{item}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t("stays.custom.remove", { item })} onPress={() => onChange(values.filter((other) => other !== item))} className="size-11 items-center justify-center rounded-full">
                <X size={14} color={ink} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      <View className="flex-row gap-2">
        <View className="min-w-0 flex-1">
          <Input accessibilityLabel={label} value={draft} maxLength={MAX_CUSTOM_LENGTH} placeholder={placeholder} onChangeText={(text) => { setDraft(text); setError(""); }} onSubmitEditing={add} />
        </View>
        <Button variant="outline" icon={<Plus size={16} color={ink} />} onPress={add}>{t("stays.custom.add")}</Button>
      </View>
      <ErrorNote message={error} />
    </View>
  );
}

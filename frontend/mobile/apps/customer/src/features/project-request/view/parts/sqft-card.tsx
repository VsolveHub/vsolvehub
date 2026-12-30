// Ported from frontend/apps/customer/features/project-request/view/parts/sqft-card.tsx
import { Button, FluidTextInput, MAX_FONT_SCALE, Sheet, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";

/**
 * A quantity as one large number, typed on a keypad in a sheet — the one thing the brief lets
 * a customer type. A rough number is fine; vendors measure on the visit.
 */
export interface SqftCardProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  hint?: string;
  /** "sq ft", when the catalogue's question has one. */
  unit?: string;
}

export function SqftCard({ label, value, onChange, hint, unit }: SqftCardProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const parsed = Number.parseInt(draft, 10);
  const isValid = Number.isFinite(parsed) && parsed > 0;

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          value === null
            ? `${label}. Not answered`
            : `${label}. Currently ${value}${unit === undefined ? "" : ` ${unit}`}. Change`
        }
        onPress={() => {
          setDraft(value === null ? "" : String(value));
          setOpen(true);
        }}
        className="w-full rounded-[14px] border border-line bg-surface px-3.5 py-[13px] active:bg-surface-hover"
      >
        <Text className="text-xs font-semibold text-text-muted">{label}</Text>
        <View className="mt-1 flex-row items-baseline gap-1.5">
          <Text className="text-2xl font-bold tracking-[-0.5px] tabular-nums text-text">
            {value === null ? "—" : value.toLocaleString("en-IN")}
          </Text>
          {unit === undefined ? null : <Text className="text-sm text-text-muted">{unit}</Text>}
        </View>
      </Pressable>

      {hint !== undefined ? (
        <Text className="mt-1.5 text-xs leading-5 text-text-muted">{hint}</Text>
      ) : null}

      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={label}
        description={hint ?? "A rough number is fine — vendors measure on the visit."}
        footer={
          <View className="flex-row justify-end gap-2">
            <Button variant="ghost" onPress={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!isValid}
              onPress={() => {
                if (!isValid) return;
                onChange(parsed);
                setOpen(false);
              }}
            >
              Done
            </Button>
          </View>
        }
      >
        <View className="flex-row items-baseline gap-2 py-2">
          <FluidTextInput
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            autoFocus
            keyboardType="number-pad"
            value={draft}
            onChangeText={(text) => setDraft(text.replace(/[^0-9]/g, ""))}
            accessibilityLabel={unit === undefined ? label : `${label}, in ${unit}`}
            className="min-w-0 flex-1 border-b-2 border-line-strong pb-1 text-3xl text-text"
            style={{ fontFamily: "PlusJakartaSans_700Bold", fontVariant: ["tabular-nums"] }}
          />
          {unit === undefined ? null : (
            <Text className="shrink-0 text-base text-text-muted">{unit}</Text>
          )}
        </View>
      </Sheet>
    </View>
  );
}

// Ported from frontend/apps/customer/features/booking/view/parts/picker-row.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

/**
 * One tappable row standing for a choice made elsewhere — a sheet, a dialog. The label is what
 * it is, the value is what was chosen, and the trailing word says what a tap does.
 */
export interface PickerRowProps {
  label: string;
  /** The chosen value, or null when nothing is chosen yet. */
  value: string | null;
  placeholder: string;
  onOpen: () => void;
  icon?: ReactNode;
  trailing?: "chevron" | "word";
  /** Overrides "Choose"/"Change". */
  trailingWord?: string;
  /** The orange, promoted treatment for the row the screen turns on. */
  emphasis?: boolean;
  disabled?: boolean;
}

export function PickerRow({
  label,
  value,
  placeholder,
  onOpen,
  icon,
  trailing = "chevron",
  trailingWord,
  emphasis = false,
  disabled = false,
}: PickerRowProps) {
  const word = trailingWord ?? (value === null ? "Choose" : "Change");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        value === null ? `${label}. ${placeholder}` : `${label}. Currently ${value}. Change`
      }
      accessibilityState={{ disabled }}
      onPress={onOpen}
      disabled={disabled}
      className={`w-full flex-row items-center gap-3 rounded-[14px] px-3.5 py-[13px] ${
        emphasis
          ? "border-[1.5px] border-action bg-action-surface active:bg-signal-100"
          : "border border-line bg-surface active:bg-surface-hover"
      } ${disabled ? "opacity-60" : ""}`}
    >
      {icon ? (
        <View
          className={`size-10 shrink-0 items-center justify-center rounded-control ${
            emphasis ? "bg-signal-200" : "bg-surface-sunken"
          }`}
        >
          {icon}
        </View>
      ) : null}
      <View className="min-w-0 flex-1">
        <Text
          className={`text-xs font-semibold ${emphasis ? "text-warning-text" : "text-text-muted"}`}
        >
          {label}
        </Text>
        <Text
          className={`mt-0.5 text-[15px] font-semibold ${
            value === null ? "text-text-muted" : "text-text"
          }`}
        >
          {value ?? placeholder}
        </Text>
      </View>

      {trailing === "word" ? (
        <Text
          className={`shrink-0 text-[13px] font-semibold ${
            emphasis ? "text-warning-text" : "text-text-link"
          }`}
        >
          {word}
        </Text>
      ) : (
        <Svg width={16} height={16} viewBox="0 0 20 20" fill="none">
          <Path
            d="M7.5 4.5 13 10l-5.5 5.5"
            stroke={COLOR_TOKENS.textMuted}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      )}
    </Pressable>
  );
}

/** The icon colour a `PickerRow` gives its glyph: orange when emphasised, muted otherwise. */
export function pickerRowIconColor(emphasis: boolean): string {
  return emphasis ? COLOR_TOKENS.action : COLOR_TOKENS.textMuted;
}

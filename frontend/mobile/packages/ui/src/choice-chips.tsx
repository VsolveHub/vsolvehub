// Ported from frontend/packages/ui/src/choice-chips.tsx
import { useId } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { cn } from "./cn";
import { Text } from "./text";
import { COLOR_TOKENS } from "./tokens";

export interface ChoiceChipOption {
  value: string;
  label: string;
  description?: string | null;
}

export interface ChoiceChipsProps {
  label: string;
  name: string;
  options: readonly ChoiceChipOption[];
  value: string | null;
  onChange: (value: string) => void;
  layout?: "wrap" | "bar";
  /** `pill`: fully rounded chips with a check on the chosen one (setup questions). */
  appearance?: "default" | "pill";
  disabled?: boolean;
  className?: string;
}

const SELECTED = "border-selected bg-selected-surface";
const UNSELECTED = "border-line-strong bg-surface";

export function ChoiceChips({
  label,
  name,
  options,
  value,
  onChange,
  layout = "wrap",
  appearance = "default",
  disabled = false,
  className,
}: ChoiceChipsProps) {
  const labelId = useId();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      className={cn(layout === "wrap" ? (appearance === "pill" ? "flex-row flex-wrap gap-2.5" : "flex-row flex-wrap gap-2") : "w-full flex-row", className)}
    >
      <Text nativeID={labelId} className="sr-only">
        {label}
      </Text>
      {options.map((option, index) => {
        const checked = value === option.value;
        const isFirst = index === 0;
        const isLast = index === options.length - 1;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled }}
            accessibilityLabel={option.label}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            testID={`${name}-${option.value}`}
            className={cn(
              "min-h-11 items-center justify-center border px-3 py-2",
              checked ? SELECTED : UNSELECTED,
              layout === "wrap"
                ? appearance === "pill" ? "flex-row gap-1.5 rounded-full px-5" : "rounded-control px-4"
                : cn("flex-1", isFirst && "rounded-l-control", isLast && "rounded-r-control"),
            )}
          >
            {appearance === "pill" && layout === "wrap" && checked ? (
              <Svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke={COLOR_TOKENS.textLink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M3.5 8.5l3 3 6-6.5" />
              </Svg>
            ) : null}
            <Text className={cn("text-center text-sm", checked ? "font-semibold text-text" : "font-medium text-text-secondary")}>
              {option.label}
            </Text>
            {option.description && layout === "wrap" ? (
              <Text className="text-xs text-text-secondary">{option.description}</Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

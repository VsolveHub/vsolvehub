// Ported from frontend/packages/ui/src/quantity-stepper.tsx
import { useId } from "react";
import { Pressable, View } from "react-native";

import { cn } from "./cn";
import { Text } from "./text";

export interface QuantityStepperProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  decrementLabel: string;
  incrementLabel: string;
  hint?: string;
  disabled?: boolean;
  unit?: string;
  className?: string;
  hideLabel?: boolean;
  size?: "sm" | "md";
  roundedButtons?: boolean;
}

export function QuantityStepper({
  label,
  value,
  onChange,
  min = 1,
  max,
  decrementLabel,
  incrementLabel,
  hint,
  disabled = false,
  unit,
  className,
  hideLabel = false,
  size = "md",
  roundedButtons = false,
}: QuantityStepperProps) {
  const labelId = useId();
  const atMin = value <= min;
  const atMax = max !== undefined && value >= max;
  const isSm = size === "sm";

  return (
    <View className={cn("gap-1.5", className)}>
      <View
        className={cn(
          "flex-row flex-wrap items-center",
          hideLabel ? "justify-end" : "justify-between gap-3",
        )}
      >
        {!hideLabel && label ? (
          <Text nativeID={labelId} className="max-w-full grow basis-24 text-sm font-medium text-text">
            {label}
          </Text>
        ) : null}
        <View
          accessibilityRole="none"
          accessibilityLabel={label}
          className={cn("max-w-full flex-row items-center", roundedButtons ? "gap-3" : "gap-1")}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={decrementLabel}
            disabled={disabled || atMin}
            onPress={() => onChange(Math.max(min, value - 1))}
            className={cn(
              "items-center justify-center border bg-surface active:bg-surface-hover",
              roundedButtons ? "size-11 rounded-full border-line" : "rounded-control border-line-strong",
              !roundedButtons && (isSm ? "min-h-9 w-9" : "min-h-10 w-10"),
              (disabled || atMin) && "opacity-40",
            )}
          >
            <Text className={cn("text-text font-bold", isSm ? "text-base" : "text-lg")}>−</Text>
          </Pressable>
          <Text
            accessibilityLiveRegion="polite"
            className={cn(
              "shrink text-center font-semibold tabular-nums text-text",
              roundedButtons ? "min-w-4 text-sm" : isSm ? "min-w-8 text-sm" : "min-w-9 text-base",
            )}
          >
            {unit ? `${value} ${unit}` : String(value)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={incrementLabel}
            disabled={disabled || atMax}
            onPress={() => onChange(max === undefined ? value + 1 : Math.min(max, value + 1))}
            className={cn(
              "items-center justify-center border bg-surface active:bg-surface-hover",
              roundedButtons ? "size-11 rounded-full border-line" : "rounded-control border-line-strong",
              !roundedButtons && (isSm ? "min-h-9 w-9" : "min-h-10 w-10"),
              (disabled || atMax) && "opacity-40",
            )}
          >
            <Text className={cn("text-text font-bold", isSm ? "text-base" : "text-lg")}>+</Text>
          </Pressable>
        </View>
      </View>
      {hint ? <Text className="text-sm text-text-secondary">{hint}</Text> : null}
    </View>
  );
}

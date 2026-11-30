// Ported from frontend/apps/customer/features/booking/view/parts/counter-card.tsx
import { Text } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";

/** One number with − and + either side: the size of a crew, the days it works. */
export interface CounterCardProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  /** What the number counts, for the buttons' spoken labels: "workers", "days". */
  unit: string;
  disabled?: boolean;
}

export function CounterCard({
  label,
  value,
  onChange,
  min = 1,
  max,
  unit,
  disabled = false,
}: CounterCardProps) {
  const atMin = value <= min;
  const atMax = max !== undefined && value >= max;
  const fewerDisabled = disabled || atMin;
  const moreDisabled = disabled || atMax;

  return (
    <View className="rounded-[14px] border border-line bg-surface px-[13px] py-3">
      <Text className="text-xs font-semibold text-text-muted">{label}</Text>

      <View
        accessibilityLabel={label}
        className="mt-2 flex-row items-center justify-between gap-2"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Fewer ${unit}`}
          accessibilityState={{ disabled: fewerDisabled }}
          disabled={fewerDisabled}
          onPress={() => onChange(Math.max(min, value - 1))}
          className={`min-h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
            fewerDisabled ? "border-line" : "border-warm-300 active:bg-surface-hover"
          }`}
        >
          <Text
            className={`text-xl leading-none ${fewerDisabled ? "text-warm-400" : "text-text-secondary"}`}
          >
            −
          </Text>
        </Pressable>

        <Text
          accessibilityLiveRegion="polite"
          accessibilityLabel={`${value} ${unit}`}
          className="text-[26px] font-bold tracking-[-0.5px] tabular-nums text-text"
        >
          {value}
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More ${unit}`}
          accessibilityState={{ disabled: moreDisabled }}
          disabled={moreDisabled}
          onPress={() => onChange(max === undefined ? value + 1 : Math.min(max, value + 1))}
          className={`min-h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
            moreDisabled ? "border-line" : "border-navy-900 active:bg-navy-50"
          }`}
        >
          <Text
            className={`text-xl leading-none ${moreDisabled ? "text-warm-400" : "text-navy-900"}`}
          >
            +
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

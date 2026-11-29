// Ported from frontend/apps/customer/features/booking/view/parts/segmented.tsx
import { Text } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";

/** A short single choice drawn as one segmented track. */
export interface SegmentedOption {
  value: string;
  label: string;
}

export interface SegmentedProps {
  label: string;
  name: string;
  options: readonly SegmentedOption[];
  value: string | null;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function Segmented({ label, options, value, onChange, disabled = false }: SegmentedProps) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      className="flex-row gap-[5px] rounded-xl bg-warm-200 p-1"
    >
      {options.map((option) => {
        const checked = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            className={`h-10 flex-1 items-center justify-center rounded-[9px] px-1 ${
              checked ? "bg-surface shadow-sm" : "bg-transparent"
            } ${disabled ? "opacity-60" : ""}`}
          >
            <Text
              numberOfLines={1}
              className={`text-center text-[13px] ${
                checked ? "font-bold text-text" : "font-semibold text-warm-600"
              }`}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

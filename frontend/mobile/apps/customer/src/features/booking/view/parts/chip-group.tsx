// Ported from frontend/apps/customer/features/booking/view/parts/chip-group.tsx
import { Text } from "@vsolve/mobile-ui";
import { Pressable, View } from "react-native";

/** A short single choice as pill chips that wrap: navy when chosen, warm outline otherwise. */
export interface ChipOption {
  value: string;
  label: string;
}

export interface ChipGroupProps {
  label: string;
  name: string;
  options: readonly ChipOption[];
  value: string | null;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function ChipGroup({ label, options, value, onChange, disabled = false }: ChipGroupProps) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      className="flex-row flex-wrap gap-2"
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
            className={`min-h-10 flex-row items-center rounded-full border px-[15px] ${
              checked ? "border-navy-900 bg-navy-900" : "border-warm-300 bg-surface"
            } ${disabled ? "opacity-60" : ""}`}
          >
            <Text
              className={`text-[13px] font-semibold ${
                checked ? "text-text-inverse" : "text-text-secondary"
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

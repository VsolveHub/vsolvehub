import { COLOR_TOKENS, SegmentedTrack, Text, segmentStyles } from "@vsolve/mobile-ui";
import type { LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

/**
 * Two or three choices side by side, one selected: "I'm sending | I'm receiving", "Sender |
 * Receiver". An option may carry the preview's icon before its words.
 */
export function Toggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  onChange: (value: T) => void;
}) {
  return (
    <SegmentedTrack label={label}>
      {options.map((option) => {
        const selected = option.value === value;
        const Icon = option.icon;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            // The track's own padding: a 46-point target for a 38-point option.
            hitSlop={{ top: 4, bottom: 4 }}
            className={segmentStyles({ selected })}
          >
            <View className="flex-row items-center justify-center gap-1.5">
              {Icon ? <Icon size={16} color={selected ? COLOR_TOKENS.text : COLOR_TOKENS.textMuted} /> : null}
              <Text className={selected ? "shrink text-sm font-bold text-text" : "shrink text-sm font-medium text-text-muted"}>
                {option.label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </SegmentedTrack>
  );
}

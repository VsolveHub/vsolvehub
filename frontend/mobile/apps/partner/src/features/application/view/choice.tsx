// Ported from frontend/apps/partner/features/application/view/choice.tsx
import { Text } from "@vsolve/mobile-ui";
import { Pressable } from "react-native";

export function Choice({ label, selected, disabled, onPress }: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      className={selected ? "min-h-touch justify-center rounded-full border border-action bg-action px-4 py-2" : "min-h-touch justify-center rounded-full border border-line px-4 py-2"}>
      <Text className={selected ? "text-sm font-semibold text-action-text" : "text-sm font-semibold text-text"}>{label}</Text>
    </Pressable>
  );
}

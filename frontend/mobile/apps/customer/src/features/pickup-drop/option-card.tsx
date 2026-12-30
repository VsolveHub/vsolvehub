// The preview's chosen-one-of-several card: an icon disk, words and a radio mark.
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import type { LucideIcon } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { pickup } from "./styles";

export function OptionCard({
  icon: Icon,
  title,
  lines = [],
  chosen,
  disabled = false,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  lines?: readonly string[];
  chosen: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: chosen, disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        "min-h-touch-lg flex-row items-center gap-3 rounded-[20px] border p-3.5",
        chosen ? pickup.selectedCard : pickup.idleCard,
        disabled && "opacity-50",
      )}
    >
      <View className={cn("size-10 items-center justify-center rounded-full", chosen ? "bg-navy-700" : "bg-info-surface")}>
        <Icon size={20} strokeWidth={1.85} color={chosen ? COLOR_TOKENS.textInverse : COLOR_TOKENS.infoText} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-base font-bold text-text">{title}</Text>
        {lines.map((line) => (
          <Text key={line} className="mt-0.5 text-sm text-text-secondary">
            {line}
          </Text>
        ))}
      </View>
      <View className={cn("size-5 items-center justify-center rounded-full border-2", chosen ? "border-navy-700" : "border-line-strong")}>
        {chosen ? <View className="size-2.5 rounded-full bg-navy-700" /> : null}
      </View>
    </Pressable>
  );
}

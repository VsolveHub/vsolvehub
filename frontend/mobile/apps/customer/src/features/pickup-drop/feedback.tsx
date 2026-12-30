import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Star } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { pickup } from "./styles";

/** Stars given, lit in orange, as the preview's "Your rating" and its thank-you show them. */
export function RatedStars({ stars, size = 22 }: { stars: number; size?: number }) {
  return (
    <View accessibilityLabel={`${stars} out of 5 stars`} className="flex-row gap-1">
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          size={size}
          color={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
          fill={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
        />
      ))}
    </View>
  );
}

export function StarPicker({
  label, stars, describe, onChange, disabled,
}: {
  label: string;
  stars: number;
  describe: (value: number) => string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row flex-wrap justify-center gap-1">
      {[1, 2, 3, 4, 5].map((value) => (
        <Pressable
          key={value}
          accessibilityRole="radio"
          accessibilityState={{ checked: value === stars, disabled }}
          disabled={disabled}
          accessibilityLabel={describe(value)}
          onPress={() => onChange(value)}
          className="min-h-touch-lg min-w-touch-lg items-center justify-center rounded-xl active:bg-surface-hover"
        >
          <Star
            size={32}
            color={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
            fill={value <= stars ? COLOR_TOKENS.action : COLOR_TOKENS.line}
          />
        </Pressable>
      ))}
    </View>
  );
}

/** Each reason triggers the service's existing cancel handler. */
export function CancelReasons<Code extends string>({
  reasons, pending, onReason,
}: {
  reasons: readonly { code: Code; label: string }[];
  pending: boolean;
  onReason: (code: Code) => void;
}) {
  return (
    <View className="gap-2">
      {reasons.map(({ code, label }) => (
        <Pressable
          key={code}
          accessibilityRole="button"
          accessibilityState={{ disabled: pending }}
          disabled={pending}
          onPress={() => onReason(code)}
          className={cn(
            pickup.tile, "min-h-touch-lg items-center justify-center border border-danger-line bg-danger-surface px-4 py-3 active:opacity-70",
            pending && "opacity-50",
          )}
        >
          <Text className="text-center text-base font-bold text-danger-text">{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

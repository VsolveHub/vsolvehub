import { Pressable, Switch, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { cn } from "./cn";
import { Text } from "./text";
import { COLOR_TOKENS } from "./tokens";

export interface WhatsAppUpdatesSwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  /** The opt-in itself, naming WhatsApp and V Solve Hub ("Get booking updates on WhatsApp…"). */
  label: string;
  /** Where it can be changed later. */
  hint?: string;
  /** Inline checkout choice without the standalone card treatment. */
  variant?: "card" | "inline";
  disabled?: boolean;
  className?: string;
}

/**
 * The WhatsApp opt-in, worded the same wherever it is asked: sign-in, checkout and settings.
 *
 * WhatsApp's policy requires the person to have chosen, and to have been told it is WhatsApp and
 * who will message them, so the label carries both. The whole row toggles, not only the switch, so
 * a thumb that lands on the words still counts.
 */
export function WhatsAppUpdatesSwitch({
  value,
  onValueChange,
  label,
  hint,
  variant = "card",
  disabled = false,
  className,
}: WhatsAppUpdatesSwitchProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      className={cn(
        "flex-row items-center gap-3",
        variant === "card" && "rounded-2xl border border-line bg-surface px-3.5 py-3",
        variant === "inline" && "gap-2 rounded-none border-0 bg-transparent p-0",
        className,
      )}
    >
      {variant === "card" ? (
        <View className="size-9 shrink-0 items-center justify-center rounded-full bg-success-surface">
          <ChatBubble />
        </View>
      ) : null}
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-semibold text-navy-900">{label}</Text>
        {hint ? <Text className="mt-0.5 text-xs leading-relaxed text-text-muted">{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: COLOR_TOKENS.line, true: COLOR_TOKENS.success }}
        thumbColor={COLOR_TOKENS.white}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

/** A speech bubble in WhatsApp green: a message is what is being offered. */
function ChatBubble() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.success} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
    </Svg>
  );
}

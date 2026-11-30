import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { COLOR_TOKENS, Text, type ButtonProps } from "@vsolve/mobile-ui";
import Svg, { Circle, Path } from "react-native-svg";

export interface DetailRowProps {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: ButtonProps["variant"];
  isFirst?: boolean;
}

/**
 * One row of the checkout details card. Every row has the same small label above its value, so
 * the card reads as one list. A `primary` action is the step still to do (add an address, pick a
 * time) and is filled; an `outline` one changes something already chosen.
 */
export function DetailRow({
  icon,
  label,
  children,
  actionLabel,
  onAction,
  actionVariant = "outline",
  isFirst = false,
}: DetailRowProps) {
  const isPrimary = actionVariant === "primary";
  return (
    <View
      className={
        isFirst
          ? "flex-row items-start gap-3 px-4 py-4"
          : "flex-row items-start gap-3 border-t border-line/70 px-4 py-4"
      }
    >
      <View className="mt-0.5 shrink-0">{icon}</View>
      <View className="min-w-0 flex-1">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">{label}</Text>
        <View className="mt-1">{children}</View>
      </View>
      {actionLabel !== undefined && onAction !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onAction}
          className={
            isPrimary
              ? "min-h-9 shrink-0 self-center justify-center rounded-xl bg-action px-4 active:bg-action-active"
              : "min-h-9 shrink-0 self-center justify-center rounded-xl border border-line-strong bg-white px-4 active:bg-surface-sunken"
          }
        >
          <Text className={isPrimary ? "text-xs font-bold text-action-text" : "text-xs font-bold text-navy-900"}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function BoltIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.8}>
      <Path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" strokeLinejoin="round" />
    </Svg>
  );
}

export function PinIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.8}>
      <Path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" strokeLinejoin="round" />
      <Circle cx={12} cy={10} r={3} />
    </Svg>
  );
}

export function ClockIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.8}>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function PhoneIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.textMuted} strokeWidth={1.8}>
      <Path
        d="M6 3h3l2 5-2.5 1.5a12 12 0 0 0 5 5L15 12l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 4 5a2 2 0 0 1 2-2Z"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ChevronLeftIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={COLOR_TOKENS.text} strokeWidth={2}>
      <Path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

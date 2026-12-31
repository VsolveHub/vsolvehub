import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { cn } from "./cn";
import { Text } from "./text";
import { COLOR_TOKENS } from "./tokens";

export interface AppHeaderProps {
  title: string;
  titleClassName?: string;
  /** A short line under the title: a booking number, a count, a date. */
  subtitle?: string;
  /** A small label above the title. */
  eyebrow?: string;
  /** Shows the back control. The caller decides where back goes; this package owns no router. */
  onBack?: () => void;
  backLabel?: string;
  /** Up to two `HeaderAction`s on the right. */
  actions?: ReactNode;
  /** `navy` for the Partner app's focused screens (an offer, a job in progress). */
  tone?: "plain" | "navy";
  className?: string;
}

function BackChevron({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18l-6-6 6-6" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** A 48dp round button for the header: back, share, help. */
export function HeaderAction({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress?: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      className="min-h-touch-lg min-w-touch-lg items-center justify-center rounded-full active:bg-surface-sunken"
    >
      {children}
    </Pressable>
  );
}

/**
 * The one header for every screen: back always in the same place, a title that wraps instead of
 * being cut short, and room for up to two actions.
 */
export function AppHeader({
  title,
  titleClassName,
  subtitle,
  eyebrow,
  onBack,
  backLabel = "Back",
  actions,
  tone = "plain",
  className,
}: AppHeaderProps) {
  const navy = tone === "navy";
  return (
    <View
      className={cn(
        "min-h-14 flex-row items-center gap-1 px-2 py-1.5",
        navy ? "bg-navy-900" : "bg-canvas",
        className,
      )}
    >
      {onBack ? (
        <HeaderAction label={backLabel} onPress={onBack}>
          <BackChevron color={navy ? COLOR_TOKENS.textInverse : COLOR_TOKENS.text} />
        </HeaderAction>
      ) : (
        <View className="w-2" />
      )}
      <View className="min-w-0 flex-1 py-1">
        {eyebrow ? (
          <Text className={cn("text-xs font-medium uppercase tracking-wide", navy ? "text-navy-200" : "text-text-muted")}>
            {eyebrow}
          </Text>
        ) : null}
        <Text
          accessibilityRole="header"
          className={cn("text-lg font-semibold leading-snug", navy ? "text-text-inverse" : "text-text", titleClassName)}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text className={cn("text-sm", navy ? "text-navy-100" : "text-text-secondary")}>{subtitle}</Text>
        ) : null}
      </View>
      {actions ? <View className="flex-row items-center">{actions}</View> : null}
    </View>
  );
}

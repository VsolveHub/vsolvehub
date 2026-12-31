import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cn } from "./cn";
import { Text } from "./text";

// Allow for a two-button row and a useful scroll area. When text grows or
// landscape reduces usable height, render the actions inside the scroll view.
export function actionBarLayout(width: number, height: number, fontScale: number) {
  const scale = Math.max(1, fontScale);
  return { stack: width / scale < 340, sticky: height / scale >= 480 };
}

export function useActionBarLayout() {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return actionBarLayout(width - insets.left - insets.right, height - insets.top - insets.bottom, fontScale);
}

export interface ActionBarProps {
  /** A small label over the amount: "Amount to pay". */
  label?: string;
  amount?: ReactNode;
  /** The screen's one main action, usually a `Button size="lg" block`. */
  children: ReactNode;
  /** One short line under the action: "You pay only after the visit". */
  caption?: ReactNode;
  /** A line above everything, for what just happened: "That payment did not go through". */
  notice?: ReactNode;
  className?: string;
}

/**
 * The bar pinned to the bottom of a `Screen` (its `footer`), clear of the home indicator. With an
 * amount, the amount and the action share the row and the action takes the rest of the width; on
 * a narrow phone with large text the action moves under the amount instead of squeezing it.
 */
export function ActionBar({ label, amount, children, caption, notice, className }: ActionBarProps) {
  const insets = useSafeAreaInsets();
  const hasAmount = label !== undefined || amount !== undefined;
  return (
    <View
      className={cn("border-t border-line bg-surface px-4 pt-3", className)}
      style={{ paddingBottom: Math.max(12, insets.bottom) }}
    >
      {notice ? <View className="mb-2">{notice}</View> : null}
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-2.5">
        {hasAmount ? (
          <View className="min-w-0 shrink">
            {label !== undefined ? (
              <Text className="text-xs font-semibold text-text-secondary">{label}</Text>
            ) : null}
            {amount !== undefined ? (
              <Text accessibilityLiveRegion="polite" className="text-2xl font-semibold tabular-nums text-text">
                {amount}
              </Text>
            ) : null}
          </View>
        ) : null}
        <View className={hasAmount ? "min-w-[50%] grow" : "w-full"}>{children}</View>
      </View>
      {caption !== undefined ? (
        <Text className="mt-2 text-center text-xs font-medium text-text-muted">{caption}</Text>
      ) : null}
    </View>
  );
}

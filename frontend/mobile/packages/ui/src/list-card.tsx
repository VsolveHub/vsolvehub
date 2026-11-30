import type { ReactNode } from "react";
import { Pressable, View, type PressableProps } from "react-native";

import { cn } from "./cn";
import { Text } from "./text";
import { useCompactLayout } from "./use-compact-layout";

export interface ListCardProps extends Omit<PressableProps, "children" | "style"> {
  title: string;
  /** Badges. They get their own line above the title and wrap, so they never squeeze it. */
  status?: ReactNode;
  /** The photo or icon, inside a `ListCardMedia` so it shrinks on narrow phones. */
  media?: ReactNode;
  /** The line under the title. It wraps; nothing is cut short. */
  detail?: ReactNode;
  /** A price or a count, beside the detail. */
  amount?: ReactNode;
  /** Anything under the card's text: actions, a progress bar. */
  footer?: ReactNode;
  className?: string;
}

/** The photo box of a `ListCard`: 112×76, or 84×64 on a narrow phone or with large text. */
export function ListCardMedia({ children, className }: { children: ReactNode; className?: string }) {
  const compact = useCompactLayout();
  return (
    <View
      className={cn(
        compact ? "h-16 w-[5.25rem]" : "h-[4.75rem] w-[7rem]",
        "shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-surface-sunken",
        className,
      )}
    >
      {children}
    </View>
  );
}

/**
 * One row of a list (a booking, an offer, a listing): photo, then status, the full title, and the
 * detail with its price. Use it inside expo-router's `<Link asChild>` or give it `onPress`.
 */
export function ListCard({ title, status, media, detail, amount, footer, className, ...pressable }: ListCardProps) {
  const detailNode =
    typeof detail === "string" ? (
      <Text className="min-w-0 flex-1 text-sm text-text-secondary">{detail}</Text>
    ) : detail ? (
      <View className="min-w-0 flex-1">{detail}</View>
    ) : (
      <View className="flex-1" />
    );
  return (
    <Pressable
      className={cn("rounded-2xl border border-line bg-surface p-3.5 active:bg-surface-sunken", className)}
      {...pressable}
    >
      <View className="flex-row items-start gap-3">
        {media}
        <View className="min-w-0 flex-1 gap-1.5">
          {status ? <View className="flex-row flex-wrap items-center gap-1.5">{status}</View> : null}
          <Text className="text-base font-extrabold leading-snug text-text">{title}</Text>
          {detail || amount ? (
            <View className="flex-row items-start gap-2">
              {detailNode}
              {amount ? <View className="shrink-0">{amount}</View> : null}
            </View>
          ) : null}
        </View>
      </View>
      {footer ? <View className="mt-3">{footer}</View> : null}
    </Pressable>
  );
}

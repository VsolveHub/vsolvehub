import { COLOR_TOKENS, ErrorState, Skeleton, Text, cn, type ErrorStateProps } from "@vsolve/mobile-ui";
import { ChevronRight, CircleAlert, Info, WifiOff, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { IconDisk } from "./rows";
import { pickup } from "./styles";
import { Panel } from "./surfaces";

const NOTE_LOOK = {
  info: { surface: "bg-info-surface", text: "text-info-text", icon: COLOR_TOKENS.infoText },
  warning: { surface: "bg-warning-surface", text: "text-warning-text", icon: COLOR_TOKENS.warningText },
  danger: { surface: "bg-danger-surface", text: "text-danger-text", icon: COLOR_TOKENS.dangerText },
};

export function Note({
  tone = "info",
  icon,
  onPress,
  children,
}: {
  tone?: "info" | "warning" | "danger";
  icon?: LucideIcon;
  /** Opens more about it. The whole note is the button, not only its icon. */
  onPress?: () => void;
  children: ReactNode;
}) {
  const look = NOTE_LOOK[tone];
  const Icon = icon ?? (tone === "info" ? Info : CircleAlert);
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        className={cn("min-h-12 flex-row items-center gap-2.5 p-3.5 active:opacity-80", pickup.tile, look.surface)}
      >
        <Icon size={20} strokeWidth={1.85} color={look.icon} />
        <Text className={cn("min-w-0 flex-1 text-sm", look.text)}>{children}</Text>
        <ChevronRight size={20} strokeWidth={1.85} color={look.icon} />
      </Pressable>
    );
  }
  return (
    <View
      accessibilityLiveRegion="polite"
      className={cn("flex-row items-start gap-2.5 p-3.5", pickup.tile, look.surface)}
    >
      <Icon size={20} strokeWidth={1.85} color={look.icon} />
      <Text className={cn("min-w-0 flex-1 text-sm", look.text)}>{children}</Text>
    </View>
  );
}

export function Problem({ children }: { children: string | null | undefined }) {
  if (!children) return null;
  return (
    <Text accessibilityRole="alert" className="text-center text-sm text-danger-text">
      {children}
    </Text>
  );
}

export type Tone = "good" | "info" | "warn" | "bad";

const RESULT: Record<Tone, { disc: string; color: string }> = {
  good: { disc: "bg-success-surface", color: COLOR_TOKENS.successText },
  info: { disc: "bg-info-surface", color: COLOR_TOKENS.infoText },
  warn: { disc: "bg-warning-surface", color: COLOR_TOKENS.warningText },
  bad: { disc: "bg-danger-surface", color: COLOR_TOKENS.dangerText },
};

/** The medal over an outcome: a pale disc on a white ring, the same in every service. */
export function ResultDisc({ icon: Icon, tone = "good" }: { icon: LucideIcon; tone?: Tone }) {
  return (
    <View className="size-24 items-center justify-center rounded-full bg-surface">
      <View className={cn("size-[70px] items-center justify-center rounded-full", RESULT[tone].disc)}>
        <Icon size={32} strokeWidth={1.85} color={RESULT[tone].color} />
      </View>
    </View>
  );
}

/** What happened, large, at the top of a page. */
export function Result({ icon, tone = "good", title, detail }: { icon: LucideIcon; tone?: Tone; title: string; detail?: string }) {
  return (
    <View className="items-center gap-4 pt-1">
      <ResultDisc icon={icon} tone={tone} />
      <View className="items-center">
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          textBreakStrategy="balanced"
          className="text-center text-2xl font-extrabold text-text"
        >
          {title}
        </Text>
        {detail ? (
          <Text className="mt-1 max-w-[340px] text-center text-base text-text-secondary">{detail}</Text>
        ) : null}
      </View>
    </View>
  );
}

const TAG: Record<Tone | "plain" | "women", { surface: string; text: string; color: string }> = {
  good: { surface: "bg-success-surface", text: "text-success-text", color: COLOR_TOKENS.successText },
  info: { surface: "bg-info-surface", text: "text-info-text", color: COLOR_TOKENS.infoText },
  warn: { surface: "bg-warning-surface", text: "text-warning-text", color: COLOR_TOKENS.warningText },
  bad: { surface: "bg-danger-surface", text: "text-danger-text", color: COLOR_TOKENS.dangerText },
  plain: { surface: "bg-surface-sunken", text: "text-text-secondary", color: COLOR_TOKENS.textSecondary },
  women: { surface: "bg-action-surface", text: "text-action-strong", color: COLOR_TOKENS.actionStrong },
};

export function Tag({
  tone = "info",
  icon: Icon,
  label,
  square = false,
}: {
  tone?: keyof typeof TAG;
  icon?: LucideIcon;
  label: string;
  /** Outstation's tags: soft corners in place of a pill. */
  square?: boolean;
}) {
  const look = TAG[tone];
  return (
    <View className={cn("shrink flex-row items-center gap-1.5 self-start px-2.5", square ? "rounded-lg py-1.5" : "rounded-full py-1", look.surface)}>
      {Icon ? <Icon size={14} strokeWidth={2} color={look.color} /> : null}
      <Text className={cn("shrink text-xs font-bold", look.text)}>{label}</Text>
    </View>
  );
}

/** Icon, title and what to do about it, where a list would be. */
export function Empty({ icon, title, detail, action }: { icon: LucideIcon; title: string; detail?: string; action?: ReactNode }) {
  return (
    <Panel className="items-center gap-3 py-8">
      <IconDisk icon={icon} />
      <View className="items-center gap-1">
        <Text className="text-center text-lg font-bold text-text">{title}</Text>
        {detail ? <Text className="text-center text-sm text-text-secondary">{detail}</Text> : null}
      </View>
      {action}
    </Panel>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <View accessibilityLabel={label} accessibilityState={{ busy: true }} className="gap-4">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className={cn("h-40 w-full", pickup.roundedCard)} />
      <Skeleton className={cn("h-28 w-full", pickup.roundedCard)} />
    </View>
  );
}

/** Callers supply the existing message and retry behaviour, even when offline. */
export function ProblemState({ offline, className, ...props }: ErrorStateProps & { offline?: boolean }) {
  return (
    <ErrorState
      severity={offline ? "warning" : "error"}
      icon={offline ? <WifiOff size={20} color={COLOR_TOKENS.warningText} /> : undefined}
      {...props}
      className={cn(pickup.roundedCard, className)}
    />
  );
}

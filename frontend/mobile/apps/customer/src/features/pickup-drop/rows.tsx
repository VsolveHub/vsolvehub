import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, View } from "react-native";

import { BottomSheet, Panel, Rule } from "./surfaces";
import { pickup } from "./styles";

export function Title({ children, detail }: { children: string; detail?: string }) {
  return (
    <View className="gap-1">
      <Text accessibilityRole="header" className="text-2xl font-extrabold text-text">
        {children}
      </Text>
      {detail ? <Text className="text-sm text-text-secondary">{detail}</Text> : null}
    </View>
  );
}

/** Two ends of one line: a title and what stands against it. */
export function Between({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn("flex-row flex-wrap items-center justify-between gap-3", className)}>{children}</View>;
}

export const Small = ({ children }: { children: ReactNode }) => (
  <Text className={pickup.meta}>{children}</Text>
);

export function IconDisk({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <View className="size-10 shrink-0 items-center justify-center rounded-full bg-info-surface">
      <Icon size={20} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />
    </View>
  );
}

/** An icon, a title and a line under it; a button when it opens something. */
export function Row({
  icon,
  title,
  detail,
  end,
  onPress,
  disabled = false,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  end?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const body = (
    <>
      <IconDisk icon={icon} />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-bold text-text">{title}</Text>
        {detail ? <Text className="mt-0.5 text-sm text-text-secondary">{detail}</Text> : null}
      </View>
      {end}
    </>
  );
  const look = "min-h-touch-lg flex-row items-center gap-3";
  if (!onPress) return <View className={look}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(look, "active:opacity-70", disabled && "opacity-50")}
    >
      {body}
    </Pressable>
  );
}

export function LinkButton({
  label,
  icon: Icon,
  onPress,
  className,
  danger = false,
}: {
  label: string;
  icon?: LucideIcon;
  onPress: () => void;
  className?: string;
  /** For giving something up: a cancellation. */
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={cn("min-h-touch min-w-touch flex-row items-center justify-center gap-1.5 px-2 active:opacity-70", className)}
    >
      {Icon ? <Icon size={18} strokeWidth={1.85} color={danger ? COLOR_TOKENS.dangerText : COLOR_TOKENS.textLink} /> : null}
      <Text className={cn("shrink text-center text-sm font-bold", danger ? "text-danger-text" : "text-text-link")}>{label}</Text>
    </Pressable>
  );
}

/** Rows in one card, with a line between them. */
export function Rows({ children }: { children: ReactNode[] }) {
  const shown = children.filter(Boolean);
  if (shown.length === 0) return null;
  return (
    <Panel>
      {shown.map((child, at) => (
        <View key={at} className="gap-3">
          {at > 0 ? <Rule /> : null}
          {child}
        </View>
      ))}
    </Panel>
  );
}

export const Arrow = () => <ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />;

/** Support options and destinations are supplied by each service. */
export function HelpSheet({ children, ...props }: ComponentProps<typeof BottomSheet>) {
  return (
    <BottomSheet {...props}>
      <View className="gap-3 pb-3">{children}</View>
    </BottomSheet>
  );
}

export function ContactButton({
  label, icon: Icon, onPress, outline = false,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  /** White with a hairline edge, as Outstation draws it. */
  outline?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={cn(pickup.touch, pickup.tile, "grow flex-row items-center justify-center gap-2 px-3 py-2 active:opacity-80", outline ? "basis-24 border border-line bg-surface" : "basis-28 bg-info-surface")}
    >
      <Icon size={18} color={COLOR_TOKENS.textLink} />
      <Text className="shrink text-center text-sm font-bold text-text-link">{label}</Text>
    </Pressable>
  );
}

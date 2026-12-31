import {
  ActionBar, Button, Card, COLOR_TOKENS, HeaderAction, Sheet, Text, cn,
  type ButtonProps, type CardProps,
} from "@vsolve/mobile-ui";
import { ArrowLeft, type LucideIcon } from "lucide-react-native";
import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { pickup } from "./styles";

export function HeaderButton({
  label, icon: Icon, onPress, danger = false,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <HeaderAction label={label} onPress={onPress}>
      <View className={cn("size-10 items-center justify-center rounded-full", danger && "bg-danger-surface", Icon === ArrowLeft && "bg-surface-sunken")}>
        <Icon size={21} strokeWidth={1.9} color={danger ? COLOR_TOKENS.dangerText : COLOR_TOKENS.text} />
      </View>
    </HeaderAction>
  );
}

/** The caller owns navigation and the exact actions, including when they are available. */
export function Header({
  title, actions, onBack, backLabel = "Back", inset = true, left,
}: {
  title: ReactNode;
  actions?: ReactNode;
  /** In place of the back button. */
  left?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  inset?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: inset ? insets.top : 0 }} className="border-b border-line bg-surface">
      <View className="min-h-14 flex-row items-center gap-1 px-2 py-1">
        {left ?? (onBack ? <HeaderButton label={backLabel} icon={ArrowLeft} onPress={onBack} /> : null)}
        <View className="min-w-0 flex-1">
          {typeof title === "string" ? <Text accessibilityRole="header" className={pickup.heading}>{title}</Text> : title}
        </View>
        {actions}
      </View>
    </View>
  );
}

export function BottomBar({ children, links }: { children: ReactNode; links?: ReactNode }) {
  return (
    <ActionBar>
      <View className="w-full max-w-3xl gap-1 self-center">
        {links}
        {children}
      </View>
    </ActionBar>
  );
}

export function MainButton({ destructive, className, ...props }: Omit<ButtonProps, "variant" | "size" | "labelSize"> & { destructive?: boolean }) {
  return (
    <Button {...props} block variant={destructive ? "danger" : "primary"} size="xl" labelSize="lg" className={cn(pickup.action, className)} />
  );
}

export function BottomSheet({ className, ...props }: ComponentProps<typeof Sheet>) {
  return <Sheet {...props} className={cn(props.side !== "end" && pickup.sheet, className)} />;
}

export function Panel({ className, style, padding = "md", ...props }: CardProps) {
  return (
    <Card
      {...props}
      padding={padding}
      style={[{ borderRadius: pickup.cardRadius }, style]}
      className={cn("gap-3 shadow-sm", className)}
    />
  );
}

export function Rule() {
  return <View className="h-px bg-line" />;
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" className={pickup.heading}>{children}</Text>;
}

export function BookingCard({ status, children, actions }: { status?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <Panel>
      {status}
      {children}
      {actions ? <View className="flex-row flex-wrap items-center gap-2 border-t border-line pt-2">{actions}</View> : null}
    </Panel>
  );
}

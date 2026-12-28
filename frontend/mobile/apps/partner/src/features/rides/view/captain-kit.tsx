// The approved captain preview's building blocks (Partner-Captain-Premium-V3.html): its panels,
// notes, tags, icon discs, section labels, error lines, pickup and drop, rows, switch and step bar.
// Every captain screen is built from these, so the screens look like one set.
import { COLOR_TOKENS, PALETTE, Text, cn, useT } from "@vsolve/mobile-ui";
import { ChevronRight, CircleAlert, CircleCheck, Info, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View, type PressableProps } from "react-native";

import { LineClamp } from "./line-clamp";

export type Tone = "info" | "warning" | "negative" | "positive" | "muted";

const TONE_SURFACE: Record<Tone, string> = {
  info: "bg-info-surface border-info-line",
  warning: "bg-action-surface border-action-line",
  negative: "bg-danger-surface border-danger-line",
  positive: "bg-success-surface border-success-line",
  muted: "bg-surface-sunken border-line",
};
const TONE_TEXT: Record<Tone, string> = {
  info: "text-info-text",
  warning: "text-signal-700",
  negative: "text-danger-text",
  positive: "text-success-text",
  muted: "text-text-secondary",
};
export const TONE_COLOUR: Record<Tone, string> = {
  info: COLOR_TOKENS.infoText,
  warning: PALETTE.signal[700],
  negative: COLOR_TOKENS.dangerText,
  positive: COLOR_TOKENS.successText,
  muted: COLOR_TOKENS.textSecondary,
};

/** A white card on the canvas: the preview's `.panel`. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn("rounded-3xl border border-line bg-surface p-4 shadow-sm", className)}>{children}</View>;
}

/** The navy card (Today's money, the current job): the preview's `.panel.night`. */
export function NightPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn("overflow-hidden rounded-3xl bg-navy-900 p-4 shadow-md", className)}>{children}</View>;
}

/** A panel whose rows are split by hairlines: the preview's `.panel.grouped`. */
export function GroupedPanel({ children }: { children: ReactNode }) {
  return <View className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">{children}</View>;
}

/** An uppercase label over a group: the preview's `.seclabel`. */
export function SectionLabel({ children, end }: { children: string; end?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-2 px-1">
      <Text className="text-xs font-extrabold uppercase tracking-widest text-warm-500">{children}</Text>
      {end}
    </View>
  );
}

/** A section title on a page: the preview's `h3`. */
export function SectionTitle({ children }: { children: string }) {
  return <Text className="mt-1 text-base font-extrabold text-text">{children}</Text>;
}

/** A small pill: the preview's `.tag`. */
export function Tag({ label, tone = "info", icon: Icon }: { label: string; tone?: Tone; icon?: LucideIcon }) {
  return (
    <View className={cn("flex-row items-center gap-1 self-start rounded-full px-2.5 py-1", TONE_SURFACE[tone].split(" ")[0])}>
      {Icon ? <Icon size={13} strokeWidth={2.4} color={TONE_COLOUR[tone]} /> : null}
      <Text className={cn("text-xs font-bold", TONE_TEXT[tone])}>{label}</Text>
    </View>
  );
}

/** An icon in a round tinted disc: the preview's `.disk`. */
export function Disk({
  icon: Icon,
  tone = "info",
  size = "md",
}: {
  icon: LucideIcon;
  tone?: Tone;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const box = { sm: "h-9 w-9", md: "h-11 w-11", lg: "h-16 w-16", xl: "h-24 w-24" }[size];
  const glyph = { sm: 18, md: 21, lg: 30, xl: 44 }[size];
  return (
    <View className={cn("items-center justify-center rounded-full", box, TONE_SURFACE[tone].split(" ")[0])}>
      <Icon size={glyph} strokeWidth={2} color={TONE_COLOUR[tone]} />
    </View>
  );
}

/**
 * A message box with its icon, a bold first line when given, and one action underneath: the
 * preview's `.note`.
 */
export function Note({
  tone = "info",
  title,
  children,
  action,
  onAction,
  icon,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  action?: string;
  onAction?: () => void;
  icon?: LucideIcon;
}) {
  const Icon = icon ?? (tone === "positive" ? CircleCheck : tone === "negative" ? CircleAlert : Info);
  return (
    <View
      accessibilityRole={tone === "negative" ? "alert" : undefined}
      // Read as one message; an action inside stays its own button.
      accessible={tone === "negative" && !action}
      className={cn("flex-row items-start gap-2.5 rounded-2xl border p-3.5", TONE_SURFACE[tone])}
    >
      <View className="pt-0.5">
        <Icon size={18} strokeWidth={2.1} color={TONE_COLOUR[tone]} />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        {title ? <Text className={cn("text-sm font-extrabold", TONE_TEXT[tone])}>{title}</Text> : null}
        {typeof children === "string" ? <Text className={cn("text-sm", TONE_TEXT[tone])}>{children}</Text> : children}
        {action && onAction ? (
          <Pressable accessibilityRole="button" onPress={onAction} className="min-h-touch justify-center self-start">
            <Text className={cn("text-sm font-bold underline", TONE_TEXT[tone])}>{action}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The server's reason a step did not go through, under the control that failed: the preview's `.formerror`. */
export function FailLine({ children }: { children: string }) {
  return (
    <View accessible accessibilityRole="alert" className="flex-row items-start gap-2 rounded-xl border border-danger-line bg-danger-surface px-3 py-2.5">
      <View className="pt-0.5">
        <CircleAlert size={16} strokeWidth={2.2} color={COLOR_TOKENS.dangerText} />
      </View>
      <Text className="min-w-0 flex-1 text-sm font-semibold text-danger-text">{children}</Text>
    </View>
  );
}

/**
 * Pickup and drop, one line each, the pickup's green ring joined to the drop's orange square: the
 * preview's `.places`. `bare` drops the box (inside a list row); `night` is for the navy job card.
 */
export function Places({
  pickup,
  drop,
  dropLabel,
  pickupNote,
  dropNote,
  bare = false,
  night = false,
  labels = true,
  lines = 1,
}: {
  pickup: string;
  drop: string;
  dropLabel?: string;
  pickupNote?: string;
  dropNote?: string;
  bare?: boolean;
  night?: boolean;
  labels?: boolean;
  /** Two lines on a details page; one everywhere else (DECISIONS.md V25). */
  lines?: 1 | 2;
}) {
  const t = useT();
  const rows = [
    { label: t("rides.places.pickup"), text: pickup, note: pickupNote, end: false },
    { label: dropLabel ?? t("rides.places.drop"), text: drop, note: dropNote, end: true },
  ];
  return (
    <View
      className={cn(
        !bare && "rounded-2xl border px-4 py-3.5",
        !bare && (night ? "border-transparent bg-navy-800" : "border-line bg-canvas"),
      )}
    >
      {rows.map((row, index) => (
        <View key={row.label} className={cn("flex-row gap-3", index > 0 && "mt-3")}>
          <View className="w-3.5 items-center pt-1">
            <View
              className={cn(
                "h-3.5 w-3.5 border-[3px]",
                row.end ? "rounded-sm border-action bg-action" : "rounded-full border-success bg-surface",
              )}
            />
            {index === 0 ? <View className={cn("mt-1 w-px flex-1", night ? "bg-navy-500" : "bg-warm-300")} /> : null}
          </View>
          <View className="min-w-0 flex-1">
            {labels ? (
              <Text className={cn("text-xs font-semibold", night ? "text-navy-100" : "text-text-muted")}>{row.label}</Text>
            ) : null}
            <LineClamp
              lines={lines}
              className={cn("text-sm font-bold", night ? "text-white" : "text-text")}
              accessibilityLabel={`${row.label}: ${row.text}`}>
              {row.text}
            </LineClamp>
            {row.note ? <Text className={cn("text-xs", night ? "text-navy-100" : "text-text-muted")}>{row.note}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A tappable list row with a leading picture, a title, a line under it and a chevron: the preview's `.item`. */
export function Row({
  lead,
  title,
  subtitle,
  end,
  onPress,
  last = false,
  accessibilityLabel,
  accessibilityRole = "button",
}: {
  lead: ReactNode;
  title: string;
  subtitle?: ReactNode;
  end?: ReactNode;
  onPress?: () => void;
  last?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: PressableProps["accessibilityRole"];
}) {
  const body = (
    <>
      {lead}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-base font-bold text-text">{title}</Text>
        {typeof subtitle === "string" ? <Text className="text-sm text-text-muted">{subtitle}</Text> : subtitle}
      </View>
      {end ?? (onPress ? <ChevronRight size={20} color={COLOR_TOKENS.textMuted} /> : null)}
    </>
  );
  const className = cn("min-h-[68px] flex-row items-center gap-3 px-4 py-3", !last && "border-b border-line");
  if (!onPress) return <View className={className}>{body}</View>;
  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className={cn(className, "active:bg-canvas")}
    >
      {body}
    </Pressable>
  );
}

/** The preview's switch: navy when on. The row around it carries the role and the state. */
export function SwitchMark({ on }: { on: boolean }) {
  return (
    <View className={cn("h-7 w-12 justify-center rounded-full px-1", on ? "bg-navy-700" : "bg-warm-400")}>
      <View className={cn("h-5 w-5 rounded-full bg-white shadow-sm", on && "self-end")} />
    </View>
  );
}

/** The trip's progress: one bar per step, done in navy, the current one in orange. */
export function StepBar({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <View
      accessible
      className="flex-row gap-1.5 bg-surface px-4 pb-3 pt-1"
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: steps.length, now: current + 1, text: steps[current] }}
    >
      {steps.map((label, index) => (
        <View key={label} className="flex-1 gap-1.5" accessibilityState={{ selected: index === current }}>
          <View
            className={cn(
              "h-1 rounded-full",
              index < current ? "bg-navy-700" : index === current ? "bg-action" : "bg-surface-sunken",
            )}
          />
          <Text
            className={cn(
              "text-center text-xs font-bold",
              index < current ? "text-navy-700" : index === current ? "font-extrabold text-text" : "text-warm-500",
            )}
          >
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** "Bike", "Cab", "Tempo Traveller", in the captain's language; the server's code if it is new to us. */
export function vehicleLabel(t: (key: string) => string, type: string): string {
  const key = `rides.vehicleType.${type}`;
  const label = t(key);
  return label === key ? type : label;
}

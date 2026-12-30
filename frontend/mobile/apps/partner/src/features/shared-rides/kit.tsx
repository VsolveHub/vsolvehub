// The pieces the car owner's screens are made of: the customer's Outstation kit (approved V3 previews),
// kept alike so both sides of one trip look the same.
import { COLOR_TOKENS, ErrorState, Field, PALETTE, Sheet, Skeleton, Spinner, Text, cn, type ErrorScroll, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter, type Href } from "expo-router";
import {
  ArrowLeft, BadgeCheck, CarFront, Check, ChevronRight, Circle, CircleAlert, CircleCheck, CircleDot, Flag, Headset,
  House, Inbox, Info, Minus, Plus, ShieldAlert, Star, Timer, UserRound, Wallet, type LucideIcon,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle as Ring, Line as Stroke } from "react-native-svg";

import { LineClamp } from "@/features/rides/view/line-clamp";
import { openSupportCall, openSupportWhatsApp } from "@/features/support/contact";

import { countdownText, plateText, type Person } from "./model";
import { OWNER } from "./routes";

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn("gap-3 rounded-[18px] border border-line bg-surface p-4", className)}>{children}</View>;
}

export function Rule() {
  return <View className="h-px bg-line" />;
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" className="text-lg font-extrabold leading-6 tracking-[-0.6px] text-text">
      {children}
    </Text>
  );
}

/** A name in bold with a small line under it, as most rows have. `large` in a list of links. */
export function Pair({ title, detail, large = false }: { title: string; detail?: string | null; large?: boolean }) {
  return (
    <View className="min-w-0 flex-1">
      <Text className={cn("font-extrabold tracking-[-0.4px] text-text", large ? "text-base leading-5" : "text-sm")}>{title}</Text>
      {detail ? <Small>{detail}</Small> : null}
    </View>
  );
}

const NOTE_LOOK = {
  info: { surface: "bg-info-surface", text: "text-info-text", icon: COLOR_TOKENS.infoText },
  warning: { surface: "bg-warning-surface", text: "text-warning-text", icon: COLOR_TOKENS.warningText },
  danger: { surface: "bg-danger-surface", text: "text-danger-text", icon: COLOR_TOKENS.dangerText },
  good: { surface: "bg-success-surface", text: "text-success-text", icon: COLOR_TOKENS.successText },
};

export function Note({
  tone = "info",
  icon,
  children,
}: {
  tone?: "info" | "warning" | "danger" | "good";
  icon?: LucideIcon;
  children: ReactNode;
}) {
  const look = NOTE_LOOK[tone];
  const Icon = icon ?? (tone === "info" ? Info : tone === "good" ? CircleCheck : CircleAlert);
  return (
    <View
      accessibilityLiveRegion="polite"
      className={cn("flex-row items-start gap-2.5 rounded-[14px] p-[13px]", look.surface)}
    >
      <Icon size={21} strokeWidth={1.85} color={look.icon} />
      <Text className={cn("min-w-0 flex-1 text-sm", look.text)}>{children}</Text>
    </View>
  );
}

/** Short answers in a row. `chosen` is null when none is. */
export function Chips<Value extends string>({
  label,
  options,
  chosen,
  onChoose,
  equal = false,
  round = false,
}: {
  label: string;
  options: readonly { value: Value; label: string }[];
  chosen: Value | null;
  onChoose: (value: Value) => void;
  equal?: boolean;
  round?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className={cn("flex-row gap-1.5", !equal && "flex-wrap")}>
      {options.map((option) => {
        const on = option.value === chosen;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChoose(option.value)}
            className={cn(
              "min-h-touch min-w-touch items-center justify-center border py-2",
              equal ? "flex-1 px-1" : "px-3.5",
              round ? "rounded-full" : "rounded-xl",
              on ? "border-navy-700 bg-navy-700" : "border-line bg-surface active:bg-surface-hover",
            )}
          >
            <Text className={cn("text-center text-sm font-bold", on ? "text-text-inverse" : "text-text")}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const DISK = {
  info: { surface: "bg-info-surface", color: COLOR_TOKENS.infoText },
  warn: { surface: "bg-warning-surface", color: COLOR_TOKENS.warningText },
  bad: { surface: "bg-danger-surface", color: COLOR_TOKENS.dangerText },
};

export function IconDisk({ icon: Icon, tone = "info" }: { icon: LucideIcon; tone?: keyof typeof DISK }) {
  return (
    <View className={cn("size-10 shrink-0 items-center justify-center rounded-full", DISK[tone].surface)}>
      <Icon size={21} strokeWidth={1.85} color={DISK[tone].color} />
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
  tone,
}: {
  tone?: "info" | "warn" | "bad";
  icon: LucideIcon;
  title: string;
  detail?: string;
  end?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const body = (
    <>
      <IconDisk icon={icon} tone={tone} />
      <Pair large title={title} detail={detail} />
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
      className={cn("min-h-touch flex-row items-center justify-center gap-1.5 px-2 active:opacity-70", className)}
    >
      {Icon ? <Icon size={20} strokeWidth={1.85} color={danger ? COLOR_TOKENS.dangerText : COLOR_TOKENS.textLink} /> : null}
      <Text className={cn("text-sm font-bold", danger ? "text-danger-text" : "text-text-link")}>{label}</Text>
    </Pressable>
  );
}

// Buttons and fields -------------------------------------------------------------------------------

interface ActionProps {
  label: string;
  icon?: LucideIcon;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}

/** The main button of a page or a card. Red for giving something up, or for SOS. */
export function Action({ label, icon: Icon, onPress, busy = false, disabled = false, danger = false }: ActionProps & { danger?: boolean }) {
  const off = busy || disabled;
  const ink = off ? PALETTE.warm[600] : danger ? PALETTE.warm[0] : COLOR_TOKENS.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      className={cn(
        "min-h-[52px] w-full flex-row items-center justify-center gap-2.5 rounded-[14px] px-3.5 py-2.5",
        off ? "bg-warm-200" : danger ? "bg-danger-text active:opacity-90" : "bg-action active:bg-action-active",
      )}
    >
      {busy ? <Spinner /> : Icon ? <Icon size={20} strokeWidth={2} color={ink} /> : null}
      <Text
        className={cn(
          "shrink text-center text-base font-extrabold tracking-[-0.3px]",
          off ? "text-warm-600" : danger ? "text-text-inverse" : "text-action-text",
        )}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** The quieter button: white, with a navy label. `grow` shares a row with others. */
export function Outline({ label, icon: Icon, onPress, busy = false, disabled = false, grow = false }: ActionProps & { grow?: boolean }) {
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      className={cn(
        "min-h-touch flex-row items-center justify-center gap-1.5 rounded-[14px] border border-line bg-surface px-2 py-2 active:bg-surface-hover",
        grow && "flex-1",
        off && "opacity-50",
      )}
    >
      {busy ? <Spinner /> : Icon ? <Icon size={19} strokeWidth={1.85} color={COLOR_TOKENS.textLink} /> : null}
      <Text className="shrink text-center text-sm font-bold text-text-link">{label}</Text>
    </Pressable>
  );
}

/** The look of every text box here, and of the drop-downs beside them. */
export const INPUT = "min-h-touch-lg rounded-xl border border-warm-300 bg-surface px-3 text-sm font-medium text-text";

/** The same look for a `Select`. */
export const PICK = { className: "min-h-touch-lg rounded-xl border-warm-300 px-4", textClassName: "text-sm font-medium" } as const;

export function Entry({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Field label={label} showOptional={false}>
      {children}
    </Field>
  );
}

// Pages ------------------------------------------------------------------------------------------

export function HeaderButton({
  label,
  icon: Icon,
  onPress,
  danger = false,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="size-11 items-center justify-center rounded-full active:bg-surface-sunken"
    >
      <Icon size={22} strokeWidth={1.85} color={danger ? COLOR_TOKENS.dangerText : COLOR_TOKENS.textLink} />
    </Pressable>
  );
}

export interface PageProps {
  title: string;
  /** Where Back goes when there is no page behind this one. */
  backTo: Href | string;
  /** For a page that must not step back through what came before it. */
  onBack?: () => void;
  /** In place of the help button. */
  actions?: ReactNode;
  /** In place of the title bar (the dashboard's brand header). */
  header?: ReactNode;
  /** The tab this page is, on the pages that carry the bottom tabs. */
  dock?: DockTab;
  footer?: ReactNode;
  /** The dashboard's closer spacing. */
  tight?: boolean;
  /** A map across the top; the page's first card rises over it. */
  map?: ReactNode;
  errorScroll?: ErrorScroll;
  /** The content scrolls by itself and brings its own spacing. */
  fill?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
}

/** A page under its own header, with its main action held at the bottom. */
export function Page({
  title,
  backTo,
  onBack,
  actions,
  header,
  dock,
  footer,
  tight = false,
  map,
  errorScroll,
  fill = false,
  refreshing = false,
  onRefresh,
  children,
}: PageProps) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-canvas">
      <View style={{ paddingTop: insets.top }} className="border-b border-warm-100 bg-surface">
        {header ?? (
          <View className="min-h-14 flex-row items-center gap-1.5 px-2.5 py-1">
            <HeaderButton label={t("owner.text.43")} icon={ArrowLeft} onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace(backTo as Href)))} />
            <Text accessibilityRole="header" className="min-w-0 flex-1 text-lg font-extrabold tracking-[-0.5px] text-text">
              {title}
            </Text>
            {actions ?? <HelpButton />}
          </View>
        )}
      </View>
      {fill ? <View className="flex-1">{children}</View> : <ScrollView
        ref={errorScroll?.scrollRef}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
        contentContainerStyle={{ paddingBottom: footer || dock ? 24 : insets.bottom + 24 }}
      >
        {map}
        <View className={cn("w-full max-w-3xl self-center px-4", tight ? "gap-3 pt-3.5" : "gap-3.5", map ? "-mt-8" : !tight && "pt-4")}>{children}</View>
      </ScrollView>}
      {footer ? (
        <View style={{ paddingBottom: dock ? 4 : Math.max(12, insets.bottom) }} className="border-t border-line bg-surface px-4 pt-2.5">
          <View className="w-full max-w-3xl gap-[5px] self-center">{footer}</View>
        </View>
      ) : null}
      {dock ? <Dock current={dock} divided={!footer} /> : null}
    </View>
  );
}

// The bottom tabs ---------------------------------------------------------------------------------

export type DockTab = "home" | "rides" | "requests" | "earnings" | "me";

const DOCK: readonly { tab: DockTab; label: string; icon: LucideIcon; path: string }[] = [
  { tab: "home", label: "owner.v3.home", icon: House, path: OWNER.home },
  { tab: "rides", label: "owner.v3.rides", icon: CarFront, path: OWNER.rides },
  { tab: "requests", label: "owner.v3.requests", icon: Inbox, path: OWNER.requests },
  { tab: "earnings", label: "owner.text.49", icon: Wallet, path: OWNER.earnings },
  { tab: "me", label: "owner.text.36", icon: UserRound, path: OWNER.me },
];

/** `within` is for a page under the current tab: pressing the tab goes back to its first page. */
export function Dock({ current, divided = true, within = false }: { current: DockTab; divided?: boolean; within?: boolean }) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingBottom: Math.max(8, insets.bottom) }} className={cn("bg-surface", divided && "border-t border-line")}>
      <View className="w-full max-w-md flex-row self-center">
        {DOCK.map(({ tab, label, icon: Icon, path }) => {
          const on = tab === current;
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => (on && !within ? undefined : router.replace(path as never))}
              className="min-h-[57px] flex-1 items-center justify-center gap-1 pt-1 active:opacity-70"
            >
              <View className={cn("absolute top-0 h-[3px] w-[64%] rounded-full", on && "bg-action")} />
              <Icon size={21} strokeWidth={1.85} color={on ? COLOR_TOKENS.textLink : PALETTE.warm[600]} fill={on ? PALETTE.signal[100] : "none"} />
              <Text className={cn("text-center text-xs font-bold", on ? "text-text-link" : "text-warm-600")}>{t(label)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// Help --------------------------------------------------------------------------------------------

/** The headset on every page: call, write to us, or the safety centre. */
export function HelpButton() {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <HeaderButton label={t("owner.v3.help")} icon={Headset} onPress={() => setOpen(true)} />
      {open ? (
        <Sheet open onOpenChange={setOpen} title={t("owner.v3.helpTitle")}>
          <View className="pb-3">
            <Links>
              {[
                <Row key="call" icon={Headset} title={t("owner.v3.callSupport")} detail={t("owner.v3.helpCallDetail")} end={<Arrow />} onPress={openSupportCall} />,
                <Row
                  key="safety"
                  icon={ShieldAlert}
                  title={t("owner.text.19")}
                  detail={t("owner.v3.helpSafetyDetail")}
                  end={<Arrow />}
                  onPress={() => {
                    setOpen(false);
                    router.push(OWNER.safety as never);
                  }}
                />,
                <Row key="report" icon={Flag} title={t("owner.v3.reportTitle")} end={<Arrow />} onPress={() => openSupportWhatsApp("Hi, I want to report an issue with a shared ride.")} />,
              ]}
            </Links>
          </View>
        </Sheet>
      ) : null}
    </>
  );
}

/** A page still loading, or one that could not. */
export function PageState({
  title,
  backTo,
  error,
  onRetry,
}: Pick<PageProps, "title" | "backTo"> & { error?: unknown; onRetry?: () => void }) {
  const t = useT();
  return (
    <Page title={title} backTo={backTo}>
      {error ? (
        <ErrorState
          title={t("owner.text.44")}
          message={describeError(error, "read").message}
          actionLabel={t("owner.text.204")}
          onAction={onRetry}
        />
      ) : (
        <View accessibilityLabel={t("owner.text.205")} className="gap-4">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-40 w-full rounded-[18px]" />
          <Skeleton className="h-28 w-full rounded-[18px]" />
        </View>
      )}
    </Page>
  );
}

/** The space a list will fill, while it loads under a title that is already there. */
export function ListLoading() {
  const t = useT();
  return (
    <View accessible accessibilityLabel={t("owner.text.205")} className="gap-3.5">
      <Skeleton className="h-32 w-full rounded-[18px]" />
      <Skeleton className="h-32 w-full rounded-[18px]" />
    </View>
  );
}

export function Title({ children, detail }: { children: string; detail?: string }) {
  return (
    <View className="gap-1">
      <Text accessibilityRole="header" className="text-2xl font-extrabold leading-[31px] tracking-[-1px] text-text">
        {children}
      </Text>
      {detail ? <Text className="text-sm leading-[21px] text-text-secondary">{detail}</Text> : null}
    </View>
  );
}

/** Two ends of one line: a title and what stands against it. */
export function Between({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn("flex-row items-center justify-between gap-3", className)}>{children}</View>;
}

export const Small = ({ children }: { children: ReactNode }) => (
  <Text className="text-xs font-medium leading-[18px] text-text-muted">{children}</Text>
);

// Answers -----------------------------------------------------------------------------------------

export type Tone = "good" | "info" | "warn" | "bad";

const RESULT: Record<Tone, { ring: string; color: string }> = {
  good: { ring: "size-[82px] border-[7px] border-success-surface bg-success-text", color: PALETTE.warm[0] },
  info: { ring: "size-[68px] bg-info-surface", color: COLOR_TOKENS.infoText },
  warn: { ring: "size-[68px] bg-warning-surface", color: COLOR_TOKENS.warningText },
  bad: { ring: "size-[68px] bg-danger-surface", color: COLOR_TOKENS.dangerText },
};

/** What happened, large, at the top of a page. */
export function Result({ icon: Icon, tone = "good", title, detail }: { icon: LucideIcon; tone?: Tone; title: string; detail?: string }) {
  return (
    <View className="items-center gap-[18px] pb-1 pt-1.5">
      <View className={cn("items-center justify-center rounded-full", RESULT[tone].ring)}>
        <Icon size={32} strokeWidth={1.85} color={RESULT[tone].color} />
      </View>
      <View className="items-center">
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          textBreakStrategy="balanced"
          className="text-center text-2xl font-extrabold leading-[31px] tracking-[-1px] text-text"
        >
          {title}
        </Text>
        {detail ? (
          <Text className="mt-1 max-w-[340px] text-center text-sm leading-[21px] text-text-secondary">{detail}</Text>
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

export function Tag({ tone = "info", icon: Icon, label }: { tone?: keyof typeof TAG; icon?: LucideIcon; label: string }) {
  const look = TAG[tone];
  return (
    <View className={cn("shrink flex-row items-center gap-[5px] self-start rounded-lg px-[9px] py-1.5", look.surface)}>
      {Icon ? <Icon size={17} strokeWidth={1.85} color={look.color} /> : null}
      <Text className={cn("shrink text-xs font-bold", look.text)}>{label}</Text>
    </View>
  );
}

/** One fact: its name, and its value on the right. The last line of a price is `strong`, under a rule
 *  unless it stands `alone`. */
export function Line({ label, value, strong = false, alone = false }: { label: string; value: string; strong?: boolean; alone?: boolean }) {
  return (
    <View className={cn("flex-row items-baseline justify-between gap-4", strong && !alone && "border-t border-line pt-3")}>
      <Text className={cn("shrink text-sm", strong ? "font-bold text-text" : "text-text-secondary")}>{label}</Text>
      <Text
        className={cn(
          "min-w-0 shrink text-right tabular-nums text-text",
          strong ? "text-2xl font-extrabold tracking-[-0.9px]" : "text-sm font-bold",
        )}
      >
        {value}
      </Text>
    </View>
  );
}

// Choices -----------------------------------------------------------------------------------------

/** Two or three choices in one track, one of them on. */
export function Segments<Value extends string>({
  label,
  options,
  chosen,
  onChoose,
}: {
  label: string;
  options: readonly { value: Value; label: string; icon?: LucideIcon }[];
  chosen: Value;
  onChoose: (value: Value) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row gap-0.5 rounded-2xl bg-warm-200 p-1">
      {options.map(({ value, label: name, icon: Icon }) => {
        const on = value === chosen;
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChoose(value)}
            className={cn(
              "min-h-touch flex-1 flex-row items-center justify-center gap-1.5 rounded-xl px-2 py-2",
              on ? "bg-navy-700" : "active:bg-warm-100",
            )}
          >
            {Icon ? <Icon size={18} strokeWidth={1.85} color={on ? COLOR_TOKENS.textInverse : COLOR_TOKENS.textLink} /> : null}
            <Text className={cn("shrink text-center text-sm font-bold", on ? "text-text-inverse" : "text-text")}>{name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({
  label,
  detail,
  on,
  onChange,
}: {
  label: string;
  detail?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => onChange(!on)}
      className="min-h-touch flex-row items-center gap-3 active:opacity-70"
    >
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-bold text-text">{label}</Text>
        {detail ? <Small>{detail}</Small> : null}
      </View>
      <View className={cn("h-[26px] w-11 justify-center rounded-full px-[3px]", on ? "bg-navy-700" : "bg-warm-300")}>
        <View className={cn("size-5 rounded-full bg-surface", on && "self-end")} />
      </View>
    </Pressable>
  );
}

export function CheckRow({
  label,
  detail,
  on,
  onChange,
  problem,
}: {
  label: string;
  detail?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  problem?: string;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked: on }}
        onPress={() => onChange(!on)}
        className="min-h-touch flex-row items-center gap-2.5 active:opacity-70"
      >
        <View
          className={cn(
            "size-5 items-center justify-center rounded border",
            on ? "border-navy-700 bg-navy-700" : problem ? "border-danger-text" : "border-line-strong",
          )}
        >
          {on ? <Check size={14} strokeWidth={3} color={PALETTE.warm[0]} /> : null}
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-semibold text-text">{label}</Text>
          {detail ? <Small>{detail}</Small> : null}
        </View>
      </Pressable>
      {problem ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-text">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

/** One answer from a list. */
export function PickRow({ label, detail, on, onPress }: { label: string; detail?: string; on: boolean; onPress: () => void }) {
  const Icon = on ? CircleDot : Circle;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className="min-h-touch flex-row items-center gap-3 active:opacity-70"
    >
      <Pair title={label} detail={detail} />
      <Icon size={22} strokeWidth={1.85} color={on ? COLOR_TOKENS.textLink : COLOR_TOKENS.text} fill={on ? PALETTE.navy[50] : "none"} />
    </Pressable>
  );
}

export function Counter({
  label,
  value,
  min = 1,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const t = useT();
  const step = (by: 1 | -1, Icon: LucideIcon, name: string) => {
    const off = by < 0 ? value <= min : value >= max;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={() => onChange(value + by)}
        className={cn("size-11 items-center justify-center rounded-full bg-info-surface active:opacity-70", off && "opacity-40")}
      >
        <Icon size={20} color={COLOR_TOKENS.textLink} />
      </Pressable>
    );
  };
  return (
    <View className="shrink-0 flex-row items-center gap-2">
      {step(-1, Minus, t("owner.counter.fewer", { label }))}
      <Text accessibilityLiveRegion="polite" className="min-w-[22px] text-center text-lg font-extrabold tabular-nums text-text">
        {value}
      </Text>
      {step(1, Plus, t("owner.counter.more", { label }))}
    </View>
  );
}

// People, cars and places ----------------------------------------------------------------------------

export function Avatar({ name, photoUrl, size = photoUrl ? 46 : 44 }: { name: string; photoUrl: string | null; size?: number }) {
  if (photoUrl) {
    return (
      <Image
        source={{ uri: photoUrl }}
        accessible={false}
        contentFit="cover"
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: COLOR_TOKENS.infoSurface }}
      />
    );
  }
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2 }} className="shrink-0 items-center justify-center bg-info-surface">
      <Text className="text-sm font-extrabold text-text-link">{letters}</Text>
    </View>
  );
}

/** "★ 4.9", or nothing for somebody nobody has rated: a rating is never made up. */
export function Rating({ value }: { value: number | null }) {
  const t = useT();
  if (value === null) return <Tag tone="plain" label={t("owner.text.45")} />;
  return (
    <View accessible accessibilityLabel={t("owner.rated", { value: value.toFixed(1) })} className="shrink-0 flex-row items-center gap-1">
      <Star size={18} color={COLOR_TOKENS.action} fill={COLOR_TOKENS.action} />
      <Text className="text-sm font-extrabold tabular-nums text-text">{value.toFixed(1)}</Text>
    </View>
  );
}



/** Five stars to give somebody, before a small button on the right. */
export function StarRow({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const t = useT();
  return (
    <View accessibilityRole="radiogroup" className="flex-row">
      {[1, 2, 3, 4, 5].map((star) => {
        const on = star <= value;
        return (
          <Pressable
            key={star}
            accessibilityRole="radio"
            accessibilityLabel={t("owner.stars", { count: star })}
            accessibilityState={{ checked: star === value }}
            onPress={() => onChange(star)}
            className="size-11 items-center justify-center"
          >
            <Star size={30} strokeWidth={1.85} color={on ? COLOR_TOKENS.action : PALETTE.warm[300]} fill={on ? COLOR_TOKENS.action : "none"} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** The car, beside its name; `full` across a card. */
export function CarPhoto({ url, full = false }: { url: string | null; full?: boolean }) {
  const size = full ? ({ width: "100%", aspectRatio: 1.72, borderRadius: 12 } as const) : { width: 78, height: 59, borderRadius: 11 };
  if (url) return <Image source={{ uri: url }} accessible={false} contentFit="cover" style={size} />;
  return (
    <View style={size} className="shrink-0 items-center justify-center bg-info-surface">
      <CarFront size={full ? 44 : 26} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
    </View>
  );
}

export function CarRow({ name, plate, photoUrl }: { name: string; plate: string; photoUrl: string | null }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <CarPhoto url={photoUrl} />
      <Pair title={name} detail={plateText(plate)} />
    </View>
  );
}



/** The mark of a stop on a route: where it starts, passes and ends. */
export function Node({ kind }: { kind: "start" | "mid" | "end" }) {
  return (
    <View
      className={cn(
        "size-3.5 shrink-0 items-center justify-center border-2 bg-surface",
        kind === "end" ? "rounded border-action" : "rounded-full",
        kind === "start" && "border-navy-700",
        kind === "mid" && "border-warm-400",
      )}
    >
      <View className={cn("size-1 rounded-full", { start: "bg-navy-700", mid: "bg-warm-400", end: "bg-action" }[kind])} />
    </View>
  );
}

export interface PathStop {
  key: string;
  title: string;
  detail?: string;
  time?: string;
  /** Already passed on this trip. */
  passed?: boolean;
}

/** The dashes between two stops. */
function Dashes({ shown }: { shown: boolean }) {
  return (
    <View className="w-px flex-1 overflow-hidden">
      {shown ? (
        <Svg width={1} height="100%">
          <Stroke x1={0.5} y1={0} x2={0.5} y2="100%" stroke={PALETTE.warm[400]} strokeDasharray="4 3" />
        </Svg>
      ) : null}
    </View>
  );
}

/** A route, top to bottom, its marks joined by a dashed line. Places keep to one line. */
export function Path({ stops }: { stops: readonly PathStop[] }) {
  const last = stops.length - 1;
  return (
    <View className="-my-2.5">
      {stops.map((stop, at) => (
        <View key={stop.key} className="flex-row gap-3">
          <View className="w-3.5 items-center">
            <Dashes shown={at > 0} />
            <Node kind={at === 0 ? "start" : at === last ? "end" : "mid"} />
            <Dashes shown={at < last} />
          </View>
          <View className="min-h-[60px] min-w-0 flex-1 flex-row items-center gap-3 py-2.5">
            <View className="min-w-0 flex-1">
              <LineClamp className={cn("text-base font-extrabold leading-5 tracking-[-0.4px]", stop.passed ? "text-text-muted" : "text-text")}>
                {stop.title}
              </LineClamp>
              {stop.detail ? <LineClamp className="text-xs font-medium leading-[18px] text-text-muted">{stop.detail}</LineClamp> : null}
            </View>
            {stop.time ? <Text className="shrink-0 text-sm font-extrabold tracking-[-0.4px] text-text">{stop.time}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

// Time left and codes ---------------------------------------------------------------------------------

/**
 * Milliseconds left until a moment on the server's clock, counting down. The phone's own clock may
 * be wrong, so only the time passed since the answer arrived is measured on it.
 */
export function useTimeLeft(until: string | null | undefined, serverNow?: string): number {
  const [mounted] = useState(() => Date.now());
  const key = `${until ?? ""}|${serverNow ?? ""}`;
  const [tick, setTick] = useState({ key: "", left: 0 });
  useEffect(() => {
    if (!until) return;
    // How far the server's clock is from the phone's, as of this answer.
    const ahead = serverNow ? new Date(serverNow).getTime() - Date.now() : 0;
    const read = () => setTick({ key, left: Math.max(0, new Date(until).getTime() - (Date.now() + ahead)) });
    const first = setTimeout(read, 0);
    const timer = setInterval(read, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [key, until, serverNow]);
  if (!until) return 0;
  if (tick.key === key) return tick.left;
  return Math.max(0, new Date(until).getTime() - (serverNow ? new Date(serverNow).getTime() : mounted));
}

const RINGS = Array.from({ length: 30 }, (_, at) => 60 + at * 15);

/** A navy card. `lined` has the faint curves of the dashboard's week. */
export function DarkPanel({ children, lined = false }: { children: ReactNode; lined?: boolean }) {
  return (
    <LinearGradient
      colors={[PALETTE.navy[900], PALETTE.navy[700]]}
      start={{ x: 0, y: 0.2 }}
      end={{ x: 1, y: 0.8 }}
      style={{ borderRadius: 18, overflow: "hidden" }}
    >
      {lined ? (
        <View pointerEvents="none" className="absolute inset-0">
          <Svg width="100%" height="100%">
            {RINGS.map((r) => (
              <Ring key={r} cx="120%" cy="-50%" r={r} fill="none" stroke={PALETTE.warm[0]} strokeOpacity={0.06} />
            ))}
          </Svg>
        </View>
      ) : null}
      <View className={lined ? "gap-2 px-4 pb-[17px] pt-[11px]" : "p-5"}>{children}</View>
    </LinearGradient>
  );
}

export function ClockPanel({ title, left, detail }: { title: string; left: number; detail: string }) {
  return (
    <DarkPanel>
      <View accessible accessibilityLabel={`${title} ${countdownText(left)}. ${detail}`} className="gap-2">
        <Between>
          <Text className="text-sm font-medium text-white">{title}</Text>
          <Timer size={21} strokeWidth={1.85} color={PALETTE.warm[0]} />
        </Between>
        <Text className="text-4xl font-extrabold tabular-nums tracking-[-1.4px] text-white">{countdownText(left)}</Text>
        <Text className="text-xs font-medium text-navy-100">{detail}</Text>
      </View>
    </DarkPanel>
  );
}

// Steps -------------------------------------------------------------------------------------------------

/** What has happened and what comes next. `done` counts the finished ones; the one after is now. */
export function Steps({ steps, done }: { steps: readonly { title: string; detail?: string }[]; done: number }) {
  return (
    <View className="gap-[18px]">
      {steps.map((step, at) => {
        const Icon = at < done ? CircleCheck : at === done ? CircleDot : Circle;
        const reached = at <= done;
        return (
          <View key={step.title} accessible accessibilityState={{ checked: at < done, busy: at === done }} className="flex-row items-center gap-3">
            {at > 0 ? <View className="absolute -top-[17px] left-2.5 h-4 w-px bg-line" /> : null}
            <Icon size={21} strokeWidth={1.85} color={reached ? COLOR_TOKENS.successText : COLOR_TOKENS.textMuted} />
            <View className="min-w-0 flex-1">
              <Text className={cn("text-sm font-extrabold tracking-[-0.4px]", reached ? "text-text" : "text-text-muted")}>{step.title}</Text>
              {step.detail ? <Small>{step.detail}</Small> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function StepBar({ step, of }: { step: number; of: number }) {
  const t = useT();
  return (
    <View className="flex-row items-center gap-3">
      <Text className="text-sm font-bold text-text-link">{t("owner.v3.step", { step, of })}</Text>
      <View className="h-[5px] flex-1 overflow-hidden rounded-full bg-warm-200">
        <View className="h-full rounded-full bg-navy-700" style={{ width: `${(100 * step) / of}%` }} />
      </View>
    </View>
  );
}

/** Icon, title and what to do about it, where a list would be. */
export function Empty({ icon: Icon, title, action, onPress }: { icon: LucideIcon; title: string; action?: string; onPress?: () => void }) {
  return (
    <View className="items-center gap-[18px] py-[38px]">
      <View className="size-[68px] items-center justify-center rounded-full bg-info-surface">
        <Icon size={32} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />
      </View>
      <Heading>{title}</Heading>
      {action && onPress ? (
        <View className="min-w-[160px]">
          <Outline label={action} onPress={onPress} />
        </View>
      ) : null}
    </View>
  );
}

/** Rows under each other, with a line between them. */
export function Links({ children }: { children: ReactNode[] }) {
  return (
    <View className="gap-3">
      {children.filter(Boolean).map((child, at) => (
        <View key={at} className={at > 0 ? "border-t border-warm-100" : ""}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** Rows in one card. */
export function Rows({ children }: { children: ReactNode[] }) {
  if (!children.some(Boolean)) return null;
  return (
    <Panel>
      <Links>{children}</Links>
    </Panel>
  );
}

export const Arrow = () => <ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />;

/** `verified` is for car owners only: passengers' IDs are not checked. */
export function PersonRow({ person, detail, end, verified }: { person: Person; detail?: string; end?: ReactNode; verified?: boolean }) {
  const t = useT();
  const n = useCount();
  return (
    <View className="flex-row items-center gap-2.5">
      <Avatar name={person.name} photoUrl={person.photo_url} />
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-1">
          <Text className="shrink text-sm font-extrabold tracking-[-0.4px] text-text">{person.name}</Text>
          {verified ? <BadgeCheck size={16} strokeWidth={1.85} color={PALETTE.navy[500]} fill={PALETTE.navy[50]} /> : null}
        </View>
        <Small>{detail ?? (person.trips ? n(person.trips, "trip") : t("owner.text.45"))}</Small>
      </View>
      {end === undefined ? <Rating value={person.rating} /> : end}
    </View>
  );
}

/** The small capitals over a card: "NEXT RIDE". */
export const Caption = ({ children }: { children: string }) => (
  <Text className="text-xs font-extrabold uppercase tracking-wider text-text-muted">{children}</Text>
);

/** A round button beside a person: message them, without either number being shown. */
export function RoundButton({ label, icon: Icon, onPress, soft = false }: { label: string; icon: LucideIcon; onPress: () => void; soft?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className={cn("size-11 shrink-0 items-center justify-center rounded-full active:opacity-70", soft && "bg-info-surface")}
    >
      <Icon size={21} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
    </Pressable>
  );
}

type Count = "seat" | "adult" | "child" | "ride" | "passenger" | "trip";
const COUNTS: Record<Count, readonly [string, string]> = {
  seat: ["owner.v3.seatOne", "owner.seatCount"],
  adult: ["owner.v3.adultOne", "owner.v3.adults"],
  child: ["owner.v3.childOne", "owner.v3.children"],
  ride: ["owner.v3.rideOne", "owner.v3.ridesCount"],
  passenger: ["owner.v3.passengerOne", "owner.v3.passengersCount"],
  trip: ["owner.v3.tripOne", "owner.v3.tripsCount"],
};

/** "1 seat", "2 seats", in the partner's language. */
export function useCount(): (n: number, of: Count) => string {
  const t = useT();
  return (n, of) => t(COUNTS[of][n === 1 ? 0 : 1], { count: n });
}

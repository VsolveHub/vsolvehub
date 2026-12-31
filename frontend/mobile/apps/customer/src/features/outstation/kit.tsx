// Outstation-specific navigation, contact data and server time. Shared visuals live in Pick up & Drop.
import { COLOR_TOKENS, PALETTE, Text, cn, type ErrorScroll } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter, type Href } from "expo-router";
import { BadgeCheck, Check, ChevronRight, Headset, Timer, type LucideIcon } from "lucide-react-native";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  Avatar, BottomBar, CarPhoto, DarkPanel, Header, HeaderButton, LinkButton, Loading, Node as BaseNode,
  Path as BasePath, ProblemState, Rating, Small, Tag as BaseTag, pickup, type Tone,
} from "@/features/pickup-drop";
import { goBackOr } from "@/features/rides/go-back";

import { countdownText, personText, type SharedCar, type SharedPerson } from "./model";
import { bookingPath } from "./routes";
import { SupportSheet } from "./support-sheet";

export {
  Arrow, Avatar, Between, CarPhoto, CheckRow, CodePanel, Counter, Empty, HeaderButton,
  Heading, IconDisk, LinkButton, Note, Panel, PickRow, Problem,
  Rating, Row, Rows, Rule, Segments, Small, Title, Toggle, type PathStop, type Tone,
} from "@/features/pickup-drop";

// Outstation's own look (V3 preview): navy start marks, soft-cornered tags, a solid medal for good
// news and a larger total.
export const Node = (props: Omit<ComponentProps<typeof BaseNode>, "navy">) => <BaseNode {...props} navy />;
export const Path = (props: Omit<ComponentProps<typeof BasePath>, "navy">) => <BasePath {...props} navy />;
export const Tag = (props: Omit<ComponentProps<typeof BaseTag>, "square">) => <BaseTag {...props} square />;

/** One fact: its name, and its value on the right. A total is `strong`; `alone` has nothing above it. */
export function Line({ label, value, strong = false, alone = false }: { label: string; value: string; strong?: boolean; alone?: boolean }) {
  return (
    <View className={cn("flex-row items-baseline justify-between gap-4", strong && !alone && "border-t border-line pt-3")}>
      <Text className={cn("min-w-0 flex-1", strong ? "text-base font-bold text-text" : pickup.secondary)}>{label}</Text>
      <Text
        className={cn(
          "max-w-[60%] shrink text-right tabular-nums text-text",
          strong ? "text-2xl font-extrabold" : "text-sm font-semibold",
        )}
      >
        {value}
      </Text>
    </View>
  );
}

const MEDAL: Record<Tone, { ring: string; disc: string; color: string }> = {
  good: { ring: "bg-success-surface", disc: "bg-success-text", color: PALETTE.warm[0] },
  info: { ring: "", disc: "bg-info-surface", color: COLOR_TOKENS.infoText },
  warn: { ring: "", disc: "bg-warning-surface", color: COLOR_TOKENS.warningText },
  bad: { ring: "", disc: "bg-danger-surface", color: COLOR_TOKENS.dangerText },
};

/** What happened, large, at the top of a page. */
export function Result({ icon: Icon, tone = "good", title, detail }: { icon: LucideIcon; tone?: Tone; title: string; detail?: string }) {
  const look = MEDAL[tone];
  return (
    <View className="items-center gap-4 pt-1">
      <View className={cn("size-[84px] items-center justify-center rounded-full", look.ring)}>
        <View className={cn("size-[70px] items-center justify-center rounded-full", look.disc)}>
          <Icon size={32} strokeWidth={1.85} color={look.color} />
        </View>
      </View>
      <View className="items-center">
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          textBreakStrategy="balanced"
          className="text-center text-2xl font-extrabold text-text"
        >
          {title}
        </Text>
        {detail ? <Text className="mt-1 max-w-[340px] text-center text-sm text-text-secondary">{detail}</Text> : null}
      </View>
    </View>
  );
}

/** A small heading over a list: "SAVED PLACES". */
export function Caption({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="text-xs font-extrabold uppercase tracking-wider text-text-muted">
      {children}
    </Text>
  );
}

/** "Get help", under an outcome that may need it. */
export function GetHelp({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  return (
    <LinkButton
      label="Get help"
      icon={Headset}
      className="self-center"
      onPress={() => router.push(bookingPath(bookingId, "help") as never)}
    />
  );
}

/** How many times something has opened: a key that starts its form afresh, and keeps it while it slides away. */
export function useOpenings(open: boolean): number {
  const [seen, setSeen] = useState({ open, count: 0 });
  if (seen.open !== open) setSeen({ open, count: seen.count + (open ? 1 : 0) });
  return seen.count;
}

export interface PageProps {
  title: string;
  /** Where Back goes when there is no page behind this one. */
  backTo: Href | string;
  /** For a page that must not step back through what came before it. */
  onBack?: () => void;
  /** In place of the help button. */
  actions?: ReactNode;
  footer?: ReactNode;
  /** A map across the top; the page's first card rises over it. */
  map?: ReactNode;
  errorScroll?: ErrorScroll;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** The booking the help sheet is about. */
  bookingId?: string;
  children: ReactNode;
}

/** A page under its own header, with its main action held at the bottom. */
export function Page({
  title,
  backTo,
  onBack,
  actions,
  footer,
  map,
  errorScroll,
  refreshing = false,
  onRefresh,
  bookingId,
  children,
}: PageProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <View className={pickup.page}>

      <Header
        title={title}
        onBack={onBack ?? (() => goBackOr(router, backTo as Href))}
        actions={actions ?? <HeaderButton label="Help and safety" icon={Headset} onPress={() => setHelpOpen(true)} />}
      />
      <ScrollView
        ref={errorScroll?.scrollRef}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
        contentContainerStyle={{ paddingBottom: footer ? 24 : insets.bottom + 24 }}
      >
        {map}
        <View className={cn("w-full max-w-3xl gap-4 self-center px-4", map ? "-mt-11" : "pt-5")}>{children}</View>
      </ScrollView>
      {footer ? <BottomBar>{footer}</BottomBar> : null}
      <SupportSheet open={helpOpen} onClose={() => setHelpOpen(false)} bookingId={bookingId} />
    </View>
  );
}

/** A page still loading, or one that could not. */
export function PageState({
  title,
  backTo,
  error,
  onRetry,
}: Pick<PageProps, "title" | "backTo"> & { error?: unknown; onRetry?: () => void }) {
  return (
    <Page title={title} backTo={backTo}>
      {error ? (
        <ProblemState
          title="This page didn’t load"
          message={describeError(error, "read").message}
          actionLabel="Try again"
          onAction={onRetry}
        />
      ) : (
        <Loading label="Loading" />
      )}
    </Page>
  );
}

export function PersonRow({
  person,
  detail,
  onPress,
}: {
  person: Pick<SharedPerson, "name" | "photo_url" | "rating"> & Partial<SharedPerson>;
  detail?: string;
  onPress?: () => void;
}) {
  const body = (
    <>
      <Avatar name={person.name} photoUrl={person.photo_url} />
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-1">
          <Text className="shrink text-base font-bold text-text">{person.name}</Text>
          <BadgeCheck size={17} color={PALETTE.navy[500]} fill={PALETTE.navy[50]} />
        </View>
        <Small>{detail ?? personText(person as SharedPerson)}</Small>
      </View>
      <Rating value={person.rating} />
      {onPress ? <ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} /> : null}
    </>
  );
  if (!onPress) return <View className="min-h-touch-lg flex-row items-center gap-3">{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the driver’s profile"
      onPress={onPress}
      className="min-h-touch-lg flex-row items-center gap-3 active:opacity-70"
    >
      {body}
    </Pressable>
  );
}

export function CarRow({ car, detail }: { car: SharedCar; detail?: string }) {
  return (
    <View className="flex-row items-center gap-3">
      <CarPhoto url={car.photo_url} width={84} height={62} />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-bold text-text">{[car.colour, car.name].filter(Boolean).join(" ")}</Text>
        {detail ? <Small>{detail}</Small> : null}
        {car.registration ? (
          <Text
            accessibilityLabel={`Number plate ${car.registration.split("").join(" ")}`}
            className="mt-0.5 text-sm font-semibold text-text-secondary"
          >
            {car.registration}
          </Text>
        ) : null}
      </View>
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

export function ClockPanel({ title, left, detail }: { title: string; left: number; detail: string }) {
  return (
    <DarkPanel>
      <View accessible accessibilityLabel={`${title} ${countdownText(left)}. ${detail}`} className="gap-1">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="min-w-0 flex-1 text-sm font-semibold text-text-inverse">{title}</Text>
          <Timer size={20} strokeWidth={1.85} color={PALETTE.warm[0]} />
        </View>
        <Text className="text-3xl font-extrabold tabular-nums text-white">{countdownText(left)}</Text>
        <Text className="text-xs text-text-inverse">{detail}</Text>
      </View>
    </DarkPanel>
  );
}

// Steps -------------------------------------------------------------------------------------------------

/** What has happened and what comes next. `done` counts the finished ones. */
export function Steps({ steps, done }: { steps: readonly { title: string; detail?: string }[]; done: number }) {
  return (
    <View>
      {steps.map((step, at) => {
        const finished = at < done;
        return (
          <View
            key={step.title}
            accessible
            accessibilityLabel={`${step.title}${finished ? ", done" : ", not yet"}${step.detail ? `. ${step.detail}` : ""}`}
            className="flex-row gap-3"
          >
            <View className="items-center">
              <View
                className={cn(
                  "size-6 items-center justify-center rounded-full",
                  finished ? "bg-success-text" : "border-2 border-line-strong bg-surface",
                )}
              >
                {finished ? <Check size={14} strokeWidth={3} color={PALETTE.warm[0]} /> : null}
              </View>
              {at < steps.length - 1 ? (
                <View className={cn("my-1 min-h-3 w-0.5 flex-1", at < done - 1 ? "bg-success-text" : "bg-line")} />
              ) : null}
            </View>
            <View className={cn("min-w-0 flex-1", at < steps.length - 1 && "pb-4")}>
              <Text className={cn("text-base", finished ? "font-bold text-text" : "font-medium text-text-secondary")}>
                {step.title}
              </Text>
              {step.detail ? <Small>{step.detail}</Small> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function StepBar({ step, of }: { step: number; of: number }) {
  return (
    <View className="flex-row items-center gap-3">
      <Text className="text-sm font-bold text-text-link">{`Step ${step} of ${of}`}</Text>
      <View className="h-[5px] flex-1 overflow-hidden rounded-full bg-surface-sunken">
        <View className="h-full rounded-full bg-navy-700" style={{ width: `${(100 * step) / of}%` }} />
      </View>
    </View>
  );
}

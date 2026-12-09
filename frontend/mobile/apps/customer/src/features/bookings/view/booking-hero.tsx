import { useServerCountdown } from "@vsolve/query/native";
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Link } from "expo-router";
import LottieView from "lottie-react-native";
import { CalendarClock, CheckCircle2, MapPin, RotateCcw, Wrench, X } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useCart } from "@/features/checkout/queries";
import { bookingVisitHref } from "@/lib/routes";

import { TRACKER_STEPS, canPay, holdDeadline, type BookingPhase } from "../model/booking-phase";
import type { BookingGroup, FulfilmentUnit } from "../queries";
import { formatBookingDate, formatBookingTime } from "./booking-format";
import { GROUP_STATUS_MEANING, heldUnitCount } from "./group-status";
import searchAnimationData from "./search-lottie.json";

type Tone = "success" | "progress" | "warning" | "neutral";

const TONE_SURFACE: Record<Tone, string> = {
  success: "bg-success-surface",
  progress: "bg-action-surface",
  warning: "bg-warning-surface",
  neutral: "bg-surface-sunken",
};

const TONE_INK: Record<Tone, string> = {
  success: COLOR_TOKENS.successText,
  progress: COLOR_TOKENS.actionStrong,
  warning: COLOR_TOKENS.warningText,
  neutral: COLOR_TOKENS.textMuted,
};

function HeroFrame({
  tone,
  icon,
  title,
  children,
  action,
}: {
  tone: Tone;
  icon: (color: string) => ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <View className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
      <View className="flex-row items-start gap-3.5">
        <View className={cn("size-11 shrink-0 items-center justify-center rounded-full", TONE_SURFACE[tone])}>
          {icon(TONE_INK[tone])}
        </View>
        <View className="min-w-0 flex-1">
          <Text accessibilityRole="header" className="text-lg font-bold leading-snug text-navy-900">
            {title}
          </Text>
          {children}
        </View>
      </View>
      {action ? <View className="mt-4">{action}</View> : null}
    </View>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <Text className="mt-1 text-sm leading-relaxed text-text-secondary">{children}</Text>;
}

function HeroAction({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href as never} asChild>
      <Pressable
        accessibilityRole="button"
        className="min-h-12 items-center justify-center rounded-xl bg-action px-5 active:bg-action-active"
      >
        <Text className="text-base font-bold text-action-text">{label}</Text>
      </Pressable>
    </Link>
  );
}

/** A soft bar for time left: full when the window opens, empty when it closes. */
function TimeLeftBar({ fraction }: { fraction: number }) {
  const width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  return (
    <View className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
      <View className="h-full rounded-full bg-action" style={{ width: width as `${number}%` }} />
    </View>
  );
}

function SearchingHero({ group }: { group: BookingGroup }) {
  const countdown = useServerCountdown(group.expires_at, 1000);
  const windowMs = Date.parse(group.expires_at) - Date.parse(group.created_at);
  const total = group.units.length;
  const held = heldUnitCount(group);

  return (
    <View className="items-center rounded-2xl border border-line bg-surface px-5 pb-5 pt-2 shadow-xs">
      <LottieView source={searchAnimationData} autoPlay loop style={{ width: 120, height: 120 }} />
      <Text accessibilityRole="header" className="text-lg font-bold text-navy-900">
        {group.status === "PARTIALLY_HELD"
          ? "Still finding professionals"
          : total > 1
            ? "Finding your professionals"
            : "Finding your professional"}
      </Text>
      {total > 1 ? (
        <Text className="mt-1 text-center text-sm text-text-secondary">
          {held} of {total} visits have a professional held. They are booked together or not at all.
        </Text>
      ) : null}
      <Text className="mt-1 text-center text-sm leading-relaxed text-text-secondary">
        {countdown && !countdown.isExpired
          ? `We'll keep trying until ${formatBookingTime(group.expires_at)}. Nothing is charged until a professional is found.`
          : "Nothing is charged until a professional is found."}
      </Text>
      {countdown && !countdown.isExpired && windowMs > 0 ? (
        <View className="w-full" accessibilityLabel={countdown.announce}>
          <TimeLeftBar fraction={countdown.remainingMs / windowMs} />
        </View>
      ) : null}
      <Text className="mt-3 text-center text-xs text-text-muted">{"You can close the app — we'll let you know."}</Text>
    </View>
  );
}

function PayHero({ group }: { group: BookingGroup }) {
  const deadline = holdDeadline(group);
  const countdown = useServerCountdown(deadline, 1000);
  const plural = group.units.length > 1;
  return (
    <HeroFrame
      tone="success"
      icon={(color) => <CheckCircle2 size={22} color={color} />}
      title={plural ? "Professionals found" : "Professional found"}
    >
      <Body>
        {canPay(group) && countdown?.isExpired
          ? // Until the server moves the booking on, which the screen re-reads for.
            "The hold on your professional ended before payment. Nothing has been charged. Updating this booking…"
          : canPay(group)
            ? `${plural ? "Pay to confirm your visits." : "Pay to confirm your visit."} Nothing has been charged yet.`
            : GROUP_STATUS_MEANING[group.status]}
      </Body>
      {canPay(group) && deadline !== null && countdown && !countdown.isExpired ? (
        <Text className="mt-2 text-sm font-semibold text-warning-text" accessibilityLabel={countdown.announce}>
          Held for you for {countdown.display} (until {formatBookingTime(deadline)})
        </Text>
      ) : null}
    </HeroFrame>
  );
}

function arrivalRange(unit: FulfilmentUnit): string {
  const end = new Date(Date.parse(unit.starts_at) + unit.arrival_window_minutes * 60_000).toISOString();
  return `${formatBookingTime(unit.starts_at)} and ${formatBookingTime(end)}`;
}

function BookedHero({ group }: { group: BookingGroup }) {
  const next = [...group.units].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
  if (!next) {
    return <HeroFrame tone="success" icon={(color) => <CalendarClock size={22} color={color} />} title="You're booked" />;
  }
  const isSingle = group.units.length === 1;
  const who = isSingle && next.professional ? next.professional.display_name : "Your professional";
  return (
    <HeroFrame
      tone="success"
      icon={(color) => <CalendarClock size={22} color={color} />}
      title={isSingle ? `You're booked for ${formatBookingDate(next.starts_at)}` : `${group.units.length} visits booked`}
    >
      <Body>
        {isSingle
          ? `${who} will arrive between ${arrivalRange(next)}.`
          : `Next visit ${formatBookingDate(next.starts_at)}, arriving between ${arrivalRange(next)}.`}
      </Body>
    </HeroFrame>
  );
}

const LIVE_TITLES: Record<string, string> = {
  EN_ROUTE: "Your professional is on the way",
  ARRIVED: "Your professional has arrived",
  IN_PROGRESS: "Work in progress",
};

function LiveHero({ group, unit }: { group: BookingGroup; unit: FulfilmentUnit }) {
  const status = unit.booking_status ?? "";
  return (
    <HeroFrame
      tone="progress"
      icon={(color) => (status === "IN_PROGRESS" ? <Wrench size={22} color={color} /> : <MapPin size={22} color={color} />)}
      title={LIVE_TITLES[status] ?? "Your visit is under way"}
      action={unit.booking_id ? <HeroAction href={bookingVisitHref(group.id, unit.booking_id)} label="Track visit" /> : null}
    >
      {status === "ARRIVED" ? <Body>Share your start code when they ask for it.</Body> : null}
    </HeroFrame>
  );
}

const CLOSED_TITLES: Record<"CANCELLED" | "EXPIRED" | "FAILED", string> = {
  CANCELLED: "Booking cancelled",
  // Both a search that ran out and a hold that ended unpaid end here, so it names neither.
  EXPIRED: "This booking expired",
  FAILED: "We could not complete this booking",
};

/** The card at the top of the booking screen: where the booking is and the one next step. */
export function StatusHero({ group, phase }: { group: BookingGroup; phase: BookingPhase }) {
  switch (phase.kind) {
    case "searching":
      return <SearchingHero group={group} />;
    case "pay":
      return <PayHero group={group} />;
    case "booked":
      return <BookedHero group={group} />;
    case "live":
      return <LiveHero group={group} unit={phase.unit} />;
    case "completed":
      return (
        <HeroFrame
          tone="success"
          icon={(color) => <CheckCircle2 size={22} color={color} />}
          title="All done"
          action={group.order_id !== null ? <HeroAction href={`/bookings/${group.id}/receipt`} label="View receipt" /> : null}
        >
          <Body>{GROUP_STATUS_MEANING.COMPLETED}</Body>
        </HeroFrame>
      );
    case "replan":
      return (
        <HeroFrame
          tone="warning"
          icon={(color) => <RotateCcw size={22} color={color} />}
          title="We could not fill every visit"
          action={<HeroAction href="/cart" label="Choose a new arrangement" />}
        >
          <Body>{GROUP_STATUS_MEANING.REPLAN_REQUIRED}</Body>
        </HeroFrame>
      );
    case "closed":
      return <ClosedHero group={group} status={phase.status} />;
  }
}

/**
 * A booking that ended without going ahead. Unpaid, its services are still in the cart (the cart
 * is only emptied when a payment is captured), so the way on is checkout with a new time: same
 * service and address, the time picker opens by itself. Not "Reschedule": that moves a paid visit,
 * with its own fees. With the cart emptied since, there is nothing to book again. A paid booking
 * that ended points to its receipt, and never says "nothing has been charged".
 */
function ClosedHero({ group, status }: { group: BookingGroup; status: "CANCELLED" | "EXPIRED" | "FAILED" }) {
  const isPaid = group.order_id !== null;
  const cart = useCart(!isPaid);
  const canBookAgain = (cart.data?.items?.length ?? 0) > 0;

  const action = isPaid ? (
    <HeroAction href={`/bookings/${group.id}/receipt`} label="View receipt" />
  ) : cart.isPending ? null : canBookAgain ? (
    <View className="gap-2">
      <HeroAction href="/checkout" label="Pick a new time" />
      <Text className="text-center text-xs text-text-muted">
        Same service and address. Nothing is charged until you confirm.
      </Text>
    </View>
  ) : (
    <HeroAction href="/catalog" label="Browse services" />
  );

  return (
    <HeroFrame tone="neutral" icon={(color) => <X size={22} color={color} />} title={CLOSED_TITLES[status]} action={action}>
      {isPaid ? null : <Body>{GROUP_STATUS_MEANING[status]}</Body>}
    </HeroFrame>
  );
}

/** Requested → Professional found → Paid → Done, with the step in progress marked. */
export function ProgressTracker({ step }: { step: number }) {
  return (
    <View
      accessibilityLabel={`Step ${Math.min(step + 1, TRACKER_STEPS.length)} of ${TRACKER_STEPS.length}`}
      className="flex-row items-start px-1"
    >
      {TRACKER_STEPS.map((label, index) => {
        const isDone = index < step;
        const isCurrent = index === step;
        return (
          <View key={label} className="flex-auto items-center min-[400px]:flex-1">
            <View className="w-full flex-row items-center">
              <View className={cn("h-0.5 flex-1", index === 0 ? "bg-transparent" : index <= step ? "bg-action" : "bg-line")} />
              <View
                className={cn(
                  "size-5 items-center justify-center rounded-full border-2",
                  isDone ? "border-action bg-action" : isCurrent ? "border-action bg-surface" : "border-line bg-surface",
                )}
              >
                {isDone ? <Text className="text-xs font-bold text-white">✓</Text> : null}
                {isCurrent ? <View className="size-2 rounded-full bg-action" /> : null}
              </View>
              <View
                className={cn(
                  "h-0.5 flex-1",
                  index === TRACKER_STEPS.length - 1 ? "bg-transparent" : index < step ? "bg-action" : "bg-line",
                )}
              />
            </View>
            <Text
              className={cn(
                "mt-1.5 px-1 text-center text-xs",
                isDone || isCurrent ? "font-semibold text-navy-900" : "text-text-muted",
              )}
            >
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

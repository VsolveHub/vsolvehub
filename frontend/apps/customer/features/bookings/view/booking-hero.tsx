"use client";

import { useServerCountdown } from "@vsolve/query";
import { buttonStyles, cn } from "@vsolve/ui";
import { CalendarClock, CheckCircle2, MapPin, RotateCcw, Wrench, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";

import { useCart } from "@/features/checkout/queries";
import { bookingVisitHref } from "@/lib/routes";

import { TRACKER_STEPS, canPay, holdDeadline, type BookingPhase } from "../model/booking-phase";
import type { BookingGroup, FulfilmentUnit } from "../queries";
import { formatBookingDate, formatBookingTime } from "./booking-format";
import { GROUP_STATUS_MEANING, RECOVERY_LABELS, heldUnitCount } from "./group-status";
import searchAnimationData from "./search-lottie.json";

/** The search animation, client-only and skipped where a canvas is not available (tests, old browsers). */
const LottiePlayer = dynamic(
  () => {
    if (typeof window === "undefined") return Promise.resolve(() => null);
    try {
      const canvas = document.createElement("canvas");
      if (!canvas?.getContext?.("2d")) return Promise.resolve(() => null);
    } catch {
      return Promise.resolve(() => null);
    }
    return import("lottie-react").then((mod) => mod.Lottie);
  },
  { ssr: false, loading: () => null },
);

type Tone = "success" | "progress" | "warning" | "neutral";

const TONE_STYLES: Record<Tone, string> = {
  success: "bg-emerald-50 text-emerald-700",
  progress: "bg-orange-50 text-orange-600",
  warning: "bg-amber-50 text-amber-700",
  neutral: "bg-surface-sunken text-text-secondary",
};

function HeroFrame({
  tone,
  icon,
  title,
  children,
  action,
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section aria-labelledby="booking-status-heading" className="rounded-card border border-line bg-surface p-5 shadow-xs">
      <div className="flex items-start gap-3.5">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-full", TONE_STYLES[tone])} aria-hidden>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="booking-status-heading" className="text-lg font-bold leading-snug text-navy-950">
            {title}
          </h2>
          {children}
        </div>
      </div>
      {action ? <div className="mt-4">{action}</div> : null}
    </section>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <p className="mt-1 text-sm leading-relaxed text-text-secondary">{children}</p>;
}

function HeroAction({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className={buttonStyles({ className: "w-full justify-center bg-[#EA580C] hover:bg-[#C2410C] sm:w-auto" })}
    >
      {label}
    </Link>
  );
}

function SearchingHero({ group }: { group: BookingGroup }) {
  const countdown = useServerCountdown(group.expires_at, 1000);
  const windowMs = Date.parse(group.expires_at) - Date.parse(group.created_at);
  const total = group.units.length;
  const held = heldUnitCount(group);
  const fraction = countdown && windowMs > 0 ? Math.min(1, Math.max(0, countdown.remainingMs / windowMs)) : 0;

  return (
    <section
      aria-labelledby="booking-status-heading"
      className="flex flex-col items-center rounded-card border border-line bg-surface px-5 pb-5 pt-2 text-center shadow-xs"
    >
      <div className="size-32" aria-hidden>
        <LottiePlayer src={searchAnimationData} loop autoplay className="size-full" />
      </div>
      <h2 id="booking-status-heading" className="text-lg font-bold text-navy-950">
        {group.status === "PARTIALLY_HELD"
          ? "Still finding professionals"
          : total > 1
            ? "Finding your professionals"
            : "Finding your professional"}
      </h2>
      {total > 1 ? (
        <p className="mt-1 text-sm text-text-secondary">
          {held} of {total} visits have a professional held. They are booked together or not at all.
        </p>
      ) : null}
      <p className="mt-1 text-sm leading-relaxed text-text-secondary">
        {countdown && !countdown.isExpired
          ? `We'll keep trying until ${formatBookingTime(group.expires_at)}. Nothing is charged until a professional is found.`
          : "Nothing is charged until a professional is found."}
      </p>
      {countdown && !countdown.isExpired && windowMs > 0 ? (
        <div
          role="progressbar"
          aria-label="Time left to find a professional"
          aria-valuetext={countdown.announce}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          className="mt-3 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-surface-sunken"
        >
          <div className="h-full rounded-full bg-[#EA580C] transition-[width]" style={{ width: `${fraction * 100}%` }} />
        </div>
      ) : null}
      <p className="mt-3 text-xs text-text-muted">You can close this page — we&apos;ll let you know.</p>
    </section>
  );
}

function PayHero({ group }: { group: BookingGroup }) {
  const deadline = holdDeadline(group);
  const countdown = useServerCountdown(deadline, 1000);
  const plural = group.units.length > 1;
  const askedToPay = canPay(group);
  return (
    <HeroFrame
      tone="success"
      icon={<CheckCircle2 className="size-6" />}
      title={plural ? "Professionals found" : "Professional found"}
    >
      {askedToPay && countdown?.isExpired ? (
        // Until the server moves the booking on, which the page re-reads for.
        <p className="mt-1 text-sm leading-relaxed text-text-secondary">
          The hold on your professional ended before payment. Nothing has been charged. Updating
          this booking…
        </p>
      ) : askedToPay ? (
        <p data-testid="recovery-action" className="mt-1 text-sm leading-relaxed text-text-secondary">
          {RECOVERY_LABELS.PAYMENT_REQUIRED} Nothing has been charged yet.
        </p>
      ) : (
        <Body>{GROUP_STATUS_MEANING[group.status]}</Body>
      )}
      {askedToPay && deadline !== null && countdown && !countdown.isExpired ? (
        <p className="mt-2 text-sm font-semibold text-amber-700">
          Held for you for <span data-numeric>{countdown.display}</span> (until {formatBookingTime(deadline)})
          <span className="sr-only">, {countdown.announce}</span>
        </p>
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
  const icon = <CalendarClock className="size-6" />;
  if (!next) return <HeroFrame tone="success" icon={icon} title="You're booked" />;
  const isSingle = group.units.length === 1;
  const who = isSingle && next.professional ? next.professional.display_name : "Your professional";
  return (
    <HeroFrame
      tone="success"
      icon={icon}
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
  // A one-visit booking's card below is already its live view; only several visits need a way in.
  const track =
    group.units.length > 1 && unit.booking_id ? (
      <HeroAction href={bookingVisitHref(group.id, unit.booking_id)} label="Track visit" />
    ) : null;
  return (
    <HeroFrame
      tone="progress"
      icon={status === "IN_PROGRESS" ? <Wrench className="size-6" /> : <MapPin className="size-6" />}
      title={LIVE_TITLES[status] ?? "Your visit is under way"}
      action={track}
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

/** The card at the top of the booking page: where the booking is and the one next step. */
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
        <HeroFrame tone="success" icon={<CheckCircle2 className="size-6" />} title="All done">
          <Body>{GROUP_STATUS_MEANING.COMPLETED}</Body>
        </HeroFrame>
      );
    case "replan":
      return (
        <HeroFrame
          tone="warning"
          icon={<RotateCcw className="size-6" />}
          title="We could not fill every visit"
          action={<HeroAction href="/cart" label="Choose a new arrangement" />}
        >
          <p data-testid="recovery-action" className="mt-1 text-sm leading-relaxed text-text-secondary">
            {group.status === "REPLAN_REQUIRED" ? GROUP_STATUS_MEANING.REPLAN_REQUIRED : RECOVERY_LABELS.REPLAN}
          </p>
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
 * that ended has its receipt in the payment card, and never says "nothing has been charged".
 */
function ClosedHero({
  group,
  status,
}: {
  group: BookingGroup;
  status: "CANCELLED" | "EXPIRED" | "FAILED";
}) {
  const isPaid = group.order_id !== null;
  const cart = useCart(!isPaid);
  const canBookAgain = (cart.data?.items?.length ?? 0) > 0;

  const action = isPaid || cart.isPending ? null : canBookAgain ? (
    <div className="flex flex-col items-center gap-2 sm:items-start">
      <HeroAction href="/checkout" label="Pick a new time" />
      <p className="text-xs text-text-muted">
        Same service and address. Nothing is charged until you confirm.
      </p>
    </div>
  ) : (
    <HeroAction href="/catalog" label="Browse services" />
  );

  return (
    <HeroFrame tone="neutral" icon={<X className="size-6" />} title={CLOSED_TITLES[status]} action={action}>
      {isPaid ? null : <Body>{GROUP_STATUS_MEANING[status]}</Body>}
    </HeroFrame>
  );
}

/** Requested → Professional found → Paid → Done, with the step in progress marked. */
export function ProgressTracker({ step }: { step: number }) {
  return (
    <ol
      aria-label={`Progress: step ${Math.min(step + 1, TRACKER_STEPS.length)} of ${TRACKER_STEPS.length}`}
      className="flex rounded-card border border-line bg-surface px-2 py-3"
    >
      {TRACKER_STEPS.map((label, index) => {
        const isDone = index < step;
        const isCurrent = index === step;
        return (
          <li
            key={label}
            aria-current={isCurrent ? "step" : undefined}
            className="flex min-w-0 flex-1 flex-col items-center"
          >
            <div className="flex w-full items-center">
              <span
                className={cn(
                  "h-0.5 flex-1",
                  index === 0 ? "bg-transparent" : index <= step ? "bg-[#EA580C]" : "bg-line",
                )}
              />
              <span
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full border-2",
                  isDone
                    ? "border-[#EA580C] bg-[#EA580C] text-white"
                    : isCurrent
                      ? "border-[#EA580C] bg-surface"
                      : "border-line bg-surface",
                )}
                aria-hidden
              >
                {isDone ? <span className="text-[10px] font-bold">✓</span> : null}
                {isCurrent ? <span className="size-2 rounded-full bg-[#EA580C]" /> : null}
              </span>
              <span
                className={cn(
                  "h-0.5 flex-1",
                  index === TRACKER_STEPS.length - 1 ? "bg-transparent" : index < step ? "bg-[#EA580C]" : "bg-line",
                )}
              />
            </div>
            <span
              className={cn(
                "mt-1.5 text-center text-[11px] sm:text-xs",
                isDone || isCurrent ? "font-semibold text-navy-950" : "text-text-muted",
              )}
            >
              {label}
              {isDone ? <span className="sr-only"> (done)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

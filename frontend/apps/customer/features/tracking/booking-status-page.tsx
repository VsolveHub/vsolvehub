"use client";

import { ApiRequestError, request, type Schemas } from "@vsolve/api-client";
import { Badge, Button, EmptyState, ErrorState, Spinner, buttonStyles } from "@vsolve/ui";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { getApiClient } from "@/lib/api/browser";
import { SUPPORT } from "@/lib/support";

type TrackedBooking = Schemas["TrackedBooking"];
type Stage = TrackedBooking["visits"][number]["stage"];
type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "action";

/** How the page words each stage the server sends (`carts.tracking.VisitStage`). */
const STAGE_COPY: Record<Stage, { label: string; tone: Tone; detail: string }> = {
  AWAITING_PAYMENT: {
    label: "Waiting for payment",
    tone: "warning",
    detail: "Your professional is holding this time. Pay to confirm the booking.",
  },
  FINDING_PROFESSIONAL: {
    label: "Finding your professional",
    tone: "info",
    detail: "We are finding a professional for this visit and will tell you as soon as one is booked.",
  },
  BOOKED: {
    label: "Booked",
    tone: "success",
    detail: "Your professional will come in the arrival window above. We will tell you when they set off.",
  },
  LATE: {
    label: "Running late",
    tone: "danger",
    detail: "Your professional has not started yet. You can wait, reschedule for free, or cancel for a full refund.",
  },
  ON_THE_WAY: { label: "On the way", tone: "action", detail: "Your professional has set off. Keep your phone close." },
  ARRIVED: {
    label: "Arrived",
    tone: "action",
    detail: "Your professional is at your door. Share the start code from your booking when you are ready.",
  },
  IN_PROGRESS: { label: "Work in progress", tone: "action", detail: "The work has started." },
  WORK_DONE: {
    label: "Work done",
    tone: "warning",
    detail: "Your professional has finished. Check the work and confirm it, or tell us if something is wrong.",
  },
  COMPLETED: { label: "Completed", tone: "success", detail: "This visit is done. Thank you for booking." },
  UNDER_REVIEW: { label: "Under review", tone: "warning", detail: "Our team is looking into this visit and will contact you." },
  CANCELLED: { label: "Cancelled", tone: "neutral", detail: "This visit is cancelled. Any refund due has been started." },
};

const DATE = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const TIME = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

function describeWindow(startsAt: string, windowMinutes: number): string {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + windowMinutes * 60_000);
  return `${DATE.format(start)} · ${TIME.format(start)} – ${TIME.format(end)}`;
}

/**
 * A booking's public status page: `https://www.vsolvehub.com/t/<code>`, the link in every WhatsApp
 * and SMS about it. Works signed out, like a courier tracking link, and shows only what those
 * messages already said: each visit, its time, where it stands and the professional's first name.
 * Managing the booking goes through the signed-in booking page. The installed app opens these
 * links itself; this page is for everyone else.
 */
export function BookingStatusPage({ code }: { code: string }) {
  const status = useQuery({
    queryKey: ["booking-status-link", code],
    queryFn: () => request(() => getApiClient().GET("/api/v1/track/{code}/", { params: { path: { code } } })),
    refetchInterval: 60_000,
    retry: (count, error) => !(error instanceof ApiRequestError && error.status === 404) && count < 2,
  });

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-8">
      <h1 className="text-2xl font-extrabold text-navy-900">Your booking</h1>
      {status.isPending ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : status.isError ? (
        status.error instanceof ApiRequestError && status.error.status === 404 ? (
          <EmptyState
            title="This link has expired"
            description="Booking links work until a week after the booking ends. Your bookings are always in your account."
          />
        ) : (
          <ErrorState
            title="We could not load this booking"
            message="Check your connection and try again."
            actionLabel="Try again"
            onAction={() => void status.refetch()}
          />
        )
      ) : (
        <>
          {status.data.visits.map((visit, index) => {
            const stage = STAGE_COPY[visit.stage];
            return (
              <section key={`${visit.starts_at}-${index}`} className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
                <Badge tone={stage.tone} className="self-start">
                  {stage.label}
                </Badge>
                <h2 className="text-base font-bold text-navy-900">{visit.service}</h2>
                <p className="text-sm text-text-secondary">{describeWindow(visit.starts_at, visit.arrival_window_minutes)}</p>
                {visit.professional_first_name ? (
                  <p className="text-sm text-text-secondary">
                    Your professional: <span className="font-semibold text-text">{visit.professional_first_name}</span>
                  </p>
                ) : null}
                <p className="text-xs leading-relaxed text-text-muted">{stage.detail}</p>
              </section>
            );
          })}
          <Link href={`/bookings/${status.data.booking_group_id}`} className={buttonStyles({ size: "lg", className: "w-full" })}>
            Manage this booking
          </Link>
        </>
      )}
      {SUPPORT.phone ? (
        <Button variant="outline" onClick={() => window.open(SUPPORT.phone!.telHref, "_self")}>
          Call support
        </Button>
      ) : null}
    </main>
  );
}

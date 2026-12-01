import type { Schemas } from "@vsolve/api-client";

export type TrackedBooking = Schemas["TrackedBooking"];
export type VisitStage = TrackedBooking["visits"][number]["stage"];

type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "action";

/**
 * How the status page words each stage the server sends (`carts.tracking.VisitStage`). The label is
 * the chip; the detail says what happens next, so nobody has to ask.
 */
export const STAGE_COPY: Record<VisitStage, { label: string; tone: Tone; detail: string }> = {
  AWAITING_PAYMENT: {
    label: "Waiting for payment",
    tone: "warning",
    detail: "Your professional is holding this time. Pay to confirm the booking.",
  },
  FINDING_PROFESSIONAL: {
    label: "Finding your professional",
    tone: "info",
    detail: "We are finding a professional for this visit. We will tell you as soon as one is booked.",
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
  ON_THE_WAY: {
    label: "On the way",
    tone: "action",
    detail: "Your professional has set off. Keep your phone close.",
  },
  ARRIVED: {
    label: "Arrived",
    tone: "action",
    detail: "Your professional is at your door. Share the start code from the app when you are ready.",
  },
  IN_PROGRESS: { label: "Work in progress", tone: "action", detail: "The work has started." },
  WORK_DONE: {
    label: "Work done",
    tone: "warning",
    detail: "Your professional has finished. Check the work and confirm it, or tell us if something is wrong.",
  },
  COMPLETED: { label: "Completed", tone: "success", detail: "This visit is done. Thank you for booking." },
  UNDER_REVIEW: {
    label: "Under review",
    tone: "warning",
    detail: "Our team is looking into this visit and will contact you.",
  },
  CANCELLED: {
    label: "Cancelled",
    tone: "neutral",
    detail: "This visit is cancelled. Any refund due has been started.",
  },
  NEEDS_YOUR_CHOICE: {
    label: "Your professional cannot come",
    tone: "danger",
    detail: "Pick a new time for free, or get a full refund. Log in to choose. If you do not choose, we refund you in full automatically.",
  },
};

/** "9:45 am", in India time. */
export function clockTime(iso: string): string {
  return TIME.format(new Date(iso));
}

const DATE = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "Asia/Kolkata",
});
const TIME = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Kolkata",
});

/** "Tue, 1 Dec · 9:00 am – 10:00 am": the day and the arrival window, in India time. */
export function describeWindow(startsAt: string, windowMinutes: number): string {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + windowMinutes * 60_000);
  return `${DATE.format(start)} · ${TIME.format(start)} – ${TIME.format(end)}`;
}

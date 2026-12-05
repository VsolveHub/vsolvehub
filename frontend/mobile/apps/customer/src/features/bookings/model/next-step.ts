// Ported from frontend/apps/customer/features/bookings/model/next-step.ts
import type { Schemas } from "@vsolve/api-client";
import { formatMoney } from "@vsolve/mobile-ui";

import { canShowVisitFeedback } from "@/features/ratings/view/visit-feedback-form";
import {
  canRequestStartOtp,
  canRespondToCompletion,
  isChoosingAfterHandBack,
  type Visit,
} from "@/features/visit/queries";
import { bookingGroupHref, bookingVisitHref } from "@/lib/routes";

import { formatBookingTime, formatBookingWhen } from "../view/booking-format";
import type { BookingGroup, FulfilmentUnit } from "../queries";
import { bookingPhase, canPay, isPaidGroup } from "./booking-phase";

/**
 * What the customer has to do next on a booking, most urgent first.
 *
 * Every step is read from what the server sent: the group, the visit read for each paid visit,
 * and the ratings read (`can_rate`). Nothing here decides whether an action is allowed; it only
 * decides which honest line to show and where it leads.
 */
export type NextStepCode =
  | "START_CODE"
  | "WAIT_ANSWER"
  | "CONFIRM_WORK"
  | "HAND_BACK_CHOICE"
  | "PAY"
  | "REPLAN"
  | "RATE";

/** Most urgent first. The bar shows the first step. */
const PRIORITY: readonly NextStepCode[] = [
  "START_CODE",
  "WAIT_ANSWER",
  "CONFIRM_WORK",
  "HAND_BACK_CHOICE",
  "PAY",
  "REPLAN",
  "RATE",
];

export type NextStep = {
  readonly code: NextStepCode;
  readonly href: string;
  /** The professional's name, or null when the server sent none. */
  readonly name: string | null;
  /** 1-based visit number when the booking has several visits; null for one visit or a group step. */
  readonly visitNumber: number | null;
  /** A server instant the words mention (`arrive_by`, `customer_choice_until`), or null. */
  readonly at: string | null;
  /** The amount to pay (PAY only): the sum of the visit totals the server sent. */
  readonly total: Schemas["Money"] | null;
};

export type NextStepInput = {
  readonly group: BookingGroup;
  /** The visit read for each paid visit, by `booking_id`. Missing while it loads. */
  readonly visits: Readonly<Record<string, Visit | undefined>>;
  /** The ratings read's `can_rate` for each completed visit, by `booking_id`. Missing while it loads. */
  readonly canRate: Readonly<Record<string, boolean | undefined>>;
  /** The payment hold has run out (the view's server countdown). */
  readonly holdEnded: boolean;
};

export function nextSteps({ group, visits, canRate, holdEnded }: NextStepInput): NextStep[] {
  const steps: NextStep[] = [];
  const paid = isPaidGroup(group);
  const units = [...group.units].sort((a, b) => a.position - b.position);
  const several = units.length > 1;

  units.forEach((unit, index) => {
    const bookingId = unit.booking_id;
    if (!paid || bookingId === null) return;
    const visit = visits[bookingId];
    const base = {
      href: bookingVisitHref(group.id, bookingId),
      name: professionalName(unit, visit),
      visitNumber: several ? index + 1 : null,
      at: null,
      total: null,
    };

    if (visit && canRequestStartOtp(visit)) steps.push({ ...base, code: "START_CODE" });
    const pending = visit?.more_time.pending ?? null;
    if (pending) steps.push({ ...base, code: "WAIT_ANSWER", at: pending.arrive_by });
    // Until the visit read arrives, the group read's status is all there is.
    const confirmWork = visit ? canRespondToCompletion(visit) : unit.booking_status === "COMPLETION_SUBMITTED";
    if (confirmWork) steps.push({ ...base, code: "CONFIRM_WORK" });
    if (visit && isChoosingAfterHandBack(visit)) {
      // The server sends no name while it looks for someone else.
      steps.push({ ...base, code: "HAND_BACK_CHOICE", name: null, at: visit.customer_choice_until });
    }
    const completed = canShowVisitFeedback({
      bookingId,
      isPaid: paid,
      unitStatus: unit.status,
      bookingStatus: unit.booking_status,
    });
    if (completed && canRate[bookingId] === true) steps.push({ ...base, code: "RATE" });
  });

  const groupStep = { href: bookingGroupHref(group.id), name: null, visitNumber: null, at: null, total: null };
  if (canPay(group) && !holdEnded) {
    steps.push({
      ...groupStep,
      code: "PAY",
      href: `${bookingGroupHref(group.id)}/pay`,
      total: {
        amount_paise: group.units.reduce((sum, unit) => sum + unit.total.amount_paise, 0),
        currency: group.units[0]?.total.currency ?? "INR",
      },
    });
  }
  if (bookingPhase(group).kind === "replan") steps.push({ ...groupStep, code: "REPLAN", href: "/cart" });

  // Stable sort: within one code, visits keep their order.
  return steps.sort((a, b) => PRIORITY.indexOf(a.code) - PRIORITY.indexOf(b.code));
}

/**
 * The words for one step. `countdownText` is the view's `useServerCountdown(holdDeadline(group))`
 * display, used by PAY only; null leaves the time out rather than inventing one.
 */
export function nextStepText(step: NextStep, countdownText: string | null): string {
  const prefix = step.visitNumber !== null ? `Visit ${step.visitNumber} · ` : "";
  return prefix + words(step, countdownText);
}

function words(step: NextStep, countdownText: string | null): string {
  const name = step.name;
  switch (step.code) {
    case "START_CODE":
      return `${name ?? "Your professional"} is at your door. Share code`;
    case "WAIT_ANSWER": {
      const by = step.at !== null ? ` by ${formatBookingTime(step.at)}` : " later";
      return `${name ?? "Your professional"} can come${by}. Wait?`;
    }
    case "CONFIRM_WORK":
      return name !== null ? `Check ${name}'s work & confirm` : "Check the work & confirm";
    case "HAND_BACK_CHOICE":
      return step.at !== null ? `Choose a new time by ${formatBookingWhen(step.at)}` : "Choose a new time";
    case "PAY": {
      const amount = step.total !== null ? ` ${formatMoney(step.total.amount_paise)}` : "";
      return countdownText !== null ? `Pay${amount} within ${countdownText}` : `Pay${amount} to confirm`;
    }
    case "REPLAN":
      return "Pick a new time for your visits";
    case "RATE":
      return name !== null ? `Rate your visit with ${name}` : "Rate your visit";
  }
}

function professionalName(unit: FulfilmentUnit, visit: Visit | undefined): string | null {
  const name = visit?.partner_display_name ?? unit.professional?.display_name ?? null;
  return name !== null && name.trim() !== "" ? name : null;
}

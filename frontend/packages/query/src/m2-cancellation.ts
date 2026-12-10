/**
 * Calling off a project request or a managed project (A5), as the website and the app both
 * decide and word it. Crew bookings (A3) have their own booking-fee cancel.
 *
 * Django decides everything: whether it happens at once or waits for the professional, and what
 * money comes back. These are only the rules for what a screen offers and says. The hooks live in
 * each app's `queries.ts`.
 */
import type { Schemas } from "@vsolve/api-client";

import { m2QueryKeys } from "./m2-keys";

export type RequirementCancellation = Schemas["RequirementCancellation"];

export const CUSTOMER_CANCEL_REASON = "customer_cancelled";

/** Under the requirement's own key, so anything that refreshes the request refreshes this too. */
export function cancellationQueryKey(requirementId: string) {
  return [...m2QueryKeys.requirements.detail(requirementId), "cancellation"] as const;
}

/** The read answers `{}` when no cancellation is open. */
export function readLiveCancellation(body: unknown): RequirementCancellation | null {
  if (typeof body !== "object" || body === null) return null;
  return "id" in body && "status" in body ? (body as RequirementCancellation) : null;
}

/** A project can be called off until the work is being wrapped up. */
export function isProjectCancellable(engagementStatus: string): boolean {
  return ["PENDING_START", "ACTIVE", "DISPUTED"].includes(engagementStatus);
}

/** A sent request can be called off while it is open. A draft was never sent. */
export function isRequestCancellable(requirementStatus: string): boolean {
  return requirementStatus !== "DRAFT" && !requirementStatus.startsWith("CLOSED");
}

export type CancellationSubject = "request" | "project";

export const CUSTOMER_CANCEL_COPY: Record<
  CancellationSubject,
  { action: string; title: string; consequence: string; confirm: string }
> = {
  request: {
    action: "Cancel request",
    title: "Cancel this request?",
    consequence:
      "Money for visits that have not happened comes back to you. If a professional has already confirmed a visit, the request stays open until the cancellation is confirmed.",
    confirm: "Yes, cancel request",
  },
  project: {
    action: "Cancel project",
    title: "Cancel this project?",
    consequence:
      "Work stops. Money you paid for work you have not approved comes back to you. Money for approved work and materials does not. If your professional has your contact details or has started work, they are asked to agree first.",
    confirm: "Yes, cancel project",
  },
};

/** What the Customer is told while a cancellation is open. */
export function customerCancellationNotice(
  cancellation: Pick<RequirementCancellation, "status" | "actor_role">,
  subject: CancellationSubject,
): string {
  if (cancellation.status === "DISPUTED") {
    return `Our team is reviewing the cancellation. Your ${subject} stays open until they decide.`;
  }
  if (cancellation.status === "AWAITING_CONFIRMATION") {
    if (cancellation.actor_role !== "CUSTOMER") {
      return "Your professional asked to cancel. Contact support to answer.";
    }
    // Before a project exists there is nobody with a screen to agree on.
    return subject === "project"
      ? "Cancellation sent. We have asked your professional to agree. Until then your project stays open."
      : "Cancellation sent. A professional already has your details, so your request stays open until it is confirmed. Contact support if you need it sooner.";
  }
  return "Your cancellation is being processed.";
}

/** The professional is asked to answer only a cancellation the Customer started. */
export function awaitsPartnerAnswer(
  cancellation: Pick<RequirementCancellation, "status" | "actor_role">,
): boolean {
  return cancellation.status === "AWAITING_CONFIRMATION" && cancellation.actor_role === "CUSTOMER";
}

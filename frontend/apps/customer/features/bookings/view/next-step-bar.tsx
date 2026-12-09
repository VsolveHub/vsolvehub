"use client";

import { useQueries } from "@tanstack/react-query";
import { useServerCountdown } from "@vsolve/query";
import { cn } from "@vsolve/ui";
import { AlertCircle, ChevronRight, Star } from "lucide-react";
import Link from "next/link";

import { ratingsQuery } from "@/features/ratings/queries";
import { canShowVisitFeedback } from "@/features/ratings/view/visit-feedback-form";
import { visitQuery, type Visit } from "@/features/visit/queries";

import { holdDeadline, isPaidGroup } from "../model/booking-phase";
import { nextStepText, nextSteps } from "../model/next-step";
import type { BookingGroup } from "../queries";

/**
 * One line at the top of the booking page: the most urgent thing the customer has to do, and a
 * link to the exact place to do it. Nothing to do renders nothing.
 *
 * The visit and ratings reads are the same cached queries the page's cards and the feedback
 * dialog already use, so the bar adds no requests and no polling of its own.
 */
export function NextStepBar({ group }: { readonly group: BookingGroup }) {
  const paid = isPaidGroup(group);
  const bookingIds = group.units
    .map((unit) => unit.booking_id)
    .filter((id): id is string => paid && id !== null);
  const rateable = group.units
    .filter((unit) =>
      canShowVisitFeedback({
        bookingId: unit.booking_id,
        isPaid: paid,
        unitStatus: unit.status,
        bookingStatus: unit.booking_status,
      }),
    )
    .map((unit) => unit.booking_id)
    .filter((id): id is string => id !== null);

  const visitReads = useQueries({ queries: bookingIds.map((id) => visitQuery(id)) });
  const ratingReads = useQueries({ queries: rateable.map((id) => ratingsQuery("booking", id, true)) });
  const countdown = useServerCountdown(holdDeadline(group), 1000);

  const visits: Record<string, Visit | undefined> = {};
  bookingIds.forEach((id, index) => {
    visits[id] = visitReads[index]?.data;
  });
  const canRate: Record<string, boolean | undefined> = {};
  rateable.forEach((id, index) => {
    canRate[id] = ratingReads[index]?.data?.can_rate;
  });

  const steps = nextSteps({ group, visits, canRate, holdEnded: countdown?.isExpired === true });
  const first = steps[0];
  if (!first) return null;

  const text = nextStepText(first, countdown && !countdown.isExpired ? countdown.display : null);
  const more = steps.length - 1;
  const quiet = first.code === "RATE";
  const Icon = quiet ? Star : AlertCircle;

  return (
    <Link
      href={first.href}
      aria-label={more > 0 ? `${text}, and ${more} more to do` : text}
      data-testid="next-step-bar"
      className={cn(
        "flex min-h-12 w-full items-center gap-3 rounded-card border px-4 py-3 text-sm font-semibold leading-snug",
        "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        quiet
          ? "border-line bg-surface-sunken text-text hover:bg-surface-sunken/80"
          : "border-warning-line bg-warning-surface text-warning-text hover:brightness-[0.98]",
      )}
    >
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      {more > 0 ? (
        <span aria-hidden className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-text">
          +{more}
        </span>
      ) : null}
      <ChevronRight className="size-5 shrink-0" aria-hidden />
    </Link>
  );
}

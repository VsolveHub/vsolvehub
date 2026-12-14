"use client";

import { realDays } from "@vsolve/query";
import { cn } from "@vsolve/ui";
import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";

import { stageHref } from "@/lib/routes";
import type { StageView } from "../adapters";

/**
 * The A3 days as chips — one per shift-day, each linking to that day's controls.
 *
 * The state on each chip is decided once in the adapter from the engagement's
 * own `shift_summary` (contract 1.49.0), so this row and the Partner app's read
 * the same day the same way. A stage without a summary — an older record — shows
 * its date and nothing else rather than a state this screen guessed.
 */
export function DayChips({
  engagementId,
  days,
  className,
  layout = "chips",
}: {
  engagementId: string;
  days: readonly StageView[];
  className?: string;
  layout?: "chips" | "rows";
}) {
  const real = realDays(days);
  if (real.length === 0) return null;

  return (
    <ol className={cn(layout === "rows" ? "grid list-none gap-2 p-0" : "flex list-none gap-2 overflow-x-auto p-0 pb-1", className)}>
      {real.map((day) => (
        <li key={day.stageId} className="shrink-0">
          <DayChip engagementId={engagementId} day={day} layout={layout} />
        </li>
      ))}
    </ol>
  );
}

export function DayChip({ engagementId, day, layout = "chips" }: { engagementId: string; day: StageView; layout?: "chips" | "rows" }) {
  const chip = day.shiftSummary?.chip ?? null;
  const state = chip?.state ?? null;

  if (layout === "rows") {
    const date = day.scheduledDate ? new Date(`${day.scheduledDate}T00:00:00Z`) : null;
    const validDate = date !== null && !Number.isNaN(date.getTime());
    return (
      <Link href={stageHref(engagementId, day.stageId)} className="group block min-w-0 overflow-hidden rounded-xl border border-line bg-[#faf9f6] sm:flex sm:items-center transition-colors hover:border-line-strong hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
        <span className="flex min-w-0 flex-1 items-center gap-3 p-3 sm:p-4">
        <span aria-hidden className="grid w-11 shrink-0 overflow-hidden rounded-lg border border-line bg-surface text-center">
          {validDate ? <>
            <span className="bg-surface-sunken py-1 text-[9px] font-semibold uppercase tracking-wider text-text-muted">{new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(date)}</span>
            <span className="py-1 text-xl font-semibold text-text">{date.getUTCDate()}</span>
          </> : <CalendarDays className="m-3 size-5 text-text-muted" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold leading-5 text-text">{day.scheduledOn ?? "Date to be confirmed"}</span>
          <span className="text-xs text-text-secondary">{day.label}</span>
        {chip !== null ? <span className={cn(
          "break-words text-xs leading-5",
          state === "paid" || state === "reached" ? "text-success-text" : state === "disputed" ? "text-danger-text" : chip.needsYou ? "font-medium text-warning-text" : "text-text-secondary",
        )}> &middot; {state === "pay_today" && day.shiftSummary?.presentCount != null ? `${day.shiftSummary.presentCount} of ${day.shiftSummary.expectedCount} workers \u00b7 Payment due` : state === "reached" ? "Arrived" : state === "crew_not_named" ? "Crew not assigned yet" : chip.label}</span> : null}
        </span>
        </span>
        <span className="flex min-h-11 items-center justify-between gap-3 border-t border-line bg-surface/60 px-3 text-xs font-semibold text-text-link sm:shrink-0 sm:border-0 sm:bg-transparent sm:px-4">
          View day details <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden />
        </span>
      </Link>
    );
  }

  return (
    <Link
      href={stageHref(engagementId, day.stageId)}
      className={cn(
        "min-h-14 rounded-lg border px-3 py-2 transition-colors duration-fast hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
        "flex min-w-[8.5rem] flex-col justify-center",
        state === "paid" ? "border-success-line bg-success-surface" : null,
        state === "disputed" ? "border-danger-line bg-danger-surface" : null,
        chip?.needsYou ? "border-line bg-surface-sunken" : null,
        state === null || (!chip?.needsYou && state !== "paid" && state !== "disputed")
          ? "border-line bg-surface"
          : null,
      )}
    >
      <span className="text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-text-muted">
        {day.label}
      </span>
      <span className="text-sm font-semibold text-text">{day.scheduledOn ?? "Date to be confirmed"}</span>
      {chip !== null ? (
        <span
          className={cn(
            "text-xs font-medium",
            "mt-0.5",
            state === "paid" ? "text-success-text" : null,
            state === "disputed" ? "text-danger-text" : null,
            chip.needsYou ? "text-text-secondary" : null,
            !chip.needsYou && state !== "paid" && state !== "disputed" ? "text-text-secondary" : null,
          )}
        >
          {chip.state === "crew_not_named" ? "Crew assignment pending" : chip.label}
        </span>
      ) : (
        <span className="mt-0.5 text-xs font-semibold text-text-secondary">{day.amountLabel}</span>
      )}
    </Link>
  );
}

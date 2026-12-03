"use client";

import { Badge, ErrorState } from "@vsolve/ui";
import { ChevronRight, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { useOperationsCases } from "@/features/cases/queries";
import { useKillSwitches } from "@/features/kill-switches/queries";
import { useServiceAreas } from "@/features/m2-rate-cards/queries";

/* -------------------------------------------------------------------------- */
/* Emergency banner                                                            */
/* -------------------------------------------------------------------------- */

const SCOPE_LABELS: Record<string, string> = {
  NOTIFICATIONS: "All notifications",
  SMS: "SMS",
  WHATSAPP: "WhatsApp",
  VOICE: "Voice calls",
  PUSH: "Push notifications",
  PAYMENTS: "Payment collection",
  PAYOUTS: "Partner payouts",
  DISPATCH: "Partner dispatch",
  SERVICE_AREA: "A service area",
  SERVICE: "A service",
  M2_PURCHASES: "Crew and project purchases",
};

/** Shown only while something is switched off, because then nothing else on the page matters. */
export function KillSwitchBanner() {
  const switches = useKillSwitches();
  const areas = useServiceAreas();
  const engaged = (switches.data ?? []).filter((entry) => entry.is_engaged);
  const areaName = new Map((areas.data ?? []).map((area) => [area.slug, area.name]));
  const describe = (entry: { scope: string; target: string }) =>
    entry.scope === "SERVICE_AREA" && entry.target
      ? `bookings in ${areaName.get(entry.target) ?? entry.target} stopped`
      : entry.scope === "SMS"
        ? "SMS notifications are stopped across OTP & booking alerts"
        : `${SCOPE_LABELS[entry.scope] ?? entry.scope} stopped`;
  if (engaged.length === 0) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger-line bg-danger-surface px-4 py-3 text-danger-text shadow-card"
    >
      <span
        aria-hidden
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-danger-line bg-surface text-danger-text shadow-2xs"
      >
        <TriangleAlert className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="font-bold">
          {engaged.length === 1 ? "1 kill switch active:" : `${engaged.length} kill switches active:`}
        </span>{" "}
        {engaged.map(describe).join(", ")}.
      </span>
      <Link
        href="/operations/kill-switches"
        className="inline-flex shrink-0 items-center rounded-control border border-danger-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-text shadow-2xs transition-colors hover:border-danger-text hover:bg-surface-hover"
      >
        Review switches
      </Link>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* My cases                                                                    */
/* -------------------------------------------------------------------------- */

const SEVERITY_TONE: Record<string, "danger" | "warning" | "info" | "neutral"> = {
  URGENT: "danger",
  HIGH: "danger",
  NORMAL: "warning",
  LOW: "info",
};

const MY_CASES_SHOWN = 5;

/** The operator's own open cases, soonest deadline first. The full queue is one click away. */
export function MyCases() {
  const mine = useOperationsCases({ owner: "me", overdue: false });
  const rows = (mine.data?.pages.flatMap((page) => page.results) ?? [])
    .filter((row) => row.status !== "RESOLVED" && row.status !== "CANCELLED")
    .sort((left, right) => Date.parse(left.due_at) - Date.parse(right.due_at));

  // Nothing to show is nothing to say: the section appears only once the operator owns open cases.
  if (!mine.isError && (mine.isPending || rows.length === 0)) return null;

  return (
    <section
      aria-labelledby="mine-heading"
      className="min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-card transition-shadow duration-200"
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-3.5 pt-4 sm:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 id="mine-heading" className="text-[15px] font-semibold tracking-tight text-text">
              My cases
            </h2>
            {rows.length > 0 ? (
              <span className="inline-flex items-center rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs font-semibold tabular-nums text-text-secondary">
                {rows.length}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-text-secondary">Soonest deadline first</p>
        </div>
        <Link href="/operations/cases" className="shrink-0 whitespace-nowrap text-xs font-semibold text-text-link hover:underline">
          Open the case queue →
        </Link>
      </div>
      {mine.isError ? (
        <div className="border-t border-line p-4">
          <ErrorState
            severity="warning"
            title="Your cases could not be loaded"
            message="Nothing is shown here rather than a partial list."
            actionLabel="Try again"
            onAction={() => void mine.refetch()}
          />
        </div>
      ) : (
        <>
          <ul className="divide-y divide-line border-t border-line">
            {rows.slice(0, MY_CASES_SHOWN).map((row) => (
              <li key={row.id}>
                <Link
                  href="/operations/cases"
                  className={`group flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover sm:flex-nowrap sm:px-5 ${
                    row.is_overdue ? "bg-danger-surface/30" : ""
                  }`}
                >
                  <Badge tone={SEVERITY_TONE[row.severity] ?? "neutral"} className="shrink-0">
                    {row.severity}
                  </Badge>
                  <span className="min-w-[10rem] flex-1 truncate text-sm font-medium text-text">{row.summary}</span>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs tabular-nums ${
                      row.is_overdue
                        ? "border-danger-line bg-danger-surface font-semibold text-danger-text"
                        : "border-line bg-surface-sunken text-text-secondary"
                    }`}
                  >
                    {row.is_overdue ? "Overdue" : "Due"}{" "}
                    {new Date(row.due_at).toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="hidden h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-text sm:block"
                  />
                </Link>
              </li>
            ))}
          </ul>
          {rows.length > MY_CASES_SHOWN ? (
            <div className="border-t border-line bg-surface-sunken/50 px-4 py-2.5 text-xs text-text-secondary sm:px-5">
              {rows.length - MY_CASES_SHOWN} more in the case queue.
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

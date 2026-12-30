"use client";

import { useCurrentSession } from "@vsolve/query";
import { Badge, ErrorState, Skeleton, formatMoney } from "@vsolve/ui";
import {
  Calendar,
  ChevronRight,
  IndianRupee,
  RotateCcw,
  Search,
  ToggleLeft,
  UserCheck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useCaseQueueSummary } from "@/features/cases/queries";
import { useShortcutLabel } from "@/features/session/quick-search";
import { type OperationsCoverageLiteArea, useCoverageLite } from "@/features/coverage/queries";
import { type ApplicantTrack, useApplicationQueue } from "@/features/partner-review/queries";
import { getApiClient } from "@/lib/api/browser";

import { AttentionStrip, useAttentionItems } from "./attention";
import {
  OVERVIEW_SUBTITLES,
  PERIOD_LABELS,
  PREVIOUS_WINDOW_LABELS,
  periodRanges,
  totalBookings,
  type HomePeriod,
} from "./home-model";
import { KillSwitchBanner, MyCases } from "./home-view";
import { useDashboardAggregates } from "./queries";

type Aggregate = Record<string, unknown> | undefined;
type Tone = "warning" | "info" | "success" | "danger" | "neutral";

function num(data: Aggregate, key: string): number {
  const value = data?.[key];
  return typeof value === "number" ? value : 0;
}

function categoriesOf(data: Aggregate): Record<string, { bookings?: number; revenue_paise?: number }> {
  const value = data?.categories;
  return value && typeof value === "object" ? (value as Record<string, { bookings?: number }>) : {};
}

const CARD = "rounded-card border border-line bg-surface shadow-card transition-shadow duration-200";
const CARD_TITLE = "text-[15px] font-semibold tracking-tight text-text";
const CARD_LINK = "inline-flex min-h-10 items-center shrink-0 whitespace-nowrap text-xs font-semibold text-text-link hover:underline sm:min-h-0";

/* -------------------------------------------------------------------------- */
/* Business overview strip                                                    */
/* -------------------------------------------------------------------------- */

interface KpiCardProps {
  label: string;
  value: string;
  footnote: ReactNode;
  href: string;
  icon: LucideIcon;
  iconClassName?: string;
  loading: boolean;
}

function KpiCard({ label, value, footnote, href, icon: Icon, iconClassName, loading }: KpiCardProps) {
  return (
    <Link
      href={href}
      className="group flex min-h-[120px] min-w-0 flex-col justify-between rounded-card border border-line bg-surface p-4 shadow-card transition-all hover:border-line-strong hover:bg-surface-hover/50 focus-visible:bg-surface-hover sm:p-5"
    >
      <span className="flex items-center justify-between gap-3">
        <span
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors ${
            iconClassName ?? "bg-surface-sunken text-text-secondary group-hover:text-text"
          }`}
        >
          <Icon aria-hidden className="h-4 w-4" />
        </span>
        <span className="text-right text-xs font-medium text-text-secondary">{label}</span>
      </span>
      {loading ? (
        <div className="mt-4 space-y-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-3.5 w-28" />
        </div>
      ) : (
        <div className="mt-4">
          <span
            className="block text-[28px] font-bold leading-none tracking-tight text-text tabular-nums sm:text-[30px]"
            data-numeric
          >
            {value}
          </span>
          <span className="mt-2 block truncate text-xs text-text-secondary">{footnote}</span>
        </div>
      )}
    </Link>
  );
}

const PERIODS: HomePeriod[] = ["today", "7d", "30d"];

function PeriodToggle({ value, onChange }: { value: HomePeriod; onChange: (next: HomePeriod) => void }) {
  return (
    <div
      role="group"
      aria-label="Period"
      className="inline-flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto overflow-y-hidden rounded-control bg-surface-sunken/80 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {PERIODS.map((period) => {
        const active = period === value;
        return (
          <button
            key={period}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(period)}
            className={`min-h-10 shrink-0 whitespace-nowrap rounded-[6px] px-3 py-1 text-xs transition-all sm:min-h-8 ${
              active
                ? "bg-surface font-semibold text-text shadow-card"
                : "font-medium text-text-secondary hover:text-text"
            }`}
          >
            {PERIOD_LABELS[period]}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Quick actions                                                              */
/* -------------------------------------------------------------------------- */

const QUICK_ACTIONS: { label: string; hint: string; href: string; icon: LucideIcon }[] = [
  { label: "Find a booking", hint: "Search visits, status & assignment", href: "/operations/home-services", icon: Search },
  { label: "Refund a payment", hint: "Order-level & visit refunds", href: "/finance", icon: RotateCcw },
  { label: "Credit a customer's wallet", hint: "Goodwill credits & adjustments", href: "/operations/loyalty", icon: Wallet },
  { label: "Approve partners", hint: "Review pending KYC & trades", href: "/operations/partners?mode=review", icon: UserCheck },
  { label: "Kill switches", hint: "Pause SMS, payouts or bookings", href: "/operations/kill-switches", icon: ToggleLeft },
];

function QuickActions() {
  const shortcut = useShortcutLabel();
  return (
    <section aria-labelledby="quick-heading" className={`flex h-full min-w-0 flex-col overflow-hidden ${CARD}`}>
      <div className="px-4 pb-3.5 pt-4 sm:px-5">
        <h2 id="quick-heading" className={CARD_TITLE}>
          Quick actions
        </h2>
        <p className="mt-0.5 text-xs text-text-secondary">Common operator workflows</p>
      </div>
      <ul className="flex flex-1 flex-col divide-y divide-line border-t border-line">
        {QUICK_ACTIONS.map(({ label, hint, href, icon: Icon }) => (
          <li key={label} className="flex flex-1 flex-col">
            <Link
              href={href}
              className="group flex min-h-[60px] flex-1 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover sm:gap-3.5 sm:px-5"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-sunken text-text-secondary transition-colors group-hover:border-selected-line group-hover:bg-selected-surface group-hover:text-text-link">
                <Icon aria-hidden className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-text">{label}</span>
                <span className="block truncate text-xs text-text-secondary">{hint}</span>
              </span>
              <ChevronRight
                aria-hidden
                className="h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-text"
              />
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-line bg-surface-sunken/50 px-4 py-3 text-xs text-text-secondary sm:px-5">
        <span>Jump to any screen</span>
        <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-text-muted shadow-2xs">
          {shortcut}
        </kbd>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Partner applications card                                                  */
/* -------------------------------------------------------------------------- */

const TRACK_LABELS: Record<ApplicantTrack, string> = {
  SERVICES: "Technician",
  STAY_HOST: "Property host",
  RENTAL_OWNER: "Rental owner",
  EMPLOYER: "Employer",
  RIDE_CAPTAIN: "Ride captain",
  SHARED_DRIVER: "Car owner",
};

const APPLICATIONS_SHOWN = 3;
/** The queue is cursor-paged; read this many pages so the counts and "oldest" are real, not page one's. */
const MAX_QUEUE_PAGES = 10;

/**
 * Every open application, not just the first page. Keeps fetching until the queue ends or
 * `MAX_QUEUE_PAGES` is reached; `truncated` is true only in the second case, so a "+" is shown
 * only when there really is more.
 */
function useAllApplications() {
  const queue = useApplicationQueue();
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = queue;
  const loadedPages = queue.data?.pages.length ?? 0;

  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && loadedPages > 0 && loadedPages < MAX_QUEUE_PAGES) {
      void fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, loadedPages, fetchNextPage]);

  const rows = useMemo(() => queue.data?.pages.flatMap((page) => page.results) ?? [], [queue.data]);
  return {
    queue,
    rows,
    truncated: Boolean(hasNextPage) && loadedPages >= MAX_QUEUE_PAGES,
    settling: Boolean(hasNextPage) && loadedPages < MAX_QUEUE_PAGES,
  };
}
/** A submitted application waiting this many days is flagged. */
const STALE_AFTER_DAYS = 5;
const HOUR_MS = 3_600_000;

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1] ?? "") : "";
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

function areaInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((part) => /[A-Za-z]/.test(part));
  if (words.length >= 2) {
    return `${words[0]!.charAt(0)}${words[words.length - 1]!.charAt(0)}`.toUpperCase();
  }
  const clean = (words[0] ?? name).replace(/[^A-Za-z0-9]/g, "");
  return (clean.slice(0, 2) || "?").toUpperCase();
}

function ageInDays(submittedAt: string | null, nowMs: number): number | null {
  if (!submittedAt) return null;
  const timestamp = Date.parse(submittedAt);
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, Math.floor((nowMs - timestamp) / (24 * HOUR_MS)));
}

function formatSubmittedMeta(
  submittedAt: string | null,
  status: string,
  nowMs: number,
): { text: string; stale: boolean } {
  if (status === "UNDER_REVIEW") return { text: "Under review", stale: false };
  if (status === "CHANGES_REQUIRED") return { text: "Changes asked", stale: false };
  if (!submittedAt) return { text: "Submitted", stale: false };

  const timestamp = Date.parse(submittedAt);
  if (Number.isNaN(timestamp)) return { text: "Submitted", stale: false };

  const diffHours = Math.max(0, Math.floor((nowMs - timestamp) / HOUR_MS));
  if (diffHours < 1) return { text: "Submitted just now", stale: false };
  if (diffHours < 24) return { text: `Submitted ${diffHours}h ago`, stale: false };
  if (diffHours < 48) return { text: "Submitted yesterday", stale: false };

  const days = Math.floor(diffHours / 24);
  return { text: `${days} days waiting`, stale: days >= STALE_AFTER_DAYS };
}

export function PartnerApplications({ nowMs }: { nowMs: number }) {
  const { queue, rows: allRows, truncated: hasMore } = useAllApplications();
  const session = useCurrentSession(getApiClient());
  const myId = session.data?.user?.id ?? null;

  const sorted = useMemo(
    () =>
      [...allRows].sort((left, right) => {
        const a = Date.parse(left.submitted_at ?? left.updated_at);
        const b = Date.parse(right.submitted_at ?? right.updated_at);
        return a - b;
      }),
    [allRows],
  );
  const rows = sorted.slice(0, APPLICATIONS_SHOWN);

  const awaiting = allRows.filter((row) => row.status === "SUBMITTED").length;
  const underReview = allRows.filter((row) => row.status === "UNDER_REVIEW").length;
  const changesAsked = allRows.filter((row) => row.status === "CHANGES_REQUIRED").length;
  const moreCount = Math.max(0, allRows.length - rows.length);
  const oldestDays = sorted
    .filter((row) => row.status === "SUBMITTED")
    .map((row) => ageInDays(row.submitted_at, nowMs))
    .find((days): days is number => days !== null);
  const showFooter = !queue.isPending && !queue.isError && allRows.length > 0;

  return (
    <section aria-labelledby="applications-heading" className={`flex h-full min-w-0 flex-col overflow-hidden ${CARD}`}>
      <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 id="applications-heading" className={CARD_TITLE}>
            Partner applications
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            {queue.isPending
              ? "Checking review queue…"
              : allRows.length > 0
                ? `${allRows.length}${hasMore ? "+" : ""} open · ${awaiting} awaiting first review`
                : "No applications waiting"}
          </p>
        </div>
        <Link href="/operations/partners?mode=review" className={CARD_LINK}>
          Review all →
        </Link>
      </div>

      {!queue.isPending && !queue.isError && allRows.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 px-4 pb-3.5 min-[420px]:grid-cols-3 sm:gap-2.5 sm:px-5">
          <Link
            href="/operations/partners?mode=review"
            className="min-w-0 rounded-control border border-line bg-surface-sunken/70 px-3 py-2.5 transition-all hover:border-line-strong hover:bg-surface"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary sm:text-xs">
              {awaiting > 0 ? (
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-text" />
              ) : null}
              <span className="truncate">Awaiting</span>
            </span>
            <span className="mt-0.5 block text-base font-bold leading-tight text-text tabular-nums sm:text-lg" data-numeric>
              {awaiting}
            </span>
            <span className="block truncate text-xs text-text-muted">first review</span>
          </Link>

          <Link
            href="/operations/partners?mode=review"
            className="min-w-0 rounded-control border border-line bg-surface-sunken/70 px-3 py-2.5 transition-all hover:border-line-strong hover:bg-surface"
          >
            <span className="block truncate text-xs font-medium text-text-secondary sm:text-xs">
              In review
            </span>
            <span className="mt-0.5 block text-base font-bold leading-tight text-text tabular-nums sm:text-lg" data-numeric>
              {underReview}
            </span>
            <span className="block truncate text-xs text-text-muted">claimed</span>
          </Link>

          <Link
            href="/operations/partners?mode=review"
            className="min-w-0 rounded-control border border-line bg-surface-sunken/70 px-3 py-2.5 transition-all hover:border-line-strong hover:bg-surface"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary sm:text-xs">
              {changesAsked > 0 ? (
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger-text" />
              ) : null}
              <span className="truncate">Need changes</span>
            </span>
            <span className="mt-0.5 block text-base font-bold leading-tight text-text tabular-nums sm:text-lg" data-numeric>
              {changesAsked}
            </span>
            <span className="block truncate text-xs text-text-muted">sent back</span>
          </Link>
        </div>
      ) : null}

      {queue.isError ? (
        <div className="border-t border-line p-4">
          <ErrorState
            severity="warning"
            title="Applications could not be loaded"
            message="Nothing is shown here rather than a partial list."
            actionLabel="Try again"
            onAction={() => void queue.refetch()}
          />
        </div>
      ) : queue.isPending ? (
        <div className="space-y-3 border-t border-line p-5">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : rows.length === 0 ? (
        <p className="border-t border-line px-5 py-6 text-sm text-text-secondary">
          No partner applications are waiting right now.
        </p>
      ) : (
        <ul className="flex flex-1 flex-col divide-y divide-line border-t border-line">
          {rows.map((row) => {
            const isAssignedToMe =
              row.review_assigned_to_id !== null && row.review_assigned_to_id === myId;
            let badge: { label: string; tone: Tone };
            if (row.area_pending) {
              badge = { label: "Area pending", tone: "warning" };
            } else if (isAssignedToMe) {
              badge = { label: "Assigned to you", tone: "success" };
            } else if (row.review_assigned_to_id === null) {
              badge = { label: "Unassigned", tone: "warning" };
            } else if (row.status === "CHANGES_REQUIRED") {
              badge = { label: "Changes asked", tone: "danger" };
            } else {
              badge = { label: "Claimed", tone: "neutral" };
            }

            const trackLabel = TRACK_LABELS[row.track] ?? String(row.track).replace(/_/g, " ");
            const meta = formatSubmittedMeta(row.submitted_at, row.status, nowMs);
            const lead = [trackLabel, row.area_tag].filter(Boolean).join(" · ");

            return (
              <li key={row.id} className="flex flex-1 flex-col">
                <Link
                  href="/operations/partners?mode=review"
                  className="group flex min-h-[60px] flex-1 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover sm:gap-3.5 sm:px-5"
                >
                  <span
                    aria-hidden
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-surface-sunken text-xs font-bold text-text-secondary"
                  >
                    {initialsOf(row.display_name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-text">{row.display_name}</span>
                    <span className="block truncate text-xs text-text-secondary">
                      {lead} ·{" "}
                      <span className={meta.stale ? "font-semibold text-warning-text" : ""}>{meta.text}</span>
                    </span>
                  </span>
                  <Badge tone={badge.tone} className="shrink-0 whitespace-nowrap py-0.5">
                    {badge.label}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {showFooter ? (
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line bg-surface-sunken/50 px-4 py-3 text-xs text-text-secondary sm:px-5">
          <span>
            {moreCount > 0 || hasMore ? `${moreCount}${hasMore ? "+" : ""} more in the queue` : `${allRows.length} in queue`}
          </span>
          {(oldestDays ?? 0) >= 2 ? (
            <span className={`font-semibold ${(oldestDays ?? 0) >= STALE_AFTER_DAYS ? "text-warning-text" : ""}`}>
              Oldest {oldestDays} days
            </span>
          ) : (
            <Link href="/operations/partners?mode=review" className="shrink-0 font-semibold text-text-link hover:underline">
              Open queue →
            </Link>
          )}
        </div>
      ) : null}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Service areas & coverage card                                              */
/* -------------------------------------------------------------------------- */

const AREAS_SHOWN = 3;

function areaPriority(area: OperationsCoverageLiteArea): number {
  if (area.flag === "RED") return 0;
  if (!area.is_accepting_partners) return 1;
  if (area.flag === "AMBER") return 2;
  if (area.turned_away_28d_count > 0) return 3;
  if (area.open_asked_pins_count > 0) return 4;
  if (area.target_partners === null) return 5;
  if (area.flag === "GREEN") return 6;
  return 7;
}

/** Areas needing a supply decision, showing demand leaks, or missing targets surface first. */
function needsAttention(area: OperationsCoverageLiteArea): boolean {
  return areaPriority(area) <= 5;
}

function areaPipelineCount(area: OperationsCoverageLiteArea): number {
  const counts = area.partner_counts;
  if (!counts) return 0;
  return (counts.SUBMITTED ?? 0) + (counts.UNDER_REVIEW ?? 0) + (counts.CHANGES_REQUIRED ?? 0);
}

function areaVisuals(area: OperationsCoverageLiteArea): {
  barClass: string;
  badgeLabel: string;
  badgeTone: Tone;
  pct: number;
} {
  const pct =
    area.target_partners && area.target_partners > 0
      ? Math.min(100, Math.round((area.approved_partners / area.target_partners) * 100))
      : area.approved_partners > 0
        ? 100
        : 0;

  if (area.flag === "RED") {
    return { barClass: "bg-danger-text", badgeLabel: "Short", badgeTone: "danger", pct };
  }
  if (!area.is_accepting_partners) {
    return { barClass: "bg-warning-text", badgeLabel: "Paused", badgeTone: "warning", pct };
  }
  if (area.flag === "AMBER") {
    return { barClass: "bg-warning-text", badgeLabel: "Thin", badgeTone: "warning", pct };
  }
  if (area.target_partners === null) {
    return { barClass: "bg-text-muted", badgeLabel: "No target", badgeTone: "neutral", pct };
  }
  if (area.flag === "GREEN") {
    return { barClass: "bg-success-text", badgeLabel: "Healthy", badgeTone: "success", pct };
  }
  return { barClass: "bg-text-muted", badgeLabel: "Active", badgeTone: "neutral", pct };
}

export function ServiceAreasCoverage() {
  const coverage = useCoverageLite();
  const summary = coverage.data?.summary;

  const { rowsToRender, otherCount, healthyRestCount, noTargetCount, hasProblems, totalAreas } = useMemo(() => {
    const list = [...(coverage.data?.areas ?? [])].sort(
      (a, b) =>
        areaPriority(a) - areaPriority(b) ||
        b.turned_away_28d_count - a.turned_away_28d_count ||
        b.open_asked_pins_count - a.open_asked_pins_count ||
        a.name.localeCompare(b.name),
    );
    const problems = list.filter(needsAttention);
    const visible = problems.length > 0 ? problems.slice(0, AREAS_SHOWN) : list.slice(0, AREAS_SHOWN);
    const visibleIds = new Set(visible.map((area) => area.id));
    const hiddenHealthy = list.filter((area) => !visibleIds.has(area.id) && !needsAttention(area)).length;
    return {
      rowsToRender: visible,
      otherCount: Math.max(0, list.length - visible.length),
      healthyRestCount: hiddenHealthy,
      noTargetCount: list.filter((area) => area.target_partners === null).length,
      hasProblems: problems.length > 0,
      totalAreas: list.length,
    };
  }, [coverage.data]);

  const subtitle = summary
    ? noTargetCount > 0 && summary.red_areas === 0 && summary.amber_areas === 0
      ? `${summary.total_areas} ${summary.total_areas === 1 ? "area" : "areas"} · ${summary.total_areas - noTargetCount} of ${summary.total_areas} targeted`
      : `${summary.green_areas} healthy · ${summary.amber_areas} thin · ${summary.red_areas} short`
    : "Supply health & unmet demand";

  return (
    <section aria-labelledby="areas-heading" className={`flex h-full min-w-0 flex-col overflow-hidden ${CARD}`}>
      <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 id="areas-heading" className={CARD_TITLE}>
            Service areas &amp; coverage
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">{subtitle}</p>
        </div>
        <Link href="/operations/coverage" className={CARD_LINK}>
          Open coverage →
        </Link>
      </div>

      {summary ? (
        <div className="grid grid-cols-1 gap-2 px-4 pb-3.5 min-[420px]:grid-cols-3 sm:gap-2.5 sm:px-5">
          <Link
            href="/operations/partners"
            className="min-w-0 rounded-control border border-line bg-surface-sunken/70 px-3 py-2.5 transition-all hover:border-line-strong hover:bg-surface"
          >
            <span className="block truncate text-xs font-medium text-text-secondary sm:text-xs">
              Live supply
            </span>
            <span className="mt-0.5 block text-base font-bold leading-tight text-text tabular-nums sm:text-lg" data-numeric>
              {summary.total_partners.toLocaleString("en-IN")}
            </span>
            <span className="block truncate text-xs text-text-muted">
              {summary.total_areas} {summary.total_areas === 1 ? "area" : "areas"}
            </span>
          </Link>

          <Link
            href="/operations/coverage"
            className="min-w-0 rounded-control border border-line bg-surface-sunken/70 px-3 py-2.5 transition-all hover:border-line-strong hover:bg-surface"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary sm:text-xs">
              {summary.total_turned_away_28d > 0 ? (
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger-text" />
              ) : null}
              <span className="truncate">Turned away</span>
            </span>
            <span className="mt-0.5 block text-base font-bold leading-tight text-text tabular-nums sm:text-lg" data-numeric>
              {summary.total_turned_away_28d.toLocaleString("en-IN")}
            </span>
            <span className="block truncate text-xs text-text-muted">last 28d</span>
          </Link>

          <Link
            href="/operations/area-requests"
            className="min-w-0 rounded-control border border-line bg-surface-sunken/70 px-3 py-2.5 transition-all hover:border-line-strong hover:bg-surface"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary sm:text-xs">
              {summary.total_open_asked_pins > 0 ? (
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-text" />
              ) : null}
              <span className="truncate">Asked PINs</span>
            </span>
            <span className="mt-0.5 block text-base font-bold leading-tight text-text tabular-nums sm:text-lg" data-numeric>
              {summary.total_open_asked_pins.toLocaleString("en-IN")}
            </span>
            <span className="block truncate text-xs text-text-muted">unmet demand</span>
          </Link>
        </div>
      ) : null}

      {coverage.isError ? (
        <div className="border-t border-line p-4">
          <ErrorState
            severity="warning"
            title="Coverage data could not be loaded"
            message="Nothing is shown here rather than stale counts."
            actionLabel="Try again"
            onAction={() => void coverage.refetch()}
          />
        </div>
      ) : coverage.isPending ? (
        <div className="space-y-3 border-t border-line p-4 sm:p-5">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : totalAreas === 0 ? (
        <p className="border-t border-line px-4 py-6 text-sm text-text-secondary sm:px-5">
          No service areas configured yet.{" "}
          <Link href="/operations/areas" className="font-semibold text-text underline">
            Add a service area
          </Link>
          .
        </p>
      ) : (
        <ul className="flex flex-1 flex-col divide-y divide-line border-t border-line">
          {rowsToRender.map((area) => {
            const visuals = areaVisuals(area);
            const hasTarget = area.target_partners !== null && area.target_partners > 0;
            const gap = area.target_partners !== null ? Math.max(0, area.target_partners - area.approved_partners) : 0;
            const pipeline = areaPipelineCount(area);
            const pinCount = area.postal_codes?.length ?? 0;

            return (
              <li key={area.id} className="flex flex-1 flex-col">
                <Link
                  href="/operations/coverage"
                  className="flex min-h-[60px] flex-1 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover sm:gap-3.5 sm:px-5"
                >
                  <span
                    aria-hidden
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-surface-sunken text-xs font-bold text-text-secondary"
                  >
                    {areaInitials(area.name)}
                  </span>

                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-text">{area.name}</span>
                      {pinCount > 0 ? (
                        <span className="shrink-0 rounded bg-surface-sunken px-1.5 py-0.5 text-xs font-medium tabular-nums text-text-muted">
                          {pinCount} {pinCount === 1 ? "PIN" : "PINs"}
                        </span>
                      ) : null}
                    </span>

                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums text-text-secondary">
                      <span className={hasTarget ? "font-medium text-text" : undefined} data-numeric>
                        {hasTarget
                          ? `${area.approved_partners}/${area.target_partners} partners`
                          : `${area.approved_partners} live`}
                      </span>
                      {gap > 0 ? (
                        <>
                          <span aria-hidden>·</span>
                          <span className="font-semibold text-danger-text">Needs {gap} more</span>
                        </>
                      ) : null}
                      {area.turned_away_28d_count > 0 ? (
                        <>
                          <span aria-hidden>·</span>
                          <span className="font-semibold text-danger-text">
                            {area.turned_away_28d_count} turned away
                          </span>
                        </>
                      ) : null}
                      {area.open_asked_pins_count > 0 ? (
                        <>
                          <span aria-hidden>·</span>
                          <span className="font-semibold text-warning-text">
                            {area.open_asked_pins_count} asked {area.open_asked_pins_count === 1 ? "PIN" : "PINs"}
                          </span>
                        </>
                      ) : null}
                      {pipeline > 0 ? (
                        <>
                          <span aria-hidden>·</span>
                          <span>{pipeline} pipeline</span>
                        </>
                      ) : null}
                    </span>

                    {hasTarget ? (
                      <span aria-hidden className="block h-1 w-full overflow-hidden rounded-full bg-surface-sunken">
                        <span
                          className={`block h-full rounded-full ${visuals.barClass}`}
                          style={{ width: `${visuals.pct}%` }}
                        />
                      </span>
                    ) : null}
                  </span>

                  <Badge tone={visuals.badgeTone} className="shrink-0 whitespace-nowrap py-0.5">
                    {visuals.badgeLabel}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {!coverage.isPending && !coverage.isError && totalAreas > 0 ? (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-line bg-surface-sunken/50 px-4 py-3 text-xs text-text-secondary sm:px-5">
          <span>
            {otherCount > 0 && healthyRestCount === otherCount
              ? `${otherCount} other ${otherCount === 1 ? "area is" : "areas are"} fine`
              : otherCount > 0
                ? `+${otherCount} more ${otherCount === 1 ? "area" : "areas"}`
                : hasProblems
                  ? "Nothing else to check"
                  : `All ${totalAreas} areas meet targets`}
          </span>
          <Link href="/operations/areas" className="shrink-0 whitespace-nowrap font-semibold text-text-link hover:underline">
            {noTargetCount > 0 ? `Set partner targets (${noTargetCount}) →` : "Manage areas →"}
          </Link>
        </div>
      ) : null}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Whole Home workspace                                                       */
/* -------------------------------------------------------------------------- */

export function HomeDashboard({ today: todayProp }: { today?: Date }) {
  const [today, setToday] = useState(() => todayProp ?? new Date());

  // A tab left open overnight must not keep calling yesterday "today": re-read the clock each
  // minute and move only when the calendar day has changed. A fixed `today` (tests) never moves.
  useEffect(() => {
    if (todayProp) return;
    const timer = window.setInterval(() => {
      const now = new Date();
      setToday((previous) => (now.toDateString() === previous.toDateString() ? previous : now));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [todayProp]);
  const [period, setPeriod] = useState<HomePeriod>("7d");

  const { current, previous } = useMemo(() => periodRanges(period, today), [period, today]);

  const overview = useDashboardAggregates("overview", current.start, current.end);
  const categories = useDashboardAggregates("categories", current.start, current.end);
  const categoriesBefore = useDashboardAggregates("categories", previous.start, previous.end);
  const casesSummary = useCaseQueueSummary();
  const applications = useAllApplications();
  const attention = useAttentionItems();

  const loadingAggregates = (q: { isPending: boolean }, prev: { isPending: boolean }) =>
    q.isPending || prev.isPending;

  const bookingsNow = totalBookings(categoriesOf(categories.data));
  const bookingsBefore = totalBookings(categoriesOf(categoriesBefore.data));

  const collected = num(overview.data, "collected_gmv_paise");
  const refunds = num(overview.data, "refunds_paise");
  const holdingPayout = casesSummary.data?.holding_payout ?? 0;

  // The server's own figure or nothing: no quiet swap to a different number from another endpoint.
  const activePartnersRaw = overview.data?.active_partners;
  const activePartners = typeof activePartnersRaw === "number" ? activePartnersRaw : null;
  const appsReady = !applications.queue.isPending && !applications.settling;
  const appsCount = appsReady ? applications.rows.length : null;
  const appsMore = applications.truncated;

  const failed = overview.isError || categories.isError;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Operations Home</h1>

      {/* Emergency banner: only while something is switched off */}
      <KillSwitchBanner />

      {/* Overview: header on canvas, four floating white KPI cards */}
      {failed ? (
        <ErrorState
          severity="warning"
          title="Business figures are unavailable"
          message="No figures are shown rather than wrong ones."
          actionLabel="Try again"
          onAction={() => {
            void overview.refetch();
            void categories.refetch();
            void categoriesBefore.refetch();
          }}
        />
      ) : (
        <section aria-labelledby="overview-heading" className="space-y-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="overview-heading" className="text-lg font-bold tracking-tight text-text">
                Business overview
              </h2>
              <p className="mt-0.5 text-xs text-text-secondary">{OVERVIEW_SUBTITLES[period]}</p>
            </div>
            <PeriodToggle value={period} onChange={setPeriod} />
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Bookings"
              value={bookingsNow.toLocaleString("en-IN")}
              footnote={`${bookingsBefore.toLocaleString("en-IN")} ${PREVIOUS_WINDOW_LABELS[period]}`}
              href="/operations/dashboards/categories"
              icon={Calendar}
              iconClassName="bg-action-surface text-signal-700"
              loading={loadingAggregates(categories, categoriesBefore)}
            />
            <KpiCard
              label="Money collected"
              value={formatMoney(collected, { showPaise: false })}
              footnote="Across all 5 verticals"
              href="/operations/dashboards/overview"
              icon={IndianRupee}
              loading={overview.isPending}
            />
            <KpiCard
              label="Refunds"
              value={formatMoney(refunds, { showPaise: false })}
              footnote={
                holdingPayout > 0 ? (
                  <>
                    <strong className="font-semibold text-text">
                      {holdingPayout} {holdingPayout === 1 ? "payout" : "payouts"}
                    </strong>{" "}
                    held by cases
                  </>
                ) : (
                  "No payouts held"
                )
              }
              href="/finance"
              icon={RotateCcw}
              loading={overview.isPending || casesSummary.isPending}
            />
            <KpiCard
              label="Active partners"
              value={activePartners === null ? "—" : activePartners.toLocaleString("en-IN")}
              footnote={
                appsCount === null ? (
                  "Checking applications…"
                ) : (
                  <>
                    <strong className="font-semibold text-text">
                      {appsCount}
                      {appsMore ? "+" : ""} {appsCount === 1 ? "application" : "applications"}
                    </strong>{" "}
                    open
                  </>
                )
              }
              href="/operations/coverage"
              icon={UserCheck}
              loading={overview.isPending}
            />
          </div>
        </section>
      )}

      {/* Do now: what is waiting, and the tools to deal with it */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <AttentionStrip items={attention.items} loading={attention.loading} />
        <QuickActions />
      </div>

      {/* Supply: applications and coverage */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
        <PartnerApplications nowMs={today.getTime()} />
        <ServiceAreasCoverage />
      </div>

      {/* Personal queue: only when the operator owns open cases */}
      <MyCases />
    </div>
  );
}

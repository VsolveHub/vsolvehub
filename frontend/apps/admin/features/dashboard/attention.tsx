"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { useCaseQueueSummary } from "@/features/cases/queries";
import { useCrewVerificationQueue } from "@/features/crew-verification/queries";
import { useStuckQueues } from "@/features/m2-requests/queries";
import { useCustomItemReviews } from "@/features/m2-work-items/queries";
import {
  fetchOpsRentalBookingsPage,
  fetchOpsRentalDisputes,
  fetchOpsRentalsPage,
  fetchOpsStaysPage,
} from "@/features/moderation/queries";
import { useListingCounts } from "@/features/money/money-tab";
import { useWithdrawals } from "@/features/payouts/queries";

import { useDashboardAggregates } from "./queries";

/** `urgent`: a customer, partner or payment is already waiting late. `review`: a decision queue. */
export type AttentionTone = "urgent" | "review";

export type Item = {
  label: string;
  /** One line on why it matters, shown under the label. */
  hint?: string;
  href: string;
  count: number | null;
  more?: boolean;
  tone?: AttentionTone;
  /** Quiet tag next to the title ("Money"). Urgent and review rows need no tag. */
  badge?: string;
};

/** Rows waiting on a decision. Exported for tests. */
export function pendingReviewCount(rows: { moderation_status?: string; public_state?: string }[]): number {
  return rows.filter((row) => row.moderation_status === "PENDING" || row.public_state === "PENDING_REVIEW").length;
}

/**
 * Only the items with something waiting: urgent ones first, then the busiest, so an empty list
 * means a clear desk. Exported for tests.
 */
export function itemsToShow(items: Item[]): Item[] {
  const rank = (item: Item) => (item.tone === "urgent" ? 0 : 1);
  return items
    .filter((item) => (item.count ?? 0) > 0)
    .sort((a, b) => rank(a) - rank(b) || (b.count ?? 0) - (a.count ?? 0));
}

/** One line for the page header: how much is waiting, urgent work first. Exported for tests. */
export function summariseAttention(items: Item[]): string | null {
  const total = (tone: AttentionTone) =>
    items.filter((item) => (item.tone ?? "review") === tone).reduce((sum, item) => sum + (item.count ?? 0), 0);
  const urgent = total("urgent");
  const review = total("review");
  if (urgent > 0 && review > 0) return `${urgent} urgent ${urgent === 1 ? "item needs" : "items need"} you now · ${review} waiting for review`;
  if (urgent > 0) return `${urgent} urgent ${urgent === 1 ? "item needs" : "items need"} you now`;
  if (review > 0) return `${review} ${review === 1 ? "item" : "items"} waiting for review`;
  return null;
}

const DEFAULT_VISIBLE = 5;

function Row({ item }: { item: Item }) {
  const urgent = item.tone === "urgent";
  const money = item.badge === "Money";
  const dot = urgent && !money ? "bg-danger-text" : "bg-warning-text";
  const countColor = urgent ? (money ? "text-warning-text" : "text-danger-text") : "text-text";

  return (
    <li className="flex flex-1 flex-col">
      <Link
        href={item.href}
        className="group flex min-h-[60px] flex-1 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover sm:gap-3.5 sm:px-5"
      >
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-text">{item.label}</span>
            {item.badge ? (
              <span className="inline-flex items-center rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-text-secondary">
                {item.badge}
              </span>
            ) : null}
          </span>
          {item.hint ? <span className="block truncate text-xs text-text-secondary">{item.hint}</span> : null}
        </span>
        <span className={`shrink-0 text-base font-bold tabular-nums ${countColor}`} data-numeric>
          {item.count}
          {item.more ? "+" : ""}
        </span>
        <ChevronRight
          aria-hidden
          className="h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-text"
        />
      </Link>
    </li>
  );
}

/**
 * Everything waiting on Operations, most urgent first. Counts come from the same endpoints the
 * destination screens use, so they agree with what the operator sees when they click through.
 * Partner applications are not listed here: they have their own panel on the Home screen.
 */
export function useAttentionItems(): { items: Item[]; loading: boolean } {
  const cases = useCaseQueueSummary();
  const lateVisits = useDashboardAggregates("booking");
  const stuck = useStuckQueues();
  const withdrawals = useWithdrawals("PENDING_APPROVAL");
  // True totals by stage, the same counts the Home services filter chips show.
  const visitCounts = useListingCounts("home-services");
  const crew = useCrewVerificationQueue("PENDING");
  const customItems = useCustomItemReviews();
  const rentalListings = useQuery({
    queryKey: ["ops-rentals", "PENDING", "count"],
    queryFn: () => fetchOpsRentalsPage(undefined, "PENDING"),
  });
  const disputes = useQuery({ queryKey: ["ops-rental-disputes"], queryFn: fetchOpsRentalDisputes });
  const deliveryQuotes = useQuery({
    queryKey: ["ops-rental-bookings", "AWAITING_TRANSPORT_QUOTE", "count"],
    queryFn: () => fetchOpsRentalBookingsPage(undefined, { status: "AWAITING_TRANSPORT_QUOTE" }),
  });
  const stays = useQuery({
    queryKey: ["ops-stays", "PENDING", "count"],
    queryFn: () => fetchOpsStaysPage(undefined, "PENDING"),
  });

  const withdrawalsPage = withdrawals.data?.pages[0];
  const overdueVisits = lateVisits.data?.overdue_bookings;
  const stuckRequests = Array.isArray(stuck.data?.queues)
    ? stuck.data.queues.reduce((sum, queue) => sum + queue.depth, 0)
    : null;

  const items = itemsToShow([
    {
      tone: "urgent",
      label: "Visits running late",
      hint: "Start time passed and professional hasn't started",
      href: "/operations/home-services?late=true",
      count: typeof overdueVisits === "number" ? overdueVisits : null,
    },
    {
      tone: "urgent",
      label: "Cases past their deadline",
      hint: "Oldest first in the case queue",
      href: "/operations/cases",
      count: cases.data?.breaching_sla ?? null,
    },
    {
      tone: "urgent",
      badge: "Money",
      label: "Cases holding a partner payout",
      hint: "Settlement frozen pending dispute resolution",
      href: "/operations/cases",
      count: cases.data?.holding_payout ?? null,
    },
    {
      tone: "urgent",
      label: "Visits disputed or needing a new partner",
      hint: "A customer is waiting on Operations",
      href: "/operations/home-services?stage=needs_help",
      count: visitCounts ? (visitCounts.needs_help ?? 0) : null,
    },
    {
      tone: "urgent",
      label: "Stuck crew and project requests",
      hint: "Past a deadline with no next step",
      href: "/operations/requests?tab=requests",
      count: stuckRequests,
    },
    {
      tone: "urgent",
      badge: "Money",
      label: "Partner withdrawals to approve",
      hint: "A partner is waiting for their payout",
      href: "/operations/payouts?tab=withdrawals",
      count: withdrawalsPage ? withdrawalsPage.results.length : null,
      more: Boolean(withdrawalsPage?.next),
    },
    { label: "Crew documents to check", hint: "Pending crew member verification documents", href: "/operations/partners?mode=crew-documents", count: crew.data?.memberships?.length ?? null },
    { label: "Custom work items to review", hint: "Scope additions awaiting rate check", href: "/operations/requests?tab=item-reviews", count: customItems.data?.reviews?.length ?? null },
    {
      label: "Rental listings to review",
      hint: "Equipment listings awaiting moderation",
      href: "/operations/rentals?tab=listings",
      count: Array.isArray(rentalListings.data?.results) ? pendingReviewCount(rentalListings.data.results) : null,
      more: Boolean(rentalListings.data?.next),
    },
    {
      badge: "Money",
      label: "Rental deposit disputes",
      hint: "Deposit claims awaiting an operations decision",
      href: "/operations/rentals?tab=disputes",
      count: Array.isArray(disputes.data) ? disputes.data.filter((row) => row.awaiting_decision).length : null,
    },
    {
      label: "Deliveries waiting for an owner's price",
      hint: "Transport quote pending from equipment owner",
      href: "/operations/rentals?tab=bookings",
      count: deliveryQuotes.data?.results?.length ?? null,
      more: Boolean(deliveryQuotes.data?.next),
    },
    {
      label: "Stay properties to review",
      hint: "New rooms, PGs & hotels awaiting approval",
      href: "/operations/stays?tab=properties",
      count: Array.isArray(stays.data?.results) ? pendingReviewCount(stays.data.results) : null,
      more: Boolean(stays.data?.next),
    },
  ]);

  return { items, loading: cases.isPending };
}

export function AttentionStrip({ items, loading }: { items: Item[]; loading: boolean }): ReactNode {
  const [expanded, setExpanded] = useState(false);

  const hasMore = items.length > DEFAULT_VISIBLE;
  const visibleItems = expanded ? items : items.slice(0, DEFAULT_VISIBLE);

  return (
    <section
      aria-labelledby="attention-heading"
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition-shadow duration-200"
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-3.5 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 id="attention-heading" className="text-[15px] font-semibold tracking-tight text-text">
            Needs your attention
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            {items.length > 0
              ? "Most urgent first"
              : loading
                ? "Checking live queues…"
                : "Nothing waiting on Operations right now"}
          </p>
        </div>
        {hasMore ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="shrink-0 whitespace-nowrap text-xs font-semibold text-text-link hover:underline"
          >
            {expanded ? `Show top ${DEFAULT_VISIBLE}` : `View all ${items.length} →`}
          </button>
        ) : (
          <Link
            href="/operations/cases"
            className="shrink-0 whitespace-nowrap text-xs font-semibold text-text-link hover:underline"
          >
            Open cases →
          </Link>
        )}
      </div>
      {visibleItems.length > 0 ? (
        <>
          <ul className="flex flex-1 flex-col divide-y divide-line border-t border-line">
            {visibleItems.map((item) => (
              <Row key={item.label} item={item} />
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-sunken/50 px-4 py-3 text-xs text-text-secondary sm:px-5">
            <span>
              Showing {visibleItems.length} of {items.length} active {items.length === 1 ? "queue" : "queues"}
            </span>
            <Link href="/operations/cases" className="shrink-0 font-semibold text-text-link hover:underline">
              Open case queue →
            </Link>
          </div>
        </>
      ) : (
        <p className="border-t border-line px-4 py-6 text-sm text-text-secondary sm:px-5">
          {loading ? "Checking every queue…" : "All clear. Nothing is waiting on Operations right now."}
        </p>
      )}
    </section>
  );
}

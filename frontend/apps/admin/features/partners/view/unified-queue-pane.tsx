"use client";

import { useCurrentSession } from "@vsolve/query";
import { Badge, Button, EmptyState, ErrorState, Spinner } from "@vsolve/ui";
import { Filter, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ApplicantTrack, QueueFilters } from "@/features/partner-review/queries";
import { useApplicationQueue } from "@/features/partner-review/queries";
import { getApiClient } from "@/lib/api/browser";

import {
  STATUS_LABELS,
  STATUS_TONES,
  TRACK_BADGE,
  TRACK_OPTIONS,
  formatIstShort,
  getInitials,
} from "../model/unified-meta";

export const QUEUE_FILTER_TABS: { id: string; label: string; filters: QueueFilters }[] = [
  { id: "all", label: "All in-review", filters: {} },
  { id: "unassigned", label: "Unassigned", filters: { unassigned: true } },
  { id: "mine", label: "Mine", filters: { assignedToMe: true } },
  { id: "area_pending", label: "Area pending", filters: { areaPending: true } },
  { id: "SUBMITTED", label: "Submitted", filters: { status: "SUBMITTED" } },
  { id: "UNDER_REVIEW", label: "Under review", filters: { status: "UNDER_REVIEW" } },
  { id: "CHANGES_REQUIRED", label: "Changes req.", filters: { status: "CHANGES_REQUIRED" } },
];

export interface UnifiedQueuePaneProps {
  selectedApplicationId: string | null;
  activeTabId: string;
  onTabChange: (tabId: string) => void;
  track: ApplicantTrack | "";
  onTrackChange: (track: ApplicantTrack | "") => void;
  search: string;
  onSearchChange: (search: string) => void;
  onSelect: (applicationId: string) => void;
  onVisibleIdsChange?: (ids: string[]) => void;
}

export function UnifiedQueuePane({
  selectedApplicationId,
  activeTabId,
  onTabChange,
  track,
  onTrackChange,
  search,
  onSearchChange,
  onSelect,
  onVisibleIdsChange,
}: UnifiedQueuePaneProps) {
  const [typePopoverOpen, setTypePopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const session = useCurrentSession(getApiClient());
  const myId = session.data?.user?.id ?? null;

  const currentTab = QUEUE_FILTER_TABS.find((t) => t.id === activeTabId) ?? QUEUE_FILTER_TABS[0]!;
  const filters: QueueFilters = {
    ...currentTab.filters,
    ...(track ? { track } : {}),
  };
  const queue = useApplicationQueue(filters);

  const allItems = useMemo(
    () => queue.data?.pages.flatMap((page) => page.results) ?? [],
    [queue.data],
  );

  const items = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return allItems;
    return allItems.filter(
      (item) =>
        item.display_name.toLowerCase().includes(term) ||
        (item.area_tag ?? "").toLowerCase().includes(term),
    );
  }, [allItems, search]);

  useEffect(() => {
    onVisibleIdsChange?.(items.map((item) => item.id));
  }, [items, onVisibleIdsChange]);

  useEffect(() => {
    if (!typePopoverOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setTypePopoverOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTypePopoverOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [typePopoverOpen]);

  return (
    <section
      aria-labelledby="queue-title"
      className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card"
    >
      {/* Header + Search + Compact Type Filter + Scrollable Filter Chips */}
      <div className="shrink-0 space-y-2.5 border-b border-line p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 id="queue-title" className="text-sm font-bold text-text">
              Review queue
            </h2>
            <span className="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs font-semibold tabular-nums text-text-secondary">
              {allItems.length}
              {queue.hasNextPage ? "+" : ""}
            </span>
          </div>
          <span className="text-xs text-text-muted">Oldest first</span>
        </div>

        {/* Search + Type Filter Popover */}
        <div ref={popoverRef} className="relative flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              aria-label="Filter queue by applicant, area, or PIN"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Filter by applicant, area, or PIN…"
              className="h-9 w-full rounded-control border border-line bg-canvas pl-8 pr-7 text-xs text-text placeholder:text-text-muted focus:border-navy-700 focus:outline-none"
            />
            {search ? (
              <button
                type="button"
                aria-label="Clear queue search"
                onClick={() => onSearchChange("")}
                className="absolute inset-y-0 right-0 flex items-center pr-2 text-text-muted hover:text-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            aria-expanded={typePopoverOpen}
            aria-haspopup="dialog"
            onClick={() => setTypePopoverOpen((prev) => !prev)}
            className={[
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-xs font-semibold transition-colors",
              typePopoverOpen || track
                ? "border-navy-700 bg-selected-surface text-text-link"
                : "border-line bg-canvas text-text-secondary hover:border-line-strong hover:text-text",
            ].join(" ")}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Type</span>
            {track ? (
              <span className="rounded-full bg-navy-700 px-1.5 text-xs font-bold text-text-inverse">
                1
              </span>
            ) : null}
          </button>

          {typePopoverOpen ? (
            <div
              role="dialog"
              aria-label="Filter by applicant type"
              className="absolute right-0 top-11 z-30 w-64 space-y-2 rounded-card border border-line bg-surface p-3 shadow-raised"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-text">Applicant type</span>
                {track ? (
                  <button
                    type="button"
                    onClick={() => {
                      onTrackChange("");
                      setTypePopoverOpen(false);
                    }}
                    className="text-xs font-semibold text-text-link hover:underline"
                  >
                    Reset
                  </button>
                ) : null}
              </div>

              <div className="grid gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onTrackChange("");
                    setTypePopoverOpen(false);
                  }}
                  className={[
                    "flex items-center justify-between rounded-control px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
                    track === ""
                      ? "bg-navy-900 font-semibold text-text-inverse"
                      : "text-text hover:bg-surface-sunken",
                  ].join(" ")}
                >
                  <span>All applicant types</span>
                  {track === "" ? <span>✓</span> : null}
                </button>
                {TRACK_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      onTrackChange(option.value);
                      setTypePopoverOpen(false);
                    }}
                    className={[
                      "flex items-center justify-between rounded-control px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
                      track === option.value
                        ? "bg-navy-900 font-semibold text-text-inverse"
                        : "text-text hover:bg-surface-sunken",
                    ].join(" ")}
                  >
                    <span>{option.label}</span>
                    {track === option.value ? <span>✓</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Filter Chips */}
        <div
          role="tablist"
          aria-label="Queue filters"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-wrap"
        >
          {QUEUE_FILTER_TABS.map((entry) => {
            const isSelected = activeTabId === entry.id;
            return (
              <button
                key={entry.id}
                role="tab"
                type="button"
                aria-selected={isSelected}
                onClick={() => onTabChange(entry.id)}
                className={[
                  "shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold transition-colors",
                  isSelected
                    ? "bg-navy-900 text-text-inverse"
                    : "border border-line bg-canvas text-text-secondary hover:border-line-strong hover:text-text",
                ].join(" ")}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Queue List */}
      <div className="divide-y divide-line lg:max-h-[640px] lg:overflow-y-auto overscroll-contain">
        {queue.isPending ? (
          <p className="flex items-center gap-2 p-5 text-sm text-text-secondary">
            <Spinner size="sm" />
            Loading the queue…
          </p>
        ) : queue.isError ? (
          <div className="p-4">
            <ErrorState
              title="We could not load the queue"
              message="Nothing has changed. Check your connection and try again."
              actionLabel="Try again"
              onAction={() => void queue.refetch()}
            />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            className="m-4"
            compact
            title={search ? "No matches" : "Queue clear"}
            description={
              search
                ? `No loaded applications matched "${search}".`
                : "No applications match this filter right now."
            }
          />
        ) : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {items.map((item) => {
              const isClaimedByMe =
                item.review_assigned_to_id !== null && item.review_assigned_to_id === myId;
              const isClaimedByOther =
                item.review_assigned_to_id !== null && !isClaimedByMe;
              const isSelected = selectedApplicationId === item.id;

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-current={isSelected ? "true" : undefined}
                    className={[
                      "w-full border-l-[3px] px-3.5 py-3 text-left transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring",
                      isSelected
                        ? "border-l-navy-700 bg-selected-surface"
                        : "border-l-transparent bg-surface hover:bg-surface-hover",
                    ].join(" ")}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        aria-hidden
                        className="mt-0.5 grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] border border-line bg-surface-sunken text-xs font-extrabold tracking-wide text-text-secondary"
                      >
                        {getInitials(item.display_name)}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate text-sm font-bold text-text">
                            {item.display_name}
                          </span>
                          {isClaimedByMe ? (
                            <Badge tone="success" className="shrink-0">
                              Yours
                            </Badge>
                          ) : isClaimedByOther ? (
                            <Badge tone="neutral" className="shrink-0">
                              Claimed
                            </Badge>
                          ) : (
                            <Badge tone="info" className="shrink-0">
                              Unassigned
                            </Badge>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <Badge tone={STATUS_TONES[item.status] ?? "neutral"}>
                            {STATUS_LABELS[item.status] ?? item.status}
                          </Badge>
                          <Badge tone="neutral">
                            {TRACK_BADGE[item.track] ?? item.track}
                          </Badge>
                          {item.area_pending ? <Badge tone="warning">Area pending</Badge> : null}
                          {(item.area_tag ?? "").startsWith("Ready") ? (
                            <Badge tone="success">PIN ready</Badge>
                          ) : null}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                          <span className="truncate">{item.area_tag ?? "Area not tagged"}</span>
                          {item.submitted_at ? (
                            <time
                              dateTime={item.submitted_at}
                              className="shrink-0 tabular-nums"
                            >
                              {formatIstShort(item.submitted_at)}
                            </time>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {queue.hasNextPage ? (
          <div className="border-t border-line p-3">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => void queue.fetchNextPage()}
              loading={queue.isFetchingNextPage}
            >
              Load more applications
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

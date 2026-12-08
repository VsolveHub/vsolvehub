"use client";

import { friendlyErrorMessage, queueRecoveryAction, usePagedList } from "@vsolve/query";
import { Badge, Button, Card, EmptyState, cn, formatMoney } from "@vsolve/ui";
import { AlertTriangle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useStuckQueues } from "@/features/m2-requests/queries";
import { useListingCounts } from "@/features/money/money-tab";
import {
  InlineSearchInput,
  ListActionCell,
  ListCardFooter,
  ListCell,
  ListColumnHeader,
  ListContactCell,
  ListLoadingSkeleton,
  ListRow,
  ListStatusCell,
  ListTitleCell,
  stageTabStyles,
} from "@/features/shared/list-toolbar";
import { useDebounced } from "@/features/shared/use-debounced";

import {
  ARCHETYPE_LABEL,
  REQUEST_GROUPS,
  REQUEST_STATUS_LABEL,
  fetchWorkforceRequestsPage,
  type RequestGroupKey,
  type StuckQueueCode,
  type WorkforceArchetype,
  type WorkforceRequestRow,
} from "../queries";

const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

const REQUEST_GRID_COLS =
  "xl:grid-cols-[minmax(0,1.85fr)_minmax(0,0.95fr)_minmax(0,1.15fr)_minmax(0,0.95fr)_minmax(0,0.75fr)_minmax(0,1fr)_5.25rem]";

function day(value: string | null | undefined): string {
  return value ? DAY.format(new Date(value)) : "—";
}

function statusTone(status: string): "success" | "warning" | "danger" | "info" | "neutral" {
  if (status === "CLOSED_COMPLETE") return "success";
  if (status === "ENGAGED" || status === "SELECTED") return "info";
  if (status.startsWith("CLOSED_")) return "neutral";
  return "warning";
}

function RequestRow({ row }: { row: WorkforceRequestRow }) {
  const archetype = row.archetype as WorkforceArchetype;
  const href = `/operations/requests/${row.id}`;
  const hasValue = typeof row.engagement_total_paise === "number";

  return (
    <ListRow gridCols={REQUEST_GRID_COLS} className="xl:!py-5">
      <ListTitleCell href={href} title={row.service_name} area={row.area} id={row.id} />

      <ListCell label="Timeline">
        <p className="text-xs leading-relaxed text-text-secondary lg:text-[13px]">
          Asked {day(row.submitted_at ?? row.created_at)}
          {row.requested_start ? (
            <span className="block text-text-muted">Wanted {day(row.requested_start)}</span>
          ) : null}
        </p>
      </ListCell>

      <ListContactCell label="Customer" name={row.customer_name} phone={row.customer_phone} />

      <ListCell label="Vendor">
        <p
          className={cn(
            "break-words text-sm xl:text-[13px]",
            row.vendor_display_name ? "font-medium text-text" : "text-text-muted",
          )}
        >
          {row.vendor_display_name ?? "Not chosen yet"}
        </p>
      </ListCell>

      <ListCell label="Agreed value" className="xl:text-right">
        <p
          data-numeric
          className={cn(
            "text-sm tabular-nums xl:text-[13px]",
            hasValue ? "font-semibold text-text" : "text-text-muted",
          )}
        >
          {hasValue ? formatMoney(row.engagement_total_paise as number) : "—"}
        </p>
      </ListCell>

      <ListStatusCell>
        <Badge tone="neutral">{ARCHETYPE_LABEL[archetype] ?? row.archetype}</Badge>
        <Badge tone={statusTone(row.status)}>
          {REQUEST_STATUS_LABEL[row.status] ?? row.status}
        </Badge>
      </ListStatusCell>

      <ListActionCell href={href} noun="request" />
    </ListRow>
  );
}

/** What clears each stuck queue, in an operator's words. An unknown action shows its code. */
const RECOVERY_LABEL: Record<string, string> = {
  rematch: "rematch it",
  close_expired: "close it as expired",
  release_offer_hold: "release the offer hold",
  reconcile_payment: "reconcile the payment",
  lapse_to_operations: "hand the cancellation to Operations",
};

const KIND_OPTIONS = [
  { value: "", label: "All types" },
  { value: "A3_TIME_BLOCK", label: ARCHETYPE_LABEL.A3_TIME_BLOCK },
  { value: "A5_CUSTOM_PROJECT", label: ARCHETYPE_LABEL.A5_CUSTOM_PROJECT },
] as const;

/**
 * Every crew and project request, newest first, searchable and filtered on the server. Opening
 * one goes to its timeline, where rematch, deadline, reclassification and refund review live.
 *
 * The stuck queues are a filter here, not a tab of their own: the old tab showed only how deep
 * each queue was, and opening one meant pasting a request id.
 */
export function WorkforceRequests() {
  const params = useSearchParams();
  const [group, setGroup] = useState<RequestGroupKey>("open");
  // `?stuck=` opens one queue from a link. It is only trusted once the server has listed that
  // queue (below); until then, and for an unknown code, it is ignored.
  const [requestedStuck, setStuck] = useState<string | null>(() => params.get("stuck") || null);
  const [archetype, setArchetype] = useState<WorkforceArchetype | "">("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const counts = useListingCounts("workforce");
  const queues = useStuckQueues();
  const stuckQueues = (queues.data?.queues ?? []).filter((queue) => queue.depth > 0);
  const selectedQueue =
    (queues.data?.queues ?? []).find((queue) => queue.code === requestedStuck) ?? null;
  const stuck = selectedQueue ? (selectedQueue.code as StuckQueueCode) : null;
  // A linked queue is still being checked: do not fire a list request with an unverified code.
  const checkingStuck = requestedStuck !== null && queues.isPending;
  const recovery = selectedQueue ? queueRecoveryAction(selectedQueue) : null;

  // A stuck queue already means "open and past a deadline", so it replaces the stage filter.
  const groupFilters = stuck ? {} : (REQUEST_GROUPS.find((entry) => entry.key === group)?.filters ?? {});
  const filters = {
    ...groupFilters,
    stuck: stuck ?? undefined,
    archetype: archetype || undefined,
    q: q || undefined,
  };
  const requests = usePagedList(
    ["ops-workforce-requests", filters],
    (cursor) => fetchWorkforceRequestsPage(cursor, filters),
    { enabled: !checkingStuck },
  );
  const rows = requests.items;
  const hasFilters = Boolean(stuck || archetype || search.trim() || group !== "open");
  // Stage counts are totals for the whole queue; with a search or kind on they would not match
  // the list underneath, so they are hidden rather than shown wrong.
  const showCounts = !q && !archetype && !stuck;

  const clearAllFilters = () => {
    setStuck(null);
    setArchetype("");
    setSearch("");
    setGroup("open");
  };

  return (
    <section aria-label="Requests" className="flex flex-col">
      <Card padding="none" className="overflow-hidden">
        {/* Unified Toolbar: Stage pills + Kind segmented control + Inline search */}
        <div className="flex flex-col gap-3 border-b border-line bg-surface p-4 sm:px-5">
          <div className="flex min-w-0 flex-col gap-4">
            <div
              role="group"
              aria-label="Requests by stage"
              className="flex min-w-0 flex-wrap items-center gap-1 border-b border-line pb-4"
            >
              {REQUEST_GROUPS.map((entry) => {
                const count = showCounts ? counts?.[entry.key] : undefined;
                const selected = !stuck && group === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    aria-pressed={selected}
                    className={stageTabStyles(selected)}
                    onClick={() => {
                      setStuck(null);
                      setGroup(entry.key);
                    }}
                  >
                    <span>{entry.label}</span>
                    {typeof count === "number" ? (
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 tabular-nums text-xs font-semibold",
                          selected ? "bg-white/15 text-white" : "bg-surface-sunken text-text-secondary",
                        )}
                      >
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="group"
                aria-label="Kind of request"
                className="inline-flex w-full shrink-0 rounded-control border border-line bg-surface-sunken p-0.5 sm:w-auto"
              >
                {KIND_OPTIONS.map((option) => {
                  const selected = archetype === option.value;
                  return (
                    <button
                      key={option.value || "all"}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setArchetype(option.value)}
                      className={cn(
                        "flex-1 whitespace-nowrap rounded-[6px] px-3 py-1.5 text-xs font-semibold transition-colors min-h-11 sm:flex-none lg:min-h-8",
                        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                        selected
                          ? "bg-surface text-text shadow-card font-bold"
                          : "text-text-secondary hover:text-text",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              <InlineSearchInput
                label="Search requests"
                placeholder="Customer, vendor, or request id…"
                value={search}
                onChange={setSearch}
                onClear={() => setSearch("")}
                className="w-full sm:w-80"
              />
            </div>
          </div>

          {/* Integrated Stuck Queue Banner */}
          {stuckQueues.length > 0 || stuck ? (
            <div className="flex flex-col gap-1.5 rounded-control border border-warning-line bg-warning-surface px-3 py-2.5">
              <div
                role="group"
                aria-label="Stuck requests"
                className="flex flex-wrap items-center gap-2"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-warning-text">
                  <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  Stuck:
                </span>
                {stuckQueues.map((queue) => {
                  const selected = stuck === queue.code;
                  return (
                    <button
                      key={queue.code}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setStuck(selected ? null : (queue.code as StuckQueueCode))
                      }
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-control border px-2.5 py-1 lg:min-h-8 text-xs font-semibold transition-colors",
                        selected
                          ? "border-warning-text bg-warning-text text-text-inverse"
                          : "border-warning-line bg-surface text-warning-text hover:border-warning-text/60",
                      )}
                    >
                      <span>{queue.queue_label}</span>
                      <span className="tabular-nums opacity-75">{queue.depth}</span>
                    </button>
                  );
                })}
                {stuck ? (
                  <button
                    type="button"
                    className="ml-auto inline-flex min-h-11 shrink-0 items-center whitespace-nowrap text-xs font-semibold text-text-link hover:underline lg:min-h-0"
                    onClick={() => setStuck(null)}
                  >
                    Show all requests
                  </button>
                ) : null}
              </div>
              {selectedQueue ? (
                <p className="text-xs text-text-secondary">
                  {recovery
                    ? `Open a request to ${RECOVERY_LABEL[recovery] ?? recovery}.`
                    : "No automatic fix for these. Open each request and decide what happens next."}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Desktop Column Header */}
        <ListColumnHeader gridCols={REQUEST_GRID_COLS}>
          <span>Request</span>
          <span>Timeline</span>
          <span>Customer</span>
          <span>Vendor</span>
          <span className="text-right">Agreed value</span>
          <span>Type &amp; status</span>
          <span className="sr-only">Action</span>
        </ListColumnHeader>

        {/* Body States */}
        {requests.isLoading || checkingStuck ? (
          <ListLoadingSkeleton label="Loading requests…" />
        ) : requests.error ? (
          <p role="alert" className="px-4 py-5 text-sm text-danger-text sm:px-5">
            {friendlyErrorMessage(requests.error)}
          </p>
        ) : rows.length === 0 ? (
          <EmptyState
            compact
            title="No requests"
            description="Crew and project requests matching these filters appear here."
            className="rounded-none border-0 py-10"
            action={
              hasFilters ? (
                <Button size="sm" variant="outline" onClick={clearAllFilters}>
                  Reset filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => (
              <RequestRow key={row.id} row={row} />
            ))}
          </ul>
        )}

        {/* Footer count & pagination */}
        {!requests.isLoading && !requests.error && rows.length > 0 ? (
          <ListCardFooter
            count={rows.length}
            noun="request"
            pluralNoun="requests"
            query={q}
            hasMore={requests.hasMore}
            loadingMore={requests.loadingMore}
            onLoadMore={requests.loadMore}
          />
        ) : null}
      </Card>
    </section>
  );
}

"use client";

import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import { Badge, Button, Card, EmptyState, cn, formatMoney } from "@vsolve/ui";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useListingCounts } from "@/features/money/money-tab";
import {
  DATE_FIELD_INPUT,
  DATE_FIELD_LABEL,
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
import { VISIT_STATUS_LABEL } from "@/features/visits/queries";

import {
  STATUS_GROUPS,
  fetchHomeBookingsPage,
  groupFromParam,
  statusForGroup,
  type HomeBookingRow,
  type StatusGroupKey,
} from "../queries";

const WHEN = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "info" | "neutral"> = {
  CONFIRMED: "info",
  EN_ROUTE: "info",
  ARRIVED: "warning",
  IN_PROGRESS: "warning",
  COMPLETION_SUBMITTED: "warning",
  COMPLETED: "success",
  PARTIALLY_COMPLETED: "success",
  DISPUTED: "danger",
  RECOVERY_REQUIRED: "danger",
  ABORTED: "neutral",
  CANCELLED: "neutral",
};

const BOOKING_GRID_COLS =
  "xl:grid-cols-[minmax(0,1.85fr)_minmax(0,1.05fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.7fr)_minmax(0,1.1fr)_5rem]";

function BookingRow({ row }: { row: HomeBookingRow }) {
  const href = `/operations/visits?id=${row.id}`;
  const title = row.services.join(", ") || "Home service visit";

  return (
    <ListRow
      gridCols={BOOKING_GRID_COLS}
      className={row.is_late ? "border-l-2 border-l-danger-text bg-danger-surface/20" : undefined}
    >
      <ListTitleCell href={href} title={title} area={row.area} id={row.id} />

      <ListCell label="Scheduled">
        <p
          className={cn(
            "text-xs leading-relaxed lg:text-[13px]",
            row.is_late ? "font-semibold text-danger-text" : "text-text-secondary",
          )}
        >
          {WHEN.format(new Date(row.scheduled_start))}
        </p>
      </ListCell>

      <ListContactCell label="Customer" name={row.customer_name} phone={row.customer_phone} />
      <ListContactCell
        label="Partner"
        name={row.partner_display_name}
        phone={row.partner_phone}
        emptyText="Not assigned"
      />

      <ListCell label="Visit price" className="xl:text-right">
        <p data-numeric className="text-sm font-semibold text-text tabular-nums xl:text-[13px]">
          {formatMoney(row.total_paise)}
        </p>
      </ListCell>

      <ListStatusCell>
        {row.is_late ? <Badge tone="danger">Running late</Badge> : null}
        {row.payout_hold ? <Badge tone="warning">Payout on hold</Badge> : null}
        {row.needs_redispatch ? <Badge tone="warning">Needs a partner</Badge> : null}
        <Badge tone={STATUS_TONE[row.status] ?? "neutral"}>
          {VISIT_STATUS_LABEL[row.status] ?? row.status}
        </Badge>
      </ListStatusCell>

      <ListActionCell href={href} noun="visit" />
    </ListRow>
  );
}

/**
 * Every home-service visit, newest first, searchable and filtered on the server. Opening one goes
 * to the visit page, where the partner can be swapped or the visit started.
 */
export function HomeBookings() {
  // `?stage=` and `?late=true` let the home page open this list already filtered.
  const params = useSearchParams();
  const [group, setGroup] = useState<StatusGroupKey>(() => groupFromParam(params.get("stage")));
  const [late, setLate] = useState(() => params.get("late") === "true");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const q = useDebounced(search.trim());
  const counts = useListingCounts("home-services");

  const filters = { status: statusForGroup(group), q, late, dateFrom, dateTo };
  const bookings = usePagedList(["ops-home-bookings", filters], (cursor) =>
    fetchHomeBookingsPage(cursor, {
      status: filters.status || undefined,
      q: q || undefined,
      late,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
  );
  const rows = bookings.items;
  const hasFilters = Boolean(group || late || search.trim() || dateFrom || dateTo);
  // The stage counts are totals for the whole queue; with a search or dates on they would not
  // match the list underneath, so they are hidden rather than shown wrong.
  const showCounts = !q && !dateFrom && !dateTo;

  const resetFilters = () => {
    setGroup("");
    setLate(false);
    setSearch("");
    setDateFrom("");
    setDateTo("");
  };

  return (
    <section aria-label="Visits" className="flex flex-col">
      <Card padding="none" className="overflow-hidden">
        {/* Unified Toolbar: Stage pills + Search + Compact Date Range */}
        <div className="flex flex-col gap-3 border-b border-line bg-surface p-4 sm:px-5">
          <div role="group" aria-label="Visits by stage" className="flex min-w-0 flex-wrap items-center gap-1">
            {STATUS_GROUPS.map((entry) => {
              const count = showCounts ? counts?.[entry.key === "" ? "total" : entry.key] : undefined;
              const selected = group === entry.key && !late;
              return (
                <button
                  key={entry.key || "all"}
                  type="button"
                  aria-pressed={selected}
                  className={stageTabStyles(selected)}
                  onClick={() => {
                    setLate(false);
                    setGroup(entry.key);
                  }}
                >
                  <span>{entry.label}</span>
                  {typeof count === "number" ? (
                    <span
                      className={cn(
                        "tabular-nums text-xs font-bold",
                        selected ? "opacity-80" : "text-text-muted",
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={late}
              className={stageTabStyles(late, "danger")}
              onClick={() => {
                setGroup("");
                setLate((value) => !value);
              }}
            >
              Running late
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto] lg:items-center">
            <InlineSearchInput
              label="Search visits"
              placeholder="Customer or partner name, phone, or booking id…"
              value={search}
              onChange={setSearch}
              onClear={() => setSearch("")}
              className="sm:col-span-2 lg:col-span-1 lg:max-w-md"
            />

            <label className={DATE_FIELD_LABEL}>
              <span className="shrink-0 font-semibold text-text-muted">From</span>
              <input
                type="date"
                aria-label="Visit from"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(event) => {
                  const next = event.target.value;
                  setDateFrom(next);
                  // A range that ends before it starts matches nothing: pull the end date back.
                  if (next && dateTo && next > dateTo) setDateTo(next);
                }}
                className={DATE_FIELD_INPUT}
              />
            </label>

            <label className={DATE_FIELD_LABEL}>
              <span className="shrink-0 font-semibold text-text-muted">To</span>
              <input
                type="date"
                aria-label="Visit to"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) => {
                  const next = event.target.value;
                  setDateTo(next);
                  if (next && dateFrom && next < dateFrom) setDateFrom(next);
                }}
                className={DATE_FIELD_INPUT}
              />
            </label>

            {dateFrom || dateTo ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                className="justify-self-start text-xs"
              >
                Clear dates
              </Button>
            ) : null}
          </div>
        </div>

        {/* Desktop Column Header */}
        <ListColumnHeader gridCols={BOOKING_GRID_COLS}>
          <span>Booking</span>
          <span>Scheduled</span>
          <span>Customer</span>
          <span>Partner</span>
          <span className="text-right">Visit price</span>
          <span>Status</span>
          <span className="sr-only">Action</span>
        </ListColumnHeader>

        {/* Body States */}
        {bookings.isLoading ? (
          <ListLoadingSkeleton label="Loading visits…" />
        ) : bookings.error ? (
          <p role="alert" className="px-4 py-5 text-sm text-danger-text sm:px-5">
            {friendlyErrorMessage(bookings.error)}
          </p>
        ) : rows.length === 0 ? (
          <EmptyState
            compact
            title="No visits"
            description="Visits matching these filters appear here."
            className="rounded-none border-0 py-10"
            action={
              hasFilters ? (
                <Button size="sm" variant="outline" onClick={resetFilters}>
                  Reset filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => (
              <BookingRow key={row.id} row={row} />
            ))}
          </ul>
        )}

        {/* Footer */}
        {!bookings.isLoading && !bookings.error && rows.length > 0 ? (
          <ListCardFooter
            count={rows.length}
            noun="visit"
            pluralNoun="visits"
            query={q}
            hasMore={bookings.hasMore}
            loadingMore={bookings.loadingMore}
            onLoadMore={bookings.loadMore}
          />
        ) : null}
      </Card>
    </section>
  );
}

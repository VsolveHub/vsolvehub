"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, Copy, Download, Inbox, Search, X } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  Field,
  Input,
  LoadMore,
  Spinner,
  cn,
  formatDate,
  formatMoney,
  useToast,
} from "@vsolve/ui";

import { useDebounced } from "@/features/shared/use-debounced";

import { DEFAULT_RANGE, QUICK_RANGES, matchingRange, rangeDates, type QuickRange } from "./date-ranges";
import { ChoicePicker, PartnerPicker } from "./pickers";
import {
  downloadReport,
  filterProblem,
  usePartnerOptions,
  useReportPreview,
  useReportsCatalog,
  useReportsPresets,
  useSavePreset,
  type ReportColumn,
  type ReportEntry,
  type ReportPreview,
  type ReportQuery,
  type ReportRow,
} from "./queries";

/**
 * Operations reports.
 *
 * The server describes every report (its filters, columns and totals), so this
 * workspace draws whatever the catalog holds. The report, filters, search and
 * sort live in the address bar so links and refreshes preserve the view.
 */

const GROUP_ORDER = ["Money", "Services", "Marketplace"];
const FILTER_QUICK_RANGES: QuickRange[] = ["today", "last_7_days"];
/** `?period=all` means no dates; with no dates in the address the report opens on `DEFAULT_RANGE`. */
const ALL_TIME = "all";

export function ReportsView() {
  return (
    <Suspense fallback={null}>
      <ReportsWorkspace />
    </Suspense>
  );
}

function useReportAddress(catalog: ReportEntry[] | undefined) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const reportId = params.get("report") || catalog?.[0]?.id || "";
  const report = catalog?.find((r) => r.id === reportId);

  const query = useMemo<ReportQuery>(() => {
    const next: ReportQuery = {};
    for (const key of [...(report?.filters.map((f) => f.key) ?? []), "q", "sort"]) {
      const value = params.get(key);
      if (value) next[key] = value;
    }
    const hasDates = report?.filters.some((f) => f.kind === "date");
    if (hasDates && !next.date_start && !next.date_end && params.get("period") !== ALL_TIME) {
      Object.assign(next, rangeDates(DEFAULT_RANGE));
    }
    return next;
  }, [params, report]);

  const latestRef = useRef<{ reportId: string; query: ReportQuery }>({ reportId, query });
  useEffect(() => {
    latestRef.current = { reportId, query };
  }, [reportId, query]);

  const write = (nextReport: string, nextQuery: ReportQuery, allTime = false) => {
    latestRef.current = { reportId: nextReport, query: nextQuery };
    const search = new URLSearchParams();
    search.set("report", nextReport);
    for (const [key, value] of Object.entries(nextQuery)) if (value) search.set(key, value);
    if (allTime) search.set("period", ALL_TIME);
    router.replace(`${pathname}?${search}`, { scroll: false });
  };

  const isDefaultDates = useMemo(() => {
    const hasDates = report?.filters.some((f) => f.kind === "date");
    return Boolean(hasDates && !params.get("date_start") && !params.get("date_end") && params.get("period") !== ALL_TIME);
  }, [params, report]);

  return {
    reportId,
    report,
    query,
    isDefaultDates,
    /** Change part of the query; clearing both dates sets `?period=all`. */
    update: (patch: ReportQuery) => {
      const next = { ...latestRef.current.query, ...patch };
      const allTime = !next.date_start && !next.date_end;
      write(latestRef.current.reportId || reportId, next, allTime);
    },
    selectReport: (id: string) => write(id, {}),
    clearAll: () => write(reportId, {}),
    replaceQuery: (id: string, next: ReportQuery) => write(id, next, !next.date_start && !next.date_end),
  };
}

function ReportsWorkspace() {
  const catalog = useReportsCatalog();
  const address = useReportAddress(catalog.data);
  const { report, reportId, query } = address;
  const [pickedRange, setPickedRange] = useState<QuickRange | undefined>(undefined);
  const [saveOpen, setSaveOpen] = useState(false);

  const pickRange = (key: QuickRange) => {
    setPickedRange(key);
    address.update(rangeDates(key));
  };

  const clearAll = () => {
    setPickedRange(undefined);
    address.clearAll();
  };

  const preferredRange = address.isDefaultDates ? DEFAULT_RANGE : pickedRange;
  const activeRange = matchingRange(query.date_start ?? "", query.date_end ?? "", new Date(), preferredRange);

  if (catalog.isLoading) {
    return (
      <PageFrame exportButton={<ExportCsvButton reportId="" query={query} disabled />}>
        <Card padding="none" className="flex items-center justify-center gap-3 px-5 py-16 text-text-muted">
          <Spinner size="md" />
          <span className="text-sm">Loading reports…</span>
        </Card>
      </PageFrame>
    );
  }
  if (!catalog.data?.length || !report) {
    return (
      <PageFrame exportButton={<ExportCsvButton reportId="" query={query} disabled />}>
        <Card padding="none" className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <div className="grid h-12 w-12 place-items-center rounded-xl bg-surface-sunken text-text-secondary">
            <Inbox className="size-5" aria-hidden />
          </div>
          <h2 className="mt-1 text-base font-semibold text-text">No reports available</h2>
          <p className="text-sm text-text-secondary">Try again in a moment.</p>
        </Card>
      </PageFrame>
    );
  }

  return (
    <PageFrame exportButton={<ExportCsvButton reportId={reportId} query={query} />}>
      <ReportFilterCard
        reports={catalog.data}
        report={report}
        reportId={reportId}
        query={query}
        activeRange={activeRange}
        onSelectReport={(id) => {
          setPickedRange(undefined);
          address.selectReport(id);
        }}
        onPickRange={pickRange}
        onCustomDates={(patch) => {
          setPickedRange(undefined);
          address.update(patch);
        }}
        onUpdate={address.update}
        onClearAll={clearAll}
        onLoadPreset={(id, filters) => {
          setPickedRange(undefined);
          address.replaceQuery(id, filters);
        }}
        saveOpen={saveOpen}
        onSaveOpenChange={setSaveOpen}
      />

      <ReportResults
        report={report}
        query={query}
        activeRange={activeRange}
        onUpdate={(patch) => {
          if ("date_start" in patch || "date_end" in patch) setPickedRange(undefined);
          address.update(patch);
        }}
        onPickRange={pickRange}
        onClearAll={clearAll}
      />
    </PageFrame>
  );
}

function PageFrame({ exportButton, children }: { exportButton: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4" aria-label="Reports workspace">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-text">Reports</h1>
          <p className="mt-0.5 text-sm text-text-secondary">
            Look up payments, bookings and subscriptions across every service.
          </p>
        </div>
        {exportButton}
      </header>
      <div className="flex flex-col gap-4">{children}</div>
    </div>
  );
}

// --- merged picker + filters -----------------------------------------------------------------

function ReportFilterCard({
  reports,
  report,
  reportId,
  query,
  activeRange,
  onSelectReport,
  onPickRange,
  onCustomDates,
  onUpdate,
  onClearAll,
  onLoadPreset,
  saveOpen,
  onSaveOpenChange,
}: {
  reports: ReportEntry[];
  report: ReportEntry;
  reportId: string;
  query: ReportQuery;
  activeRange: QuickRange | null;
  onSelectReport: (id: string) => void;
  onPickRange: (key: QuickRange) => void;
  onCustomDates: (patch: ReportQuery) => void;
  onUpdate: (patch: ReportQuery) => void;
  onClearAll: () => void;
  onLoadPreset: (reportId: string, filters: ReportQuery) => void;
  saveOpen: boolean;
  onSaveOpenChange: (open: boolean) => void;
}) {
  const presets = useReportsPresets();
  const [search, setSearch] = useState(query.q ?? "");
  const debounced = useDebounced(search.trim());

  useEffect(() => {
    setSearch(query.q ?? "");
  }, [query.q]);

  useEffect(() => {
    if ((query.q ?? "") !== debounced) onUpdate({ q: debounced });
    // Debounce drives URL updates from typed text only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const groups = useMemo(
    () =>
      [...new Set(reports.map((r) => r.group))].sort((a, b) => {
        const ai = GROUP_ORDER.indexOf(a);
        const bi = GROUP_ORDER.indexOf(b);
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      }),
    [reports],
  );
  const activeGroup = report.group || groups[0] || "";
  const groupReports = useMemo(() => reports.filter((r) => r.group === activeGroup), [reports, activeGroup]);
  const hasDates = report.filters.some((f) => f.kind === "date");
  const others = report.filters.filter((f) => f.kind !== "date");
  const controlCount = others.length + 1;
  const filterGridCols =
    controlCount === 1
      ? "lg:grid-cols-1"
      : controlCount === 2
        ? "lg:grid-cols-2"
        : controlCount === 3
          ? "lg:grid-cols-3"
          : "lg:grid-cols-4";

  return (
    <Card padding="none" className="overflow-visible">
      <section aria-label="Report picker and filters">
        <div
          role="tablist"
          aria-label="Report categories"
            className="flex min-w-0 gap-1 overflow-x-auto border-b border-line px-4 pt-1 [scrollbar-width:thin] sm:px-5"
        >
          {groups.map((group) => {
            const selected = group === activeGroup;
            return (
              <button
                key={group}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  if (selected) return;
                  const firstInGroup = reports.find((r) => r.group === group);
                  if (firstInGroup) onSelectReport(firstInGroup.id);
                }}
                className={cn(
                  "min-h-10 shrink-0 whitespace-nowrap rounded-t-control border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring",
                  selected
                    ? "border-action bg-action-surface text-signal-700"
                    : "border-transparent text-text-secondary hover:bg-surface-hover hover:text-text",
                )}
              >
                {group}
              </button>
            );
          })}
        </div>

        <div className="px-4 py-4 sm:px-5">
          <div role="group" aria-label={`${activeGroup} reports`} className="flex flex-wrap gap-2">
            {groupReports.map((entry) => {
              const active = selectedChip(entry.id, reportId);
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectReport(entry.id)}
                  className={cn(
                    "min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm transition-colors sm:min-h-8",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                    active
                      ? "border-action-line bg-action-surface font-semibold text-signal-700"
                      : "border-line bg-surface font-medium text-text-secondary hover:border-line-strong hover:bg-surface-hover hover:text-text",
                  )}
                >
                  {entry.name}
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-sm text-text-secondary">{report.description}</p>
        </div>

        <div className="flex flex-col gap-3.5 border-t border-line px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            {hasDates ? (
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-end">
                <div
                  role="group"
                  aria-label="Date range"
                  className="grid min-h-12 w-full grid-cols-2 items-center gap-1 rounded-control border border-line bg-surface-sunken p-1 sm:inline-flex sm:h-9 sm:min-h-0 sm:w-auto"
                >
                  {FILTER_QUICK_RANGES.map((key) => {
                    const item = QUICK_RANGES.find((r) => r.key === key)!;
                    const active = activeRange === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onPickRange(item.key)}
                        className={cn(
                          "inline-flex h-10 w-full items-center justify-center whitespace-nowrap rounded-[calc(var(--radius-control)-2px)] px-3.5 text-sm transition-colors sm:h-full sm:w-auto sm:text-xs",
                          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring",
                          active
                            ? "bg-action-surface font-semibold text-signal-700 ring-1 ring-action-line shadow-xs"
                            : "font-medium text-text-secondary hover:bg-surface/70 hover:text-text",
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-secondary sm:w-40">
                    From
                    <input
                      type="date"
                      value={query.date_start ?? ""}
                      max={query.date_end || undefined}
                      onChange={(e) => onCustomDates({ date_start: e.target.value })}
                      className="h-10 w-full rounded-control border border-line bg-surface px-3 text-sm tabular-nums text-text transition-colors hover:border-line-strong focus:border-action focus:outline-none sm:h-9"
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-text-secondary sm:w-40">
                    To
                    <input
                      type="date"
                      value={query.date_end ?? ""}
                      min={query.date_start || undefined}
                      onChange={(e) => onCustomDates({ date_end: e.target.value })}
                      className="h-10 w-full rounded-control border border-line bg-surface px-3 text-sm tabular-nums text-text transition-colors hover:border-line-strong focus:border-action focus:outline-none sm:h-9"
                    />
                  </label>
                </div>
              </div>
            ) : null}

            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex h-10 items-center whitespace-nowrap rounded-control px-2.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-sunken hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus-ring sm:h-9"
              >
                Clear filters
              </button>
              <button
                type="button"
                onClick={() => onSaveOpenChange(true)}
                className="inline-flex h-10 items-center whitespace-nowrap rounded-control px-2.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-sunken hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus-ring sm:h-9"
              >
                Save these filters
              </button>
            </div>
          </div>

          {(presets.data ?? []).length > 0 ? (
            <div className="flex flex-wrap items-center gap-2" aria-label="Saved filters">
              <span className="text-xs font-medium text-text-muted">Saved:</span>
              {(presets.data ?? []).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onLoadPreset(preset.report_id, (preset.filters_json ?? {}) as ReportQuery)}
                  className="inline-flex min-h-10 max-w-xs shrink-0 items-center truncate whitespace-nowrap rounded-full border border-line bg-surface-sunken px-3 py-1 text-xs font-medium text-text-secondary transition-colors hover:border-line-strong hover:text-text sm:min-h-7"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          ) : null}

          <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", filterGridCols)}>
            {others.map((spec) => {
              const id = `report-filter-${spec.key}`;
              return (
                <div key={spec.key} className="flex min-w-0 flex-col gap-1">
                  <label htmlFor={id} className="text-xs font-medium text-text-secondary">
                    {spec.label}
                  </label>
                  {spec.kind === "partner" ? (
                    <PartnerPicker
                      id={id}
                      label={spec.label}
                      value={query[spec.key] ?? ""}
                      onChange={(value) => onUpdate({ [spec.key]: value })}
                    />
                  ) : (
                    <ChoicePicker
                      id={id}
                      label={spec.label}
                      options={spec.options}
                      value={query[spec.key] ?? ""}
                      onChange={(value) => onUpdate({ [spec.key]: value })}
                    />
                  )}
                </div>
              );
            })}
            <div className={cn("flex min-w-0 flex-col gap-1", controlCount % 2 === 1 && "sm:col-span-2 lg:col-span-1")}>
              <label htmlFor="report-search" className="text-xs font-medium text-text-secondary">
                Search
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted"
                  aria-hidden
                />
                <input
                  id="report-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name, phone or reference"
                  className="h-10 w-full rounded-control border border-line bg-surface pl-9 pr-3 text-sm text-text placeholder:text-text-muted transition-colors hover:border-line-strong focus:border-action focus:outline-none sm:h-9"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <SaveFiltersDialog
        open={saveOpen}
        onOpenChange={onSaveOpenChange}
        reportId={reportId}
        query={query}
      />
    </Card>
  );
}

function selectedChip(id: string, currentId: string): boolean {
  return id === currentId;
}

// --- summary cards ---------------------------------------------------------------------------

interface KpiCardItem {
  key: string;
  label: string;
  value: string;
  note: string;
}

function buildKpiCards(report: ReportEntry, first: ReportPreview, rows: ReportRow[]): KpiCardItem[] {
  if (report.id === "bookings" && first.totals.length < 4) {
    const countTotal = first.totals.find((t) => t.kind === "number");
    const moneyTotal = first.totals.find((t) => t.kind === "money");
    const bookingsCount = countTotal ? Number(countTotal.value) : first.total_rows_count;
    const loadedOrderValue = rows.reduce((sum, r) => sum + (Number(r.order_total_paise) || 0), 0);
    const orderValuePaise = moneyTotal ? Number(moneyTotal.value) : loadedOrderValue;
    const aovPaise = bookingsCount > 0 ? Math.round(orderValuePaise / bookingsCount / 100) * 100 : 0;

    let completed = 0;
    let cancelled = 0;
    let inProgress = 0;
    for (const row of rows) {
      const s = String(row.status ?? "").toLowerCase();
      if (/complet/.test(s)) completed += 1;
      else if (/cancel/.test(s)) cancelled += 1;
      else if (/progress/.test(s)) inProgress += 1;
    }
    const statusParts = [`${cancelled} cancelled`];
    if (inProgress > 0) statusParts.push(`${inProgress} in progress`);
    const truncatedNote = first.total_rows_count > rows.length ? " (loaded rows)" : "";

    return [
      {
        key: "bookings",
        label: "Bookings",
        value: bookingsCount.toLocaleString("en-IN"),
        note: "In this period",
      },
      {
        key: "order_value",
        label: "Order value",
        value: formatMoney(orderValuePaise),
        note: "All statuses",
      },
      {
        key: "aov",
        label: "Average order value",
        value: formatMoney(aovPaise),
        note: "Per booking",
      },
      {
        key: "completed",
        label: "Completed",
        value: completed.toLocaleString("en-IN"),
        note: `${statusParts.join(", ")}${truncatedNote}`,
      },
    ];
  }

  return first.totals.map((total) => ({
    key: total.key,
    label: total.label,
    value: total.kind === "money" ? formatMoney(Number(total.value)) : Number(total.value).toLocaleString("en-IN"),
    note: "In this period",
  }));
}

function KpiGrid({ items }: { items: KpiCardItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Totals" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <Card key={item.key} padding="none" className="px-5 py-4">
          <p className="text-xs font-medium text-text-secondary">{item.label}</p>
          <p className="mt-1.5 text-[30px] font-bold leading-tight tracking-tight text-text tabular-nums" data-numeric>
            {item.value}
          </p>
          <p className="mt-0.5 text-xs text-text-muted">{item.note}</p>
        </Card>
      ))}
    </section>
  );
}

// --- results & active filter chips -----------------------------------------------------------

interface ActiveChip {
  key: string;
  label: string;
  removeLabel: string;
  onRemove: () => void;
}

function ReportResults({
  report,
  query,
  activeRange,
  onUpdate,
  onPickRange,
  onClearAll,
}: {
  report: ReportEntry;
  query: ReportQuery;
  activeRange: QuickRange | null;
  onUpdate: (patch: ReportQuery) => void;
  onPickRange: (key: QuickRange) => void;
  onClearAll: () => void;
}) {
  const preview = useReportPreview(report.id, query);
  const partnerId = query.partner ?? "";
  const chosenPartner = usePartnerOptions("", partnerId ? [partnerId] : []);
  const pages = preview.data?.pages ?? [];
  const first = pages[0];
  const rows = pages.flatMap((page) => page.rows as ReportRow[]);
  const hasDates = report.filters.some((f) => f.kind === "date");

  const activeChips: ActiveChip[] = [];
  if (hasDates && (query.date_start || query.date_end)) {
    const presetLabel = activeRange ? QUICK_RANGES.find((r) => r.key === activeRange)?.label : undefined;
    const label = presetLabel ?? `${query.date_start || "Start"} – ${query.date_end || "Today"}`;
    activeChips.push({
      key: "date",
      label,
      removeLabel: "Remove date filter",
      onRemove: () => onUpdate({ date_start: "", date_end: "" }),
    });
  }
  for (const spec of report.filters) {
    if (spec.kind === "date") continue;
    const val = query[spec.key];
    if (!val) continue;
    const resolved =
      spec.kind === "partner"
        ? (chosenPartner.data?.[0]?.label ?? "Selected partner")
        : (spec.options.find((o) => o.value === val)?.label ?? val);
    activeChips.push({
      key: spec.key,
      label: `${spec.label}: ${resolved}`,
      removeLabel: `Remove ${spec.label.toLowerCase()} filter`,
      onRemove: () => onUpdate({ [spec.key]: "" }),
    });
  }
  if (query.q) {
    activeChips.push({
      key: "q",
      label: `Search: ${query.q}`,
      removeLabel: "Remove search filter",
      onRemove: () => onUpdate({ q: "" }),
    });
  }

  if (preview.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Card key={i} padding="none" className="px-5 py-4">
              <div className="h-3.5 w-24 animate-pulse rounded bg-surface-sunken" />
              <div className="mt-2.5 h-8 w-20 animate-pulse rounded bg-surface-sunken" />
              <div className="mt-2 h-3 w-28 animate-pulse rounded bg-surface-sunken" />
            </Card>
          ))}
        </div>
        <Card padding="none" className="flex items-center justify-center gap-3 px-5 py-14 text-text-muted">
          <Spinner size="md" />
          <span className="text-sm">Loading the report…</span>
        </Card>
      </div>
    );
  }
  if (preview.error) {
    return (
      <Card padding="none" className="flex flex-col items-center gap-2 px-6 py-10 text-center">
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-surface-sunken text-text-secondary">
          <Inbox className="size-5" aria-hidden />
        </div>
        <h3 className="mt-1 text-base font-semibold text-text">This report could not load</h3>
        <p className="max-w-sm text-sm text-text-secondary">
          {filterProblem(preview.error) ?? "Try again in a moment."}
        </p>
        <Button variant="outline" size="sm" className="mt-2 min-h-10 sm:min-h-9" onClick={() => void preview.refetch()}>
          Try again
        </Button>
      </Card>
    );
  }
  if (!first) return null;

  const kpiItems = buildKpiCards(report, first, rows);
  const countText = `${first.total_rows_count.toLocaleString("en-IN")} ${first.total_rows_count === 1 ? "result" : "results"}`;

  return (
    <>
      <KpiGrid items={kpiItems} />

      <Card padding="none" className="flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-4 py-3.5 sm:px-5">
          <span className="text-base font-semibold text-text">{report.name}</span>
          <span className="text-xs font-medium text-text-muted tabular-nums">{countText}</span>
          {activeChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 rounded-full bg-surface-sunken py-1 pl-2.5 pr-1.5 text-xs font-semibold text-text-secondary"
            >
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label={chip.removeLabel}
                onClick={chip.onRemove}
                className="-my-1.5 -mr-1 grid h-10 w-10 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface hover:text-text sm:my-0 sm:mr-0 sm:h-6 sm:w-6"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </span>
          ))}
        </div>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-12 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-surface-sunken text-text-secondary">
              <Inbox className="size-5" aria-hidden />
            </div>
            <h3 className="mt-3 text-base font-semibold text-text">No {report.name.toLowerCase()} in this period</h3>
            <p className="mt-1 max-w-sm text-sm text-text-secondary">
              Nothing matches these filters yet. Try a longer date range or remove a filter.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              {hasDates ? (
                <Button
                  size="sm"
                  className="min-h-10 sm:min-h-9"
                  onClick={() => onPickRange("last_30_days")}
                >
                  Show last 30 days
                </Button>
              ) : null}
              <Button variant="outline" size="sm" className="min-h-10 sm:min-h-9" onClick={onClearAll}>
                Clear filters
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="max-h-[640px] overflow-auto">
              <table className="block w-full border-collapse text-left lg:table">
                <thead className="hidden lg:sticky lg:top-0 lg:z-10 lg:table-header-group lg:bg-surface-sunken">
                  <tr className="bg-surface-sunken">
                    {first.columns.map((column) => (
                      <HeaderCell
                        key={column.key}
                        column={column}
                        sort={query.sort ?? ""}
                        onSort={(sort) => onUpdate({ sort })}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody className="block space-y-3 p-3.5 lg:table-row-group lg:space-y-0 lg:p-0">
                  {rows.map((row, index) => (
                    <tr
                      key={String(row.id ?? index)}
                      className="block space-y-1.5 rounded-control border border-line bg-surface p-3.5 transition-colors hover:bg-surface-hover lg:table-row lg:space-y-0 lg:rounded-none lg:border-0 lg:border-b lg:border-line lg:p-0 lg:last:border-0"
                    >
                      {first.columns.map((column) => {
                        const isMoney = column.kind === "money";
                        return (
                          <td
                            key={column.key}
                            className={cn(
                              "flex items-baseline justify-between gap-3 py-0.5 text-sm tabular-nums text-text lg:table-cell lg:whitespace-nowrap lg:px-5 lg:py-3",
                              isMoney && "lg:text-right",
                            )}
                          >
                            <span className="shrink-0 text-xs font-medium text-text-secondary lg:hidden">
                              {column.label}
                            </span>
                            <span className={cn("min-w-0 text-right", !isMoney && "lg:text-left")}>
                              <CellValue column={column} value={row[column.key]} />
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-text-muted sm:px-5">
              <span>
                Showing 1 to {rows.length.toLocaleString("en-IN")} of{" "}
                {first.total_rows_count.toLocaleString("en-IN")}
              </span>
              <LoadMore
                hasMore={Boolean(preview.hasNextPage)}
                loading={preview.isFetchingNextPage}
                onLoadMore={() => void preview.fetchNextPage()}
                label="Show more rows"
              />
            </div>
          </>
        )}
      </Card>
    </>
  );
}

function HeaderCell({
  column,
  sort,
  onSort,
}: {
  column: ReportColumn;
  sort: string;
  onSort: (sort: string) => void;
}) {
  const isMoney = column.kind === "money";
  const className = cn(
    "whitespace-nowrap border-b border-line px-5 py-2.5 text-xs font-semibold text-text-muted",
    isMoney && "text-right",
  );
  if (!column.sortable) return <th className={className}>{column.label}</th>;
  const active = sort.replace(/^-/, "") === column.key;
  const descending = active && sort.startsWith("-");
  return (
    <th className={className} aria-sort={active ? (descending ? "descending" : "ascending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(active && !descending ? `-${column.key}` : column.key)}
        className={cn("inline-flex items-center gap-1 hover:text-text", isMoney && "flex-row-reverse")}
      >
        {column.label}
        {active ? (
          descending ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden />
        ) : null}
      </button>
    </th>
  );
}

const SUCCESS = /complet|confirm|captur|paid|active|approved|deliver|returned|checked out|available|held|responded/i;
const DANGER = /cancel|fail|reject|declin|disput|expired|abort|removed|no show|refunded/i;
const WARNING = /pending|progress|route|arrived|requested|submitted|reserved|grace|awaiting|handed/i;

export function statusTone(label: string): "success" | "danger" | "warning" | "neutral" {
  if (DANGER.test(label)) return "danger";
  if (SUCCESS.test(label)) return "success";
  if (WARNING.test(label)) return "warning";
  return "neutral";
}

function CellValue({ column, value }: { column: ReportColumn; value: unknown }) {
  const { notify } = useToast();
  if (value === null || value === undefined || value === "") return <span className="text-text-muted">—</span>;
  switch (column.kind) {
    case "money":
      return <span className="font-medium text-text tabular-nums">{formatMoney(Number(value))}</span>;
    case "date":
      return <span className="text-text-secondary tabular-nums">{formatDate(String(value))}</span>;
    case "number":
      return <span className="tabular-nums">{Number(value).toLocaleString("en-IN")}</span>;
    case "status":
      return <Badge tone={statusTone(String(value))}>{String(value)}</Badge>;
    case "ref":
      return (
        <button
          type="button"
          title="Copy reference"
          aria-label={`Copy reference ${String(value)}`}
          onClick={() => {
            void navigator.clipboard?.writeText(String(value));
            notify(`Copied ${String(value)}`, "success");
          }}
          className="inline-flex min-h-10 items-center gap-1.5 font-mono text-xs font-semibold text-text hover:text-text-link sm:min-h-8"
        >
          {String(value)}
          <Copy className="size-3 text-text-muted" aria-hidden />
        </button>
      );
    default:
      return <>{String(value)}</>;
  }
}

// --- export ----------------------------------------------------------------------------------

function ExportCsvButton({
  reportId,
  query,
  disabled = false,
}: {
  reportId: string;
  query: ReportQuery;
  disabled?: boolean;
}) {
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);

  const download = async () => {
    if (!reportId) return;
    setBusy(true);
    try {
      await downloadReport(reportId, "csv", query);
    } catch (error) {
      notify(error instanceof Error ? error.message : "The file could not be made.", "danger");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      className="min-h-10 shrink-0 whitespace-nowrap sm:min-h-9"
      disabled={disabled || !reportId || busy}
      loading={busy}
      loadingLabel="Preparing"
      onClick={() => void download()}
      icon={!busy ? <Download className="size-3.5" aria-hidden /> : undefined}
    >
      Export CSV
    </Button>
  );
}

// --- save filters dialog ---------------------------------------------------------------------

function SaveFiltersDialog({
  open,
  onOpenChange,
  reportId,
  query,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportId: string;
  query: ReportQuery;
}) {
  const save = useSavePreset();
  const { notify } = useToast();
  const [name, setName] = useState("");

  const submit = async () => {
    if (!name.trim()) return;
    try {
      await save.mutateAsync({ name: name.trim(), report_id: reportId, filters_json: query });
      onOpenChange(false);
      setName("");
      notify("Filters saved", "success");
    } catch {
      notify("Could not save these filters. Try again.", "danger");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Save these filters"
      description="Name this report and its filters to open them again in one click."
      footer={
        <>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" loading={save.isPending} loadingLabel="Saving" onClick={() => void submit()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="py-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Name" showOptional={false}>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Cancelled bookings this week"
          />
        </Field>
      </form>
    </Dialog>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Badge, Button, EmptyState, ErrorState, PageHeader, Select, Spinner } from "@vsolve/ui";
import { describeError } from "@vsolve/query";
import { Download, Globe, Megaphone } from "lucide-react";
import { CHIP_STRIP_STYLES } from "@/features/money/service-tabs";
import {
  type OperationsCoverageLiteArea,
  useCoverageLite,
} from "../queries";

const FLAG_TONE = {
  RED: "danger",
  AMBER: "warning",
  GREEN: "success",
  NONE: "neutral",
} as const;

const FLAG_LABEL: Record<string, string> = {
  RED: "Short",
  AMBER: "Thin",
  GREEN: "Healthy",
  NONE: "No target",
};

const FLAG_BAR: Record<string, string> = {
  RED: "bg-danger-text",
  AMBER: "bg-warning-text",
  GREEN: "bg-success-text",
  NONE: "bg-text-muted",
};

function flagTone(flag: string) {
  return FLAG_TONE[flag as keyof typeof FLAG_TONE] ?? "neutral";
}

/** Approved partners against a target, as the design's bar. Without a target it is just a count. */
function SupplyBar({
  approved,
  target,
  flag,
}: {
  approved: number;
  target: number | null;
  flag: string;
}) {
  if (!target) {
    return <span className="font-mono text-text-secondary">{approved}</span>;
  }
  const pct = Math.min(100, Math.round((approved / target) * 100));
  return (
    <div className="flex items-center gap-2" title={`${approved} of ${target} approved partners`}>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-sunken">
        <div className={`h-full ${FLAG_BAR[flag] ?? FLAG_BAR.NONE}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="font-mono font-semibold text-text">
        {approved}/{target}
      </span>
    </div>
  );
}

/** Twelve weekly points, oldest first. A week without a snapshot is a gap, never a zero. */
function Sparkline({ points }: { points: ReadonlyArray<number | null> }) {
  const known = points.filter((p): p is number => p !== null);
  if (known.length < 2) {
    return <span className="text-xs text-text-muted">Building history</span>;
  }
  const max = Math.max(...known, 1);
  const coords = points
    .map((p, i) => (p === null ? null : `${(i * 10 + 2).toFixed(0)},${(26 - (p / max) * 22).toFixed(1)}`))
    .filter((c): c is string => c !== null);
  return (
    <svg
      viewBox="0 0 114 28"
      className="h-7 w-full max-w-[7rem] text-action"
      role="img"
      aria-label={`Approved partners over 12 weeks: ${known.join(", ")}`}
    >
      <polyline points={coords.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

export function CoveragePage() {
  const [selectedZone, setSelectedZone] = useState<string>("ALL");
  const [selectedTrade, setSelectedTrade] = useState<string>("ALL");
  const [expandedTrades, setExpandedTrades] = useState<Record<string, boolean>>({});

  const {
    data: coverage,
    isLoading,
    error,
    refetch,
  } = useCoverageLite({
    zone: selectedZone !== "ALL" ? selectedZone : undefined,
    trade: selectedTrade !== "ALL" ? selectedTrade : undefined,
  });

  const areas = useMemo<OperationsCoverageLiteArea[]>(() => coverage?.areas ?? [], [coverage]);
  const summary = coverage?.summary;

  // Extract unique zones from areas
  const zones = useMemo(() => {
    const set = new Set<string>();
    areas.forEach((r: OperationsCoverageLiteArea) => {
      if (r.zone?.trim()) set.add(r.zone.trim());
    });
    return Array.from(set).sort();
  }, [areas]);

  // Extract trades from areas
  const trades = useMemo(() => {
    const set = new Set<string>();
    areas.forEach((r: OperationsCoverageLiteArea) => {
      Object.keys(r.partner_trades).forEach((t) => set.add(t));
    });
    return Array.from(set).sort();
  }, [areas]);

  const handleExportCsv = () => {
    const url = new URL("/api/v1/operations/coverage-lite/", window.location.origin);
    url.searchParams.set("format", "csv");
    if (selectedZone !== "ALL") {
      url.searchParams.set("zone", selectedZone);
    }
    if (selectedTrade !== "ALL") {
      url.searchParams.set("trade", selectedTrade);
    }
    window.open(url.toString(), "_blank");
  };

  const handleRecruitmentCsv = () => {
    const url = new URL("/api/v1/operations/recruitment-push/", window.location.origin);
    url.searchParams.set("format", "csv");
    if (selectedZone !== "ALL") {
      url.searchParams.set("zone", selectedZone);
    }
    window.open(url.toString(), "_blank");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Coverage Overview"
        description="Cross-zone service areas, PIN coverage, partner capacity, and unmet demand."
        actions={
          <div className={CHIP_STRIP_STYLES}>
            <Button
              variant="primary"
              size="sm"
              onClick={handleRecruitmentCsv}
              className="shrink-0 whitespace-nowrap text-xs"
            >
              <Megaphone className="w-3.5 h-3.5 mr-1.5 shrink-0" />
              Recruitment list
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              className="shrink-0 whitespace-nowrap text-xs"
            >
              <Download className="w-3.5 h-3.5 mr-1.5 shrink-0" />
              Export CSV
            </Button>
          </div>
        }
      />

      {/* Summary KPI Cards */}
      {summary ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              Service areas
            </span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold text-text tabular-nums">
                {summary.total_areas}
              </span>
              <span className="text-xs text-text-muted">areas</span>
            </div>
          </div>

          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              Operational zones
            </span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold text-text tabular-nums">
                {summary.total_zones}
              </span>
              <span className="text-xs text-text-muted">zones</span>
            </div>
          </div>

          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              Covered PIN codes
            </span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold text-text tabular-nums">
                {summary.total_pins}
              </span>
              <span className="text-xs text-text-muted">PINs</span>
            </div>
          </div>

          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              Approved partners
            </span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold text-success-text tabular-nums">
                {summary.total_partners}
              </span>
              <span className="text-xs text-text-muted">live</span>
            </div>
          </div>

          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              Unmet demand
            </span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold text-warning-text tabular-nums">
                {summary.total_open_asked_pins}
              </span>
              <span className="text-xs text-text-muted">asked PINs</span>
            </div>
          </div>

          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              Turned away (28d)
            </span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold text-danger-text tabular-nums">
                {summary.total_turned_away_28d}
              </span>
              <span className="text-xs text-text-muted">customers</span>
            </div>
          </div>

          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              Supply vs target
            </span>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-extrabold tabular-nums">
              <span className="text-danger-text" title="Short">{summary.red_areas}</span>
              <span className="text-text-muted">/</span>
              <span className="text-warning-text" title="Thin">{summary.amber_areas}</span>
              <span className="text-text-muted">/</span>
              <span className="text-success-text" title="Healthy">{summary.green_areas}</span>
            </div>
            <span className="text-xs text-text-muted">short / thin / healthy</span>
          </div>

          <div className="rounded-control border border-line bg-surface p-3.5">
            <span className="block text-xs font-semibold text-text-secondary">
              12-week trend
            </span>
            <div className="mt-1">
              <Sparkline points={summary.trend} />
            </div>
          </div>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface p-3">
        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          <div className="flex items-center gap-2 text-xs text-text-secondary">
            <span className="font-medium shrink-0">Zone:</span>
            <Select
              aria-label="Zone"
              value={selectedZone}
              onChange={(e) => setSelectedZone(e.target.value)}
              className="w-full py-2 text-sm sm:w-44 sm:text-xs"
            >
              <option value="ALL">All Zones ({zones.length})</option>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </Select>
          </div>

          {trades.length > 0 ? (
            <div className="flex items-center gap-2 text-xs text-text-secondary">
              <span className="font-medium shrink-0">Trade:</span>
              <Select
                aria-label="Trade"
                value={selectedTrade}
                onChange={(e) => setSelectedTrade(e.target.value)}
                className="w-full py-2 text-sm sm:w-44 sm:text-xs"
              >
                <option value="ALL">All Trades ({trades.length})</option>
                {trades.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>

        <div className="text-xs text-text-muted font-medium">
          Showing {areas.length} area(s)
        </div>
      </div>

      {/* Main Table */}
      {isLoading ? (
        <div className="flex justify-center p-12">
          <Spinner />
        </div>
      ) : error ? (
        <ErrorState
          title="Could not load coverage data"
          message={describeError(error).message}
          actionLabel="Try Again"
          onAction={() => refetch()}
        />
      ) : areas.length === 0 ? (
        <EmptyState
          icon={<Globe className="h-8 w-8 text-text-muted" />}
          title="No coverage data found"
          description="There are no service areas matching your selected filters."
        />
      ) : (
        <div className="lg:overflow-x-auto lg:rounded-control lg:border lg:border-line lg:bg-surface">
          <table className="block w-full text-left text-xs lg:table lg:divide-y lg:divide-line">
            <thead className="hidden bg-surface-sunken font-semibold text-text-secondary lg:table-header-group">
              <tr>
                <th className="p-3 lg:px-3 xl:px-4">Service Area</th>
                <th className="p-3 lg:px-3 xl:px-4">Top Trades</th>
                <th className="p-3 lg:px-3 xl:px-4">Supply &amp; Pipeline</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">Demand (28d)</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">Bookings (28d)</th>
                <th className="p-3 lg:px-3 xl:px-4">12w Trend</th>
              </tr>
            </thead>
            <tbody className="block space-y-3 lg:table-row-group lg:space-y-0 lg:divide-y lg:divide-line">
              {areas.map((row: OperationsCoverageLiteArea) => {
                const approvedCount = row.partner_counts["APPROVED"] ?? 0;
                const underReview = row.partner_counts["UNDER_REVIEW"] ?? 0;
                const changesRequired = row.partner_counts["CHANGES_REQUIRED"] ?? 0;
                const submitted = row.partner_counts["SUBMITTED"] ?? 0;
                const tradeEntries = Object.entries(row.partner_trades).sort(
                  (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
                );
                const isExpanded = Boolean(expandedTrades[row.id]);
                const visibleTrades = isExpanded ? tradeEntries : tradeEntries.slice(0, 4);
                const hiddenTradeCount = Math.max(0, tradeEntries.length - 4);

                return (
                  <tr
                    key={row.id}
                    className="block space-y-1.5 rounded-control border border-line bg-surface p-3.5 hover:bg-surface-hover/50 lg:table-row lg:space-y-0 lg:rounded-none lg:border-0 lg:p-0"
                  >
                    <td className="flex items-center justify-between gap-3 py-1 font-semibold text-text-secondary lg:hidden">
                      <span className="font-medium text-text-secondary">Zone</span>
                      <span>
                        {row.zone ? (
                          <Badge tone="neutral" className="whitespace-nowrap">
                            {row.zone}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </span>
                    </td>
                    <td className="block pb-2 border-b border-line/60 lg:table-cell lg:border-b-0 lg:px-3 lg:py-3 xl:px-4">
                      <span className="font-bold text-text block text-sm">{row.name}</span>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-text-muted text-xs">{row.slug}</span>
                        <span className="hidden items-center gap-1.5 lg:inline-flex">
                          {row.zone ? (
                            <Badge tone="neutral" className="whitespace-nowrap">
                              {row.zone}
                            </Badge>
                          ) : null}
                          <span className="font-mono text-xs font-medium text-text-secondary">
                            {row.postal_codes.length} PINs
                          </span>
                        </span>
                      </div>
                      <div className="mt-1.5">
                        <Badge tone={flagTone(row.flag)} className="whitespace-nowrap">
                          {FLAG_LABEL[row.flag] ?? row.flag}
                        </Badge>
                      </div>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-1 font-mono font-bold text-text lg:hidden">
                      <span className="font-sans font-medium text-text-secondary">PINs</span>
                      <span>{row.postal_codes.length}</span>
                    </td>
                    <td className="flex flex-col gap-1.5 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                      <span className="font-medium text-text-secondary lg:hidden">
                        Top Trades ({tradeEntries.length})
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 lg:max-w-[19rem]">
                        {tradeEntries.length === 0 ? (
                          <span className="text-text-muted italic">None</span>
                        ) : (
                          <>
                            {visibleTrades.map(([tradeName, count]) => (
                              <span
                                key={tradeName}
                                className="inline-flex rounded bg-surface-sunken px-2 py-0.5 text-xs font-medium border border-line"
                              >
                                {tradeName}{" "}
                                <span className="ml-1 font-bold text-text-secondary">({count})</span>
                              </span>
                            ))}
                            {hiddenTradeCount > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTrades((prev) => ({
                                    ...prev,
                                    [row.id]: !isExpanded,
                                  }))
                                }
                                className="inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold text-text-link hover:bg-selected-surface"
                              >
                                {isExpanded ? "Show top 4" : `+${hiddenTradeCount} more (${tradeEntries.length} total)`}
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </td>
                    <td className="flex flex-col gap-1.5 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                      <span className="font-medium text-text-secondary lg:hidden">Supply vs target</span>
                      <div>
                        <SupplyBar
                          approved={approvedCount}
                          target={row.target_partners}
                          flag={row.flag}
                        />
                        {row.trade_targets.length > 0 ? (
                          <div className="mt-1.5 space-y-1">
                            {row.trade_targets.map((trade) => (
                              <div key={trade.skill_code} className="flex items-center gap-2 text-xs">
                                <span className="w-20 truncate text-text-secondary">{trade.skill_name}</span>
                                <SupplyBar
                                  approved={trade.approved_partners}
                                  target={trade.target_partners}
                                  flag={trade.flag}
                                />
                              </div>
                            ))}
                          </div>
                        ) : null}
                        <div className="hidden mt-1.5 text-xs text-text-secondary tabular-nums lg:block">
                          Pipeline:{" "}
                          <span title="Under review">{underReview}</span>
                          <span className="text-text-muted"> / </span>
                          <span title="Changes required" className="text-warning-text">
                            {changesRequired}
                          </span>
                          <span className="text-text-muted"> / </span>
                          <span title="Submitted" className="text-text-muted">
                            {submitted}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-1 text-text-secondary lg:hidden">
                      <span className="font-medium text-text-secondary">Pipeline</span>
                      <span>
                        <span title="Under review">{underReview}</span>
                        <span className="text-text-muted"> / </span>
                        <span title="Changes required" className="text-warning-text">
                          {changesRequired}
                        </span>
                        <span className="text-text-muted"> / </span>
                        <span title="Submitted" className="text-text-muted">
                          {submitted}
                        </span>
                      </span>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4 lg:text-right">
                      <span className="font-sans font-medium text-text-secondary lg:hidden">Turned away 28d</span>
                      <div className="lg:flex lg:flex-col lg:items-end lg:gap-0.5">
                        <span
                          className="font-mono font-semibold text-danger-text tabular-nums"
                          title="Turned away (28d)"
                        >
                          {row.turned_away_28d_count}
                        </span>
                        <span
                          className="hidden text-xs font-medium text-warning-text tabular-nums lg:block"
                          title="Open asked PINs"
                        >
                          {row.open_asked_pins_count} asked PINs
                        </span>
                      </div>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-1 font-mono font-semibold text-warning-text lg:hidden">
                      <span className="font-sans font-medium text-text-secondary">Open Asked PINs</span>
                      <span>{row.open_asked_pins_count}</span>
                    </td>
                    <td className="flex items-center justify-between gap-3 py-1 font-mono text-text-secondary tabular-nums lg:table-cell lg:px-3 lg:py-3 xl:px-4 lg:text-right">
                      <span className="font-sans font-medium text-text-secondary lg:hidden">Bookings / expired 28d</span>
                      <span className="whitespace-nowrap">
                        {row.bookings_28d_count}
                        <span className="text-text-muted"> / </span>
                        <span className={row.offer_expiries_28d_count > 0 ? "text-warning-text" : ""}>
                          {row.offer_expiries_28d_count}
                        </span>
                      </span>
                    </td>
                    <td className="flex items-center justify-between gap-3 pt-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                      <span className="font-medium text-text-secondary lg:hidden">12-week trend</span>
                      <Sparkline points={row.trend} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

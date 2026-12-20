"use client";

import { experienceLabel } from "@vsolve/query/partner-preferences";
import { Badge, Button, EmptyState, ErrorState, Select, Spinner } from "@vsolve/ui";
import { Filter, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  usePartnerDirectory,
  usePartnerSkills,
  type PartnerDirectoryFilters,
} from "@/features/partners/queries";
import { PartnerSkillFilter } from "@/features/partners/view/partner-skill-filter";
import { useDebounced } from "@/features/shared/use-debounced";

import {
  ALL_DIRECTORY_STATUSES,
  STATUS_LABELS,
  STATUS_TONES,
  getInitials,
} from "../model/unified-meta";

const QUICK_STATUS_PILLS: { status: string; label: string }[] = [
  { status: "", label: "All" },
  { status: "APPROVED", label: "Approved" },
  { status: "UNDER_REVIEW", label: "In review" },
  { status: "SUSPENDED", label: "Suspended" },
  { status: "CHANGES_REQUIRED", label: "Changes req." },
];

const ROW_SKILL_LIMIT = 3;

export interface UnifiedDirectoryPaneProps {
  filters: PartnerDirectoryFilters;
  onFiltersChange: (filters: PartnerDirectoryFilters) => void;
  selectedPartnerId: string | null;
  onSelect: (partnerId: string) => void;
  onVisibleIdsChange?: (ids: string[]) => void;
}

export function UnifiedDirectoryPane({
  filters,
  onFiltersChange,
  selectedPartnerId,
  onSelect,
  onVisibleIdsChange,
}: UnifiedDirectoryPaneProps) {
  const [search, setSearch] = useState(filters.q ?? "");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearch(filters.q ?? "");
  }, [filters.q]);

  const debouncedQ = useDebounced(search.trim());
  const effectiveFilters: PartnerDirectoryFilters = useMemo(
    () => ({ ...filters, q: debouncedQ || undefined }),
    [filters, debouncedQ],
  );

  const directory = usePartnerDirectory(effectiveFilters);
  const skills = usePartnerSkills();

  const rows = useMemo(
    () => directory.data?.pages.flatMap((page) => page.results) ?? [],
    [directory.data],
  );

  useEffect(() => {
    onVisibleIdsChange?.(rows.map((row) => row.id));
  }, [rows, onVisibleIdsChange]);

  useEffect(() => {
    if (!filtersOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setFiltersOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFiltersOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filtersOpen]);

  const selectedSkills = filters.skills ?? [];
  const skillNames = useMemo(
    () => new Map((skills.data ?? []).map((skill) => [skill.code, skill.name])),
    [skills.data],
  );
  const activeFilterCount = (filters.status ? 1 : 0) + selectedSkills.length;

  function removeSkill(code: string) {
    onFiltersChange({
      ...filters,
      skills: selectedSkills.filter((entry) => entry !== code),
    });
  }

  return (
    <section
      aria-labelledby="roster-title"
      className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card"
    >
      {/* Compact Header + Search + Filters Popover */}
      <div className="shrink-0 space-y-2.5 border-b border-line p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 id="roster-title" className="text-sm font-bold text-text">
              Partner roster
            </h2>
            <span className="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-xs font-semibold tabular-nums text-text-secondary">
              {rows.length}
              {directory.hasNextPage ? "+" : ""}
            </span>
          </div>
          <span className="text-xs text-text-muted">A–Z by name</span>
        </div>

        {/* Search + Filter Popover Trigger */}
        <div ref={popoverRef} className="relative flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              aria-label="Search partners by name or mobile number"
              value={search}
              inputMode="search"
              onChange={(event) => {
                setSearch(event.target.value);
                if (!event.target.value.trim() && filters.q) {
                  onFiltersChange({ ...filters, q: undefined });
                }
              }}
              placeholder="Search name or mobile (+91)…"
              className="h-9 w-full rounded-control border border-line bg-canvas pl-8 pr-7 text-xs text-text placeholder:text-text-muted focus:border-navy-700 focus:outline-none"
            />
            {search ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearch("");
                  onFiltersChange({ ...filters, q: undefined });
                }}
                className="absolute inset-y-0 right-0 flex items-center pr-2 text-text-muted hover:text-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-haspopup="dialog"
            onClick={() => setFiltersOpen((prev) => !prev)}
            className={[
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-xs font-semibold transition-colors",
              filtersOpen || activeFilterCount > 0
                ? "border-navy-700 bg-selected-surface text-text-link"
                : "border-line bg-canvas text-text-secondary hover:border-line-strong hover:text-text",
            ].join(" ")}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 ? (
              <span className="rounded-full bg-navy-700 px-1.5 text-xs font-bold text-text-inverse tabular-nums">
                {activeFilterCount}
              </span>
            ) : null}
          </button>

          {filtersOpen ? (
            <div
              role="dialog"
              aria-label="Filter partner roster"
              className="absolute right-0 top-11 z-30 w-72 space-y-3 rounded-card border border-line bg-surface p-3.5 shadow-raised sm:w-80"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-text">Filter partners</span>
                {activeFilterCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      onFiltersChange({ ...filters, status: undefined, skills: [] });
                    }}
                    className="text-xs font-semibold text-text-link hover:underline"
                  >
                    Clear all
                  </button>
                ) : null}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="unified-dir-status"
                  className="block text-xs font-semibold text-text-secondary"
                >
                  Application status
                </label>
                <Select
                  id="unified-dir-status"
                  value={filters.status ?? ""}
                  onChange={(event) =>
                    onFiltersChange({
                      ...filters,
                      status: event.target.value || undefined,
                    })
                  }
                  className="h-9 py-0 text-xs"
                >
                  <option value="">Any status (all 8)</option>
                  {ALL_DIRECTORY_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-text-secondary">Skills (match any)</span>
                  <span className="text-text-muted">{selectedSkills.length} selected</span>
                </div>
                <PartnerSkillFilter
                  skills={skills.data ?? []}
                  selected={selectedSkills}
                  onChange={(codes) => onFiltersChange({ ...filters, skills: codes })}
                  isPending={skills.isPending}
                  isError={skills.isError}
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Quick Status Strip */}
        <div
          role="tablist"
          aria-label="Quick status filters"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-wrap"
        >
          {QUICK_STATUS_PILLS.map((pill) => {
            const isSelected = (filters.status ?? "") === pill.status;
            return (
              <button
                key={pill.label}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() =>
                  onFiltersChange({ ...filters, status: pill.status || undefined })
                }
                className={[
                  "shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold transition-colors",
                  isSelected
                    ? "bg-navy-900 text-text-inverse"
                    : "border border-line bg-canvas text-text-secondary hover:border-line-strong hover:text-text",
                ].join(" ")}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Removable Active Skill Chips */}
        {selectedSkills.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {selectedSkills.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => removeSkill(code)}
                aria-label={`Remove ${skillNames.get(code) ?? code}`}
                className="inline-flex items-center gap-1 rounded-full bg-signal-50 px-2.5 py-0.5 text-xs font-semibold text-signal-700 ring-1 ring-signal-200 hover:bg-signal-100"
              >
                <span>{skillNames.get(code) ?? code}</span>
                <X className="h-3 w-3" aria-hidden />
              </button>
            ))}
            <button
              type="button"
              onClick={() => onFiltersChange({ ...filters, skills: [] })}
              className="text-xs font-semibold text-text-link underline"
            >
              Clear {selectedSkills.length} skill filter
              {selectedSkills.length === 1 ? "" : "s"}
            </button>
          </div>
        ) : null}
      </div>

      {/* Directory List */}
      <div className="divide-y divide-line xl:max-h-[65dvh] xl:overflow-y-auto overscroll-contain">
        {directory.isError ? (
          <div className="p-4">
            <ErrorState
              severity="warning"
              title="Partners could not be loaded"
              message="Nothing is listed rather than a partial directory."
              actionLabel="Try again"
              onAction={() => void directory.refetch()}
            />
          </div>
        ) : directory.isPending ? (
          <div className="flex items-center gap-2 p-6 text-sm text-text-secondary">
            <Spinner size="sm" />
            Loading partners…
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            className="m-4"
            compact
            title="No matching partners"
            description={
              debouncedQ
                ? `No partner matches “${debouncedQ}”.`
                : "No partner matches these filters."
            }
          />
        ) : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {rows.map((row) => {
              const isSelected = selectedPartnerId === row.id;
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(row.id)}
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
                        {getInitials(row.display_name)}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate text-sm font-bold text-text">
                            {row.display_name?.trim() || "Unnamed partner"}
                          </span>
                          <Badge
                            tone={STATUS_TONES[row.application_status] ?? "neutral"}
                            className="shrink-0"
                          >
                            {STATUS_LABELS[row.application_status] ?? row.application_status}
                          </Badge>
                        </div>

                        {row.phone_number ? (
                          <p className="mt-0.5 text-xs font-medium tabular-nums text-text-secondary">
                            {row.phone_number}
                          </p>
                        ) : null}

                        <p className="mt-1 text-xs text-text-muted">
                          {experienceLabel(row) && experienceLabel(row) + " exp · "}{row.service_count} service
                          {row.service_count === 1 ? "" : "s"} · {row.service_area_count} area
                          {row.service_area_count === 1 ? "" : "s"}
                        </p>

                        {row.skills.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {row.skills.slice(0, ROW_SKILL_LIMIT).map((skill) => (
                              <span
                                key={skill.code}
                                className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-medium text-text-secondary ring-1 ring-line"
                              >
                                {skill.name}
                              </span>
                            ))}
                            {row.skills.length > ROW_SKILL_LIMIT ? (
                              <span
                                title={row.skills
                                  .slice(ROW_SKILL_LIMIT)
                                  .map((skill) => skill.name)
                                  .join(", ")}
                                className="px-1 py-0.5 text-xs font-semibold text-text-muted"
                              >
                                +{row.skills.length - ROW_SKILL_LIMIT} more
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {directory.hasNextPage ? (
          <div className="border-t border-line p-3">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => void directory.fetchNextPage()}
              loading={directory.isFetchingNextPage}
            >
              Load more partners
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

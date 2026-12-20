"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  FileText,
  Filter,
  MapPin,
  Search,
} from "lucide-react";
import {
  JOB_CATEGORIES,
  JOB_SALARY_PRESETS,
  JOB_SORT_OPTIONS,
  NO_JOB_FILTERS,
  activeJobFilterCount,
  toggleJobFilter,
  type JobFilters,
} from "@vsolve/query";
import { Sheet } from "@vsolve/ui";

import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";


/** From 700px the bottom sheets float as a card in the middle. */
const SHEET = "min-[700px]:mb-6 min-[700px]:max-w-[520px] min-[700px]:rounded-[24px]";

const OUTLINE_BASE = "flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface font-bold text-text";
const OUTLINE = `${OUTLINE_BASE} px-3.5 text-[13px]`;

export interface PhoneJobsControlsProps {
  query: string;
  onQueryChange: (query: string) => void;
  location: string;
  cities: readonly string[];
  onLocationChange: (location: string) => void;
  category: string;
  onCategoryChange: (category: string) => void;
  sort: string;
  onSortChange: (sort: string) => void;
  filters: JobFilters;
  workModeOptions: readonly { value: string; label: string }[];
  employmentTypeOptions: readonly { value: string; label: string }[];
  onFiltersChange: (filters: JobFilters) => void;
  /** How many jobs the draft filters would show; `null` while unknown. */
  draftCount: number | null;
  onDraftChange: (draft: JobFilters | null) => void;
  savedCount: number;
  savedOnly: boolean;
  onToggleSavedOnly: () => void;
  applicationsCount: number;
}

function CountBadge({ count, className = "" }: { count: number; className?: string }) {
  return (
    <span
      className={`grid h-[18px] min-w-[18px] place-items-center rounded-full bg-action px-1 text-[10px] font-extrabold text-action-text ${className}`}
    >
      {count}
    </span>
  );
}

function ChoiceList({
  options,
  value,
  onPick,
}: {
  options: readonly { value: string; label: string }[];
  value: string;
  onPick: (value: string) => void;
}) {
  return (
    <div className="flex flex-col py-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onPick(option.value)}
          className={`flex min-h-12 items-center justify-between rounded-xl px-3 text-left text-sm font-semibold ${
            value === option.value ? "bg-canvas font-extrabold text-[#B54700]" : "text-text"
          }`}
        >
          {option.label}
          {value === option.value ? <Check className="size-4" aria-hidden /> : null}
        </button>
      ))}
    </div>
  );
}

function Pill({ selected, label, onClick }: { selected: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`min-h-11 rounded-full border px-3.5 text-[13px] font-semibold ${
        selected ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface text-text"
      }`}
    >
      {label}
    </button>
  );
}

/** Everything above the job list below the desktop breakpoint, with its bottom sheets. */
export function PhoneJobsControls({
  query,
  onQueryChange,
  location,
  cities,
  onLocationChange,
  category,
  onCategoryChange,
  sort,
  onSortChange,
  filters,
  workModeOptions,
  employmentTypeOptions,
  onFiltersChange,
  draftCount,
  onDraftChange,
  savedCount,
  savedOnly,
  onToggleSavedOnly,
  applicationsCount,
}: PhoneJobsControlsProps) {
  const router = useRouter();
  const [sheet, setSheet] = useState<"location" | "sort" | "filters" | null>(null);
  const [draft, setDraft] = useState<JobFilters>(filters);

  // Typing searches after a short pause, so each keystroke is not a request.
  const [text, setText] = useState(query);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    setText((current) => (current.trim() === query ? current : query));
  }, [query]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const type = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onQueryChange(value.trim()), 300);
  };
  // Speech shows as it is heard; the finished words search straight away.
  const voice = useVoiceInput({
    onPartial: setText,
    onFinal: (value) => {
      clearTimeout(timer.current);
      setText(value);
      onQueryChange(value.trim());
    },
  });

  const close = () => {
    setSheet(null);
    onDraftChange(null);
  };
  const edit = (next: JobFilters) => {
    setDraft(next);
    onDraftChange(next);
  };

  const activeCount = activeJobFilterCount(filters);
  // `history.length` also counts other websites; the Navigation API counts only this one.
  const goBack = () => {
    const { navigation } = window as { navigation?: { canGoBack?: boolean } };
    if (navigation?.canGoBack ?? window.history.length > 1) router.back();
    else router.push("/");
  };

  const sortLabel = JOB_SORT_OPTIONS.find((option) => option.value === sort)?.label ?? JOB_SORT_OPTIONS[0].label;
  const chips = [
    { value: "", label: "All jobs" },
    ...JOB_CATEGORIES.map((row) => ({ value: row.key as string, label: row.label })),
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="-mb-1 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex min-h-11 items-center gap-1 pr-2 text-sm font-bold text-text"
        >
          <ChevronLeft className="size-[18px]" aria-hidden />
          Back
        </button>
        <button
          type="button"
          onClick={() => setSheet("location")}
          aria-label={`Location: ${location || "All locations"}`}
          className="inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-bold text-text"
        >
          <MapPin className="size-3.5 shrink-0 text-[#B54700]" aria-hidden />
          <span className="truncate">{location || "All locations"}</span>
          <ChevronDown className="size-3.5 shrink-0" aria-hidden />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h1 className="whitespace-nowrap text-[21px] font-extrabold tracking-tight text-text min-[380px]:text-2xl">
          Find jobs
        </h1>
        {/* Signed out too: saved jobs are on the device, and My Applications asks to log in. */}
      <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSavedOnly}
            aria-pressed={savedOnly}
            aria-label={`Saved jobs (${savedCount})`}
            className={`relative grid h-11 w-10 place-items-center rounded-xl border bg-surface text-text min-[380px]:w-11 ${
              savedOnly ? "border-action" : "border-line"
            }`}
          >
            <Bookmark className={`size-[18px] ${savedOnly ? "fill-current" : ""}`} aria-hidden />
            {savedCount > 0 ? <CountBadge count={savedCount} className="absolute -right-1.5 -top-1.5" /> : null}
          </button>
          <Link href="/listings/my-applications" className={`${OUTLINE_BASE} px-2.5 text-xs min-[380px]:px-3.5 min-[380px]:text-[13px]`}>
            <FileText className="size-4" aria-hidden />
            My Applications
            {applicationsCount > 0 ? <CountBadge count={applicationsCount} /> : null}
          </Link>
      </div>
      </div>

      <div className="relative">
        <label className="flex min-h-[50px] items-center gap-2.5 rounded-2xl border border-line bg-surface pr-2 pl-3.5 focus-within:border-navy-900">
          <Search className="size-[18px] shrink-0 text-text-muted" aria-hidden />
          <input
            type="search"
            value={text}
            onChange={(event) => type(event.target.value)}
            placeholder={voicePlaceholder(voice.listening, "Job title or skill", "electrician")}
            aria-label="Search jobs"
            // 16px stops iOS zooming the page when the field is focused.
            className="min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-text-muted"
          />
          <VoiceMicButton voice={voice} />
        </label>
        <VoiceMessage voice={voice} />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            edit(filters);
            setSheet("filters");
          }}
          className={`${OUTLINE} justify-between`}
        >
          <span className="flex items-center gap-2">
            <Filter className="size-4" aria-hidden />
            Filters
          </span>
          {activeCount > 0 ? <CountBadge count={activeCount} /> : null}
        </button>
        <button
          type="button"
          onClick={() => setSheet("sort")}
          aria-label={`Sort by: ${sortLabel}`}
          className={`${OUTLINE_BASE} justify-between px-2.5 text-left text-[13px] min-[380px]:px-3.5`}
        >
          <span className="min-w-0">{sortLabel}</span>
          <ChevronDown className="size-4 shrink-0" aria-hidden />
        </button>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none]">
        {chips.map((chip) => (
          <button
            key={chip.value}
            type="button"
            aria-pressed={category === chip.value}
            onClick={() => onCategoryChange(chip.value)}
            className={`min-h-10 shrink-0 rounded-full px-4 text-[13px] ${
              category === chip.value
                ? "bg-navy-900 font-bold text-white"
                : "bg-[#F3F0EB] font-semibold text-text"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <Sheet
        className={SHEET}
        open={sheet === "location"}
        onOpenChange={(open) => !open && close()}
        title="Choose location"
      >
        <ChoiceList
          value={location}
          options={[{ value: "", label: "All locations" }, ...cities.map((city) => ({ value: city, label: city }))]}
          onPick={(value) => {
            onLocationChange(value);
            close();
          }}
        />
      </Sheet>

      <Sheet className={SHEET} open={sheet === "sort"} onOpenChange={(open) => !open && close()} title="Sort by">
        <ChoiceList
          value={sort}
          options={JOB_SORT_OPTIONS}
          onPick={(value) => {
            onSortChange(value);
            close();
          }}
        />
      </Sheet>

      <Sheet
        className={SHEET}
        open={sheet === "filters"}
        onOpenChange={(open) => !open && close()}
        title="Filters"
        footer={
          <div className="grid w-full grid-cols-[1fr_1.6fr] gap-2.5">
            <button
              type="button"
              onClick={() => edit(NO_JOB_FILTERS)}
              className={`${OUTLINE} justify-center`}
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => {
                onFiltersChange(draft);
                close();
              }}
              className="min-h-11 rounded-xl bg-action text-[13px] font-extrabold text-action-text"
            >
              {draftCount === null ? "Show jobs" : `Show ${draftCount} ${draftCount === 1 ? "job" : "jobs"}`}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-4 py-2">
          <fieldset>
            <legend className="mb-2 text-[13px] font-bold text-text">Work mode</legend>
            <div className="flex flex-wrap gap-2">
              {workModeOptions.map((option) => (
                <Pill
                  key={option.value}
                  label={option.label}
                  selected={draft.workModes.includes(option.value)}
                  onClick={() => edit({ ...draft, workModes: toggleJobFilter(draft.workModes, option.value) })}
                />
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-[13px] font-bold text-text">Employment type</legend>
            <div className="flex flex-wrap gap-2">
              {employmentTypeOptions.map((option) => (
                <Pill
                  key={option.value}
                  label={option.label}
                  selected={draft.employmentTypes.includes(option.value)}
                  onClick={() =>
                    edit({ ...draft, employmentTypes: toggleJobFilter(draft.employmentTypes, option.value) })
                  }
                />
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-[13px] font-bold text-text">Pays up to (per month)</legend>
            <div className="flex flex-wrap gap-2">
              {JOB_SALARY_PRESETS.map((preset) => (
                <Pill
                  key={preset.value}
                  label={preset.label}
                  selected={draft.minSalary === preset.value}
                  onClick={() =>
                    edit({
                      ...draft,
                      minSalary: draft.minSalary === preset.value ? undefined : preset.value,
                    })
                  }
                />
              ))}
            </div>
          </fieldset>
        </div>
      </Sheet>
    </div>
  );
}

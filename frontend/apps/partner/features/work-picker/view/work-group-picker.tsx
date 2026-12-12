"use client";

import { Badge, Button, Input, Sheet, cn, useT } from "@vsolve/ui";
import type { MainCategory, OfferableService, WorkKind } from "@vsolve/query/partner-work";
import {
  WORK_KINDS,
  fieldsWithWork,
  isGroupPicked,
  pickSummary,
  pickedGroupsByField,
  pickedJobCount,
  searchWorkGroups,
  toggleGroup,
  workGroups,
  type WorkGroup,
} from "@vsolve/query/partner-work-picker";
import { Check, Search, Wrench } from "lucide-react";
import { useMemo, useState } from "react";

import { SelectableRow } from "@/features/application/view/selectable-row";

import { WorkKindLegend, WorkKindTag } from "./work-kind-tag";

export interface WorkGroupPickerProps {
  mainCategories: readonly MainCategory[];
  services: readonly OfferableService[];
  /** Every picked variant id, whatever its kind. */
  picked: readonly string[];
  onChange: (picked: string[]) => void;
  disabled?: boolean;
  /** Only these kinds are offered ("Add work" offers team and project work). */
  kinds?: readonly WorkKind[];
  /** Variants already the Partner's: shown ticked and locked. */
  locked?: ReadonlySet<string>;
  /** Group keys with a pick that cannot be sent yet. */
  notOpenYet?: ReadonlySet<string>;
}

/**
 * "Work you do": fields, then the photo tiles a customer taps, then the jobs inside a tile.
 *
 * Picking a tile takes every job in it; "Choose jobs" unticks the few the Partner does not do.
 * Search looks across every field at once. The rules live in `@vsolve/query/partner-work-picker`,
 * shared with the phone app.
 */
export function WorkGroupPicker({
  mainCategories,
  services,
  picked,
  onChange,
  disabled = false,
  kinds,
  locked,
  notOpenYet,
}: WorkGroupPickerProps) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [chosenField, setChosenField] = useState<string | null>(null);
  const [jobsOf, setJobsOf] = useState<WorkGroup | null>(null);

  const groups = useMemo(() => workGroups(services, { kinds }), [services, kinds]);
  const fields = useMemo(
    () => fieldsWithWork(mainCategories, services, kinds),
    [mainCategories, services, kinds],
  );
  const counts = useMemo(() => pickedGroupsByField(groups, picked), [groups, picked]);
  const shownKinds = useMemo(
    () => WORK_KINDS.filter((kind) => groups.some((group) => group.kinds.includes(kind))),
    [groups],
  );

  const field =
    chosenField ??
    fields.find((candidate) => counts.has(candidate.name))?.name ??
    fields[0]?.name ??
    null;
  const term = search.trim();
  const shown = term
    ? searchWorkGroups(groups, term)
    : groups.filter((group) => group.categoryName === field);
  const summary = pickSummary(groups, picked);
  const lockedIds = locked ?? new Set<string>();

  function toggle(group: WorkGroup) {
    if (disabled) return;
    const open = group.variantIds.filter((id) => !lockedIds.has(id));
    const next = toggleGroup({ variantIds: open }, picked);
    onChange(next);
  }

  if (fields.length === 0) {
    return (
      <p className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
        {t("work.picker.empty")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <WorkKindLegend kinds={shownKinds} />

      <label className="relative block">
        <span className="sr-only">{t("work.picker.search.label")}</span>
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted"
        />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("work.picker.search.placeholder")}
          className="pl-9"
        />
      </label>

      {term ? null : (
        <section aria-labelledby="work-fields">
          <h3 id="work-fields" className="text-xs font-bold uppercase tracking-wider text-text-muted">
            {t("work.picker.fields")}
          </h3>
          <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
            {fields.map((candidate) => {
              const active = candidate.name === field;
              const count = counts.get(candidate.name) ?? 0;
              return (
                <button
                  key={candidate.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setChosenField(candidate.name)}
                  className={cn(
                    "flex w-24 shrink-0 flex-col items-center gap-1.5 rounded-card border p-2 text-center transition-colors",
                    active
                      ? "border-action bg-selected-surface"
                      : "border-line bg-surface hover:border-warm-600",
                  )}
                >
                  <Photo url={candidate.imageUrl} className="size-14 rounded-control" />
                  <span className="line-clamp-2 text-xs font-semibold leading-4 text-navy-900">
                    {candidate.name}
                  </span>
                  {count > 0 ? (
                    <span className="rounded-full bg-action px-1.5 text-[10px] font-bold leading-4 text-white">
                      {t("work.picker.fieldPicked", { count })}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section aria-labelledby="work-groups" className="flex flex-col gap-2">
        <h3 id="work-groups" className="text-sm font-bold text-navy-900">
          {term
            ? t("work.picker.searchResults", { term })
            : t("work.picker.groupsIn", { field: field ?? "" })}
        </h3>
        {shown.length === 0 ? (
          <p className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
            {t("work.picker.noResults", { term })}
          </p>
        ) : (
          <ul className="grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-3">
            {shown.map((group) => (
              <li key={group.key}>
                <GroupTile
                  group={group}
                  picked={picked}
                  lockedIds={lockedIds}
                  disabled={disabled}
                  showField={Boolean(term)}
                  notOpenYet={notOpenYet?.has(group.key) ?? false}
                  onToggle={() => toggle(group)}
                  onChooseJobs={() => setJobsOf(group)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <p
        role="status"
        className={cn(
          "rounded-control px-3 py-2 text-sm font-semibold",
          summary.groups > 0 ? "bg-selected-surface text-navy-900" : "bg-surface-sunken text-text-secondary",
        )}
      >
        {summary.groups > 0
          ? t("work.picker.summary", { groups: summary.groups, jobs: summary.jobs })
          : t("work.picker.summaryNone")}
      </p>

      {jobsOf ? (
        <JobsSheet
          group={jobsOf}
          picked={picked}
          lockedIds={lockedIds}
          disabled={disabled}
          onChange={onChange}
          onClose={() => setJobsOf(null)}
        />
      ) : null}
    </div>
  );
}

function Photo({ url, className }: { url: string; className?: string }) {
  if (!url) {
    return (
      <span
        aria-hidden
        className={cn("grid place-items-center bg-surface-sunken text-text-muted", className)}
      >
        <Wrench className="size-5" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" loading="lazy" className={cn("object-cover", className)} />
  );
}

function GroupTile({
  group,
  picked,
  lockedIds,
  disabled,
  showField,
  notOpenYet,
  onToggle,
  onChooseJobs,
}: {
  group: WorkGroup;
  picked: readonly string[];
  lockedIds: ReadonlySet<string>;
  disabled: boolean;
  showField: boolean;
  notOpenYet: boolean;
  onToggle: () => void;
  onChooseJobs: () => void;
}) {
  const t = useT();
  const isLocked = group.variantIds.every((id) => lockedIds.has(id));
  const selected = isLocked || isGroupPicked(group, picked);
  const total = group.services.length;
  const count = pickedJobCount(group, picked);

  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-card border bg-surface transition-colors",
        selected ? "border-action ring-1 ring-action" : "border-line",
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        disabled={disabled || isLocked}
        onClick={onToggle}
        className="flex flex-1 flex-col text-left disabled:cursor-default"
      >
        <span className="relative block aspect-[4/3] w-full">
          <Photo url={group.imageUrl} className="absolute inset-0 size-full" />
          <span
            aria-hidden
            className={cn(
              "absolute right-2 top-2 grid size-6 place-items-center rounded-full border-2",
              selected ? "border-action bg-action text-white" : "border-white bg-black/30 text-transparent",
            )}
          >
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        </span>
        <span className="flex flex-1 flex-col gap-1.5 p-2.5">
          {showField ? (
            <span className="text-[11px] font-semibold text-text-muted">{group.categoryName}</span>
          ) : null}
          <span className="line-clamp-2 text-sm font-bold leading-5 text-navy-900">{group.name}</span>
          <span className="flex flex-wrap gap-1">
            {group.kinds.map((kind) => (
              <WorkKindTag key={kind} kind={kind} />
            ))}
          </span>
          <span className="text-xs text-text-muted">
            {isLocked
              ? t("work.add.already")
              : selected
                ? t("work.picker.jobsPicked", { picked: count, total })
                : t("work.picker.jobs", { count: total })}
          </span>
          {notOpenYet ? <Badge tone="warning">{t("work.picker.notOpenYet")}</Badge> : null}
        </span>
      </button>
      {selected && !isLocked && total > 1 ? (
        <button
          type="button"
          onClick={onChooseJobs}
          disabled={disabled}
          className="border-t border-line px-2.5 py-2 text-left text-xs font-bold text-navy-700 hover:bg-surface-sunken"
        >
          {t("work.picker.chooseJobs")}
        </button>
      ) : null}
    </div>
  );
}

function JobsSheet({
  group,
  picked,
  lockedIds,
  disabled,
  onChange,
  onClose,
}: {
  group: WorkGroup;
  picked: readonly string[];
  lockedIds: ReadonlySet<string>;
  disabled: boolean;
  onChange: (picked: string[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const mixed = group.kinds.length > 1;
  return (
    <Sheet
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t("work.picker.jobsSheet.title", { group: group.name })}
      description={t("work.picker.jobsSheet.description")}
      footer={
        <Button block onClick={onClose}>
          {t("work.picker.jobsSheet.done")}
        </Button>
      }
    >
      <ul className="flex list-none flex-col gap-2 p-0">
        {group.services.map((service) => {
          const isLocked = service.variantIds.every((id) => lockedIds.has(id));
          const checked = isLocked || service.variantIds.some((id) => picked.includes(id));
          return (
            <li key={service.serviceId}>
              <SelectableRow
                checked={checked}
                disabled={disabled || isLocked}
                onChange={() =>
                  onChange(
                    checked
                      ? picked.filter((id) => !service.variantIds.includes(id))
                      : Array.from(new Set([...picked, ...service.variantIds])),
                  )
                }
                label={service.serviceName}
                caption={mixed ? t(`work.kind.${service.workKind}`) : undefined}
              />
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

"use client";

import { cn, useT } from "@vsolve/ui";
import type { WorkKind } from "@vsolve/query/partner-work";
import { ClipboardList, IndianRupee, Users } from "lucide-react";

const ICONS = {
  FIXED_PRICE: IndianRupee,
  TEAM_WORK: Users,
  VISIT_AND_QUOTE: ClipboardList,
} as const;

const TONES: Record<WorkKind, string> = {
  FIXED_PRICE: "bg-success-surface text-success-text ring-success-line",
  TEAM_WORK: "bg-info-surface text-info-text ring-info-line",
  VISIT_AND_QUOTE: "bg-signal-50 text-signal-700 ring-signal-200",
};

/** How the work comes in, as a small tag with its own icon, so it is never colour alone. */
export function WorkKindTag({ kind, className }: { kind: WorkKind; className?: string }) {
  const t = useT();
  const Icon = ICONS[kind];
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ring-1 ring-inset",
        TONES[kind],
        className,
      )}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="min-w-0">{t(`work.kind.${kind}`)}</span>
    </span>
  );
}

/** The three kinds with one line each: shown once, above the tiles, so every tag is explained. */
export function WorkKindLegend({ kinds }: { kinds: readonly WorkKind[] }) {
  const t = useT();
  return (
    <ul className="grid list-none gap-1.5 p-0 sm:grid-cols-3">
      {kinds.map((kind) => (
        <li key={kind} className="flex flex-col gap-1 rounded-control border border-line bg-surface p-2.5">
          <WorkKindTag kind={kind} className="self-start" />
          <span className="text-xs leading-5 text-text-secondary">{t(`work.kind.${kind}.help`)}</span>
        </li>
      ))}
    </ul>
  );
}

"use client";

import { cn } from "@vsolve/ui";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * The one tab bar on the Rentals, Stays and Jobs pages, so the three read the same way.
 *
 * The open tab is kept in `?tab=`, so a link or a refresh lands on the same tab.
 */
export interface ServiceTab<K extends string> {
  key: K;
  label: string;
}

export function useServiceTab<K extends string>(tabs: readonly ServiceTab<K>[]): [K, (next: K) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get("tab");
  const first = tabs[0];
  if (!first) throw new Error("useServiceTab needs at least one tab");
  const active = (tabs.find((tab) => tab.key === raw) ?? first).key;
  const select = (next: K) => {
    const query = new URLSearchParams(params.toString());
    if (next === first.key) query.delete("tab");
    else query.set("tab", next);
    const search = query.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };
  return [active, select];
}

export function ServiceTabs<K extends string>({
  tabs,
  active,
  onChange,
  label,
  counts,
  urgent,
}: {
  tabs: readonly ServiceTab<K>[];
  active: K;
  onChange: (next: K) => void;
  label: string;
  /** How many things wait in a tab. Nothing is shown for none. */
  counts?: Partial<Record<K, number>>;
  /** The tab whose count is red, because someone may be in danger. */
  urgent?: K;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      // Wraps instead of scrolling, so no tab is ever hidden off the edge.
      className="flex min-w-0 flex-wrap gap-x-1 border-b border-line"
    >
      {tabs.map((tab) => {
        const selected = active === tab.key;
        const waiting = counts?.[tab.key] ?? 0;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={selected}
            className={cn(
              // An underline, not a raised chip: the open tab must read at a glance on any background.
              "min-h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors",
              "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring",
              selected
                ? "border-action text-navy-900"
                : "border-transparent text-text-secondary hover:border-line-strong hover:text-text",
            )}
            onClick={() => onChange(tab.key)}
          >
            {tab.label}
            {waiting ? (
              <span
                className={cn(
                  "ml-1.5 inline-flex min-w-5 justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
                  tab.key === urgent ? "bg-danger-surface text-danger-text" : "bg-surface-sunken text-text-secondary",
                )}
              >
                {waiting}
                <span className="sr-only"> waiting</span>
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Shared wrap container for pill/chip strips and action rows so every filter option
 * remains visible cleanly across desktop columns and mobile viewports without clipping.
 */
export const CHIP_STRIP_STYLES =
  "flex min-w-0 max-w-full flex-wrap items-center gap-2 pb-0.5";

export function chipStripStyles(className?: string): string {
  return cn(CHIP_STRIP_STYLES, className);
}

/**
 * A filter chip (a period, a stage, a kind) under a tab. The selected chip is filled so it never
 * blends into the page, which the bare segment style does when it has no track behind it.
 */
export function filterChipStyles(selected: boolean, className?: string): string {
  return cn(
    "inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold transition-colors sm:min-h-8",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
    selected
      ? "border-navy-900 bg-navy-900 text-warm-0"
      : "border-line bg-surface text-text-secondary hover:border-line-strong hover:text-text",
    className,
  );
}

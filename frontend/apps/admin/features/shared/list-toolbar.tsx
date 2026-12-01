"use client";

import { LoadMore, Skeleton, cn } from "@vsolve/ui";
import { ChevronRight, Phone, Search, X } from "lucide-react";
import Link from "next/link";
import { useId, useRef, type ReactNode } from "react";

import { maskId } from "./identifiers";

export const LIST_MOBILE_LABEL =
  "mb-0.5 block text-xs font-bold uppercase tracking-[0.06em] text-text-muted xl:hidden";

/**
 * Stage/filter button styling shared across Operations list toolbars.
 * Uses high-contrast filled ink when selected and quiet surface hover when unselected.
 */
export function stageTabStyles(selected: boolean, tone: "default" | "danger" = "default"): string {
  return cn(
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-3 text-xs font-semibold transition-colors lg:min-h-8 lg:text-[13px]",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
    selected
      ? tone === "danger"
        ? "bg-danger-text text-text-inverse"
        : "bg-text text-text-inverse"
      : tone === "danger"
        ? "border border-danger-line/80 bg-danger-surface/50 text-danger-text hover:bg-danger-surface"
        : "text-text-secondary hover:bg-surface-sunken hover:text-text",
  );
}

export function InlineSearchInput({
  label,
  placeholder,
  value,
  onChange,
  onClear,
  className,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (next: string) => void;
  onClear: () => void;
  className?: string;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className={cn("relative min-w-0", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
      />
      <input
        ref={inputRef}
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-control border border-line-strong/60 bg-surface-sunken pl-9 pr-8 text-base text-text placeholder:text-text-muted transition-colors focus:border-navy-700 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-focus-ring lg:h-8 lg:text-[13px]"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onClear();
            inputRef.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded text-text-muted hover:bg-surface-sunken hover:text-text lg:h-6 lg:w-6"
        >
          <X aria-hidden className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function ListLoadingSkeleton({ label }: { label: string }) {
  return (
    <div className="divide-y divide-line">
      <p className="sr-only">{label}</p>
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-56 max-w-full" />
            <Skeleton className="h-3 w-40 max-w-full" />
          </div>
          <Skeleton className="hidden h-5 w-24 sm:block" />
        </div>
      ))}
    </div>
  );
}

export function ListCardFooter({
  count,
  noun,
  pluralNoun,
  query,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  count: number;
  noun: string;
  pluralNoun: string;
  query: string;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-sunken px-4 py-3 text-xs text-text-muted sm:px-5">
      <span>
        Showing <strong className="font-semibold text-text tabular-nums">{count}</strong>{" "}
        {count === 1 ? noun : pluralNoun}
        {query ? ` matching “${query}”` : ""}
      </span>
      <LoadMore
        hasMore={hasMore}
        loading={loadingMore}
        onLoadMore={onLoadMore}
        className="py-0"
      />
    </div>
  );
}

/** Date boxes in a list toolbar: 16px text on phones so the browser does not zoom in. */
export const DATE_FIELD_LABEL =
  "flex h-11 items-center justify-between gap-2 rounded-control border border-line-strong/60 bg-surface-sunken px-2.5 text-xs transition-colors focus-within:border-navy-700 focus-within:bg-surface focus-within:ring-2 focus-within:ring-focus-ring lg:h-8";
export const DATE_FIELD_INPUT =
  "min-w-0 bg-transparent text-base font-medium text-text focus:outline-none lg:text-[12.5px]";

/** The row an Operations list shares: the grid, the cells and the Open link. */
export function ListRow({
  gridCols,
  className,
  children,
}: {
  gridCols: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      className={cn(
        "grid grid-cols-1 gap-x-4 gap-y-3 p-4 transition-colors hover:bg-surface-hover",
        "min-[480px]:grid-cols-2 sm:px-5 lg:grid-cols-3",
        "xl:items-center xl:gap-x-3 xl:gap-y-0 xl:py-3.5",
        gridCols,
        className,
      )}
    >
      {children}
    </li>
  );
}

export function ListTitleCell({
  href,
  title,
  area,
  id,
}: {
  href: string;
  title: string;
  area: string;
  id: string;
}) {
  return (
    <div className="order-1 min-w-0 min-[480px]:col-span-2 lg:col-span-2 xl:order-none xl:col-span-1">
      <Link
        href={href}
        className="block text-sm font-semibold leading-snug text-text hover:text-text-link hover:underline"
      >
        {title}
      </Link>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-text-muted">
        <span>{area || "No area"}</span>
        <span aria-hidden>·</span>
        <span className="font-mono text-xs" title={id}>
          {maskId(id)}
        </span>
      </p>
    </div>
  );
}

/** A labelled cell; the label shows only below `xl`, where the column header is hidden. */
export function ListCell({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("order-3 min-w-0 xl:order-none", className)}>
      <span className={LIST_MOBILE_LABEL}>{label}</span>
      {children}
    </div>
  );
}

export function ListContactCell({
  label,
  name,
  phone,
  emptyText = "—",
}: {
  label: string;
  name: string;
  phone: string;
  emptyText?: string;
}) {
  return (
    <ListCell label={label}>
      <p className={cn("truncate text-sm xl:text-[13px]", name ? "font-medium text-text" : "text-text-muted")}>
        {name || emptyText}
      </p>
      {phone ? (
        <a
          href={`tel:${phone}`}
          className="mt-0.5 inline-flex min-h-11 items-center gap-1 text-xs text-text-secondary hover:text-text hover:underline xl:min-h-0"
        >
          <Phone aria-hidden className="size-3 shrink-0" />
          {phone}
        </a>
      ) : null}
    </ListCell>
  );
}

export function ListStatusCell({ children }: { children: ReactNode }) {
  return (
    <div className="order-2 flex flex-wrap items-center gap-1.5 min-[480px]:col-span-2 lg:col-span-1 lg:justify-self-end xl:order-none xl:col-span-1 xl:justify-self-start">
      {children}
    </div>
  );
}

export function ListActionCell({ href, noun }: { href: string; noun: string }) {
  return (
    <div className="order-4 flex items-center justify-end border-t border-line pt-2.5 min-[480px]:col-span-2 lg:col-span-3 xl:order-none xl:col-span-1 xl:border-t-0 xl:pt-0">
      <Link
        href={href}
        className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-text-link hover:underline xl:min-h-0"
      >
        Open <span className="xl:sr-only">{noun}</span>
        <ChevronRight aria-hidden className="size-4" />
      </Link>
    </div>
  );
}

/** The column header shown from `xl` up. */
export function ListColumnHeader({ gridCols, children }: { gridCols: string; children: ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "hidden border-b border-line bg-surface-sunken px-5 py-2.5 text-xs font-bold uppercase tracking-[0.06em] text-text-muted xl:grid xl:gap-3",
        gridCols,
      )}
    >
      {children}
    </div>
  );
}

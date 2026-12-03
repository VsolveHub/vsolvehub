"use client";

import { Bell, ChevronDown, LogOut, Search, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { useCaseQueueSummary } from "../cases/queries";
import { useShortcutLabel } from "./quick-search";

function splitAccountIdentity(displayName: string, roleSubtitle?: string) {
  const trimmed = displayName.trim() || "Your account";
  const match = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(trimmed);
  if (match && match[1] && match[2]) {
    return {
      primary: match[1].trim(),
      secondary: match[2].trim(),
    };
  }
  return {
    primary: trimmed,
    secondary: roleSubtitle,
  };
}

export function NotificationBellLink({ compact = false }: { compact?: boolean }) {
  const { data: counts } = useCaseQueueSummary();
  const mine = Number((counts as Record<string, unknown> | undefined)?.mine_open) || 0;
  const breaching = Number((counts as Record<string, unknown> | undefined)?.breaching_sla) || 0;
  const holding = Number((counts as Record<string, unknown> | undefined)?.holding_payout) || 0;
  // The three figures overlap (one case can be mine, past its SLA and holding a payout), so they
  // are never added together: the label states each one and the dot shows if any is non-zero.
  const attentionParts = [
    mine > 0 ? `${mine} of yours open` : null,
    breaching > 0 ? `${breaching} past SLA` : null,
    holding > 0 ? `${holding} holding a payout` : null,
  ].filter((part): part is string => part !== null);
  const needsAttention = attentionParts.length > 0;

  return (
    <Link
      href="/operations/cases"
      aria-label={needsAttention ? `Cases needing attention: ${attentionParts.join(", ")}` : "My cases"}
      title="Cases & alerts"
      className={`grid shrink-0 place-items-center rounded-xl border border-line bg-surface text-text-secondary shadow-2xs transition-colors hover:border-line-strong hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action ${
        compact ? "h-9 w-9" : "h-10 w-10"
      }`}
    >
      <span className="relative inline-flex items-center justify-center">
        <Bell aria-hidden className="h-[18px] w-[18px]" />
        {needsAttention ? (
          <span
            aria-hidden
            className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-action ring-2 ring-surface"
          />
        ) : null}
      </span>
    </Link>
  );
}

export function AccountMenu({
  displayName,
  avatarSource,
  roleSubtitle,
  compact = false,
  onSignOut,
  signingOut,
}: {
  displayName: string;
  avatarSource?: string;
  roleSubtitle?: string;
  compact?: boolean;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const items = () =>
      Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const list = items();
        if (list.length === 0) return;
        event.preventDefault();
        const at = list.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === "ArrowDown" ? (at + 1) % list.length : (at - 1 + list.length) % list.length;
        list[next]?.focus();
      } else if (event.key === "Tab") {
        setOpen(false);
      }
    };
    // Move focus into the menu so the arrow keys have somewhere to start.
    items()[0]?.focus();
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const { primary, secondary } = splitAccountIdentity(displayName, roleSubtitle);
  const initialSource = (avatarSource || primary).trim();
  const initial = initialSource.charAt(0).toUpperCase() || "?";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? "Mobile account menu" : "Account menu"}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex items-center gap-2.5 rounded-xl py-1 transition-colors hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action ${
          compact ? "h-9 px-1" : "h-11 pl-1 pr-2"
        }`}
      >
        <span
          aria-hidden
          className={`grid shrink-0 place-items-center rounded-full bg-navy-900 font-bold text-white ${
            compact ? "h-8 w-8 text-xs" : "h-9 w-9 text-sm"
          }`}
        >
          {initial}
        </span>
        {!compact ? (
          <>
            <span className="hidden min-w-0 max-w-[10rem] flex-col text-left lg:flex">
              <span className="truncate text-sm font-bold leading-tight text-text">{primary}</span>
              {secondary ? (
                <span className="truncate text-xs font-medium leading-tight text-text-muted">
                  {secondary}
                </span>
              ) : null}
            </span>
            <ChevronDown aria-hidden className="ml-0.5 h-4 w-4 shrink-0 text-text-muted" />
          </>
        ) : null}
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          className="absolute right-0 top-full z-40 mt-2 w-56 rounded-card border border-line bg-surface p-1.5 shadow-raised"
        >
          <p className="truncate border-b border-line px-3 pb-2 pt-1.5 text-xs text-text-secondary">
            {displayName}
          </p>
          <Link
            href="/operations/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="mt-1.5 flex items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-sunken hover:text-text"
          >
            <User aria-hidden className="h-4 w-4" />
            My profile
          </Link>
          <button
            type="button"
            role="menuitem"
            disabled={signingOut}
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="flex w-full items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-medium text-text-secondary transition-colors hover:bg-surface-sunken hover:text-text disabled:opacity-60"
          >
            <LogOut aria-hidden className="h-4 w-4" />
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The slim bar above every page on desktop/tablet screens: rounded search trigger (`Ctrl K`),
 * case notification bell, and two-line account menu.
 */
export function TopBar({
  displayName,
  avatarSource,
  roleSubtitle,
  onOpenSearch,
  onSignOut,
  signingOut,
}: {
  displayName: string;
  avatarSource?: string;
  roleSubtitle?: string;
  onOpenSearch: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const shortcut = useShortcutLabel();
  return (
    <header className="sticky top-0 z-20 hidden h-16 shrink-0 border-b border-line bg-canvas/90 backdrop-blur lg:block">
      <div className="mx-auto flex h-full w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label={`Find a screen, ${shortcut}`}
          className="flex h-11 min-w-0 flex-1 max-w-[34rem] items-center gap-3 rounded-2xl border border-line bg-surface pl-4 pr-2.5 text-left text-sm text-text-muted shadow-2xs transition-colors hover:border-line-strong focus-visible:border-action focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-action/20"
        >
          <Search aria-hidden className="h-4 w-4 shrink-0 text-text-muted" />
          <span className="min-w-0 flex-1 truncate">
            Go to a screen…
          </span>
          <kbd className="hidden shrink-0 rounded-lg border border-line/70 bg-surface-sunken px-2.5 py-1 font-mono text-xs font-medium text-text-secondary lg:inline-block">
            {shortcut}
          </kbd>
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          <NotificationBellLink />
          <span aria-hidden className="mx-1 h-6 w-px bg-line" />
          <AccountMenu
            displayName={displayName}
            avatarSource={avatarSource}
            roleSubtitle={roleSubtitle}
            onSignOut={onSignOut}
            signingOut={signingOut}
          />
        </div>
      </div>
    </header>
  );
}

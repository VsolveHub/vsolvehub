"use client";

import { Logo, Sheet, cn } from "@vsolve/ui";
import { Check, ChevronLeft, ListChecks } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * The step-by-step frame Partner registration uses, shared with every other linear flow
 * (listing a stay property is the second).
 *
 * One fixed header that says where you are and gives one step back, one scrolling column,
 * and one action bar pinned to the bottom of the screen. The action bar is a sibling of the
 * scroll container rather than a `sticky` child of it, so the primary action stays on screen
 * on a long step without any positioning arithmetic. Steps put their actions there through
 * `StepDock`.
 *
 * The pieces are presentational: each flow decides what "back" means, which steps exist and
 * what the header's right-hand side holds.
 */

/**
 * Where a step portals its action bar.
 *
 * `undefined` means there is no shell above (a test, or a screen rendered on its own): the bar
 * renders in place rather than losing the only way to continue. `null` means the shell's
 * container has not attached yet — one render — and nothing is drawn, so the bar does not jump.
 */
const DockContext = createContext<HTMLElement | null | undefined>(undefined);

export function useStepDockTarget(): HTMLElement | null | undefined {
  return useContext(DockContext);
}

/** The one bottom action bar every step uses. */
export function StepDock({ children }: { children: ReactNode }) {
  const target = useStepDockTarget();
  const dock = (
    <div
      className="shrink-0 border-t border-line bg-surface/95 shadow-lg backdrop-blur-md"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-3.5 py-3 sm:px-6">{children}</div>
    </div>
  );
  if (target === undefined) return dock;
  if (target === null) return null;
  return createPortal(dock, target);
}

/**
 * The frame itself. `wide` is for a step whose form has a side panel on a computer (the room
 * type editor); everything else reads best as one comfortable column.
 */
export function StepShell({
  header,
  wide = false,
  children,
}: {
  header: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const [dockTarget, setDockTarget] = useState<HTMLElement | null>(null);

  return (
    <DockContext.Provider value={dockTarget}>
      <div className="relative min-h-dvh bg-canvas text-text">
        {header}

        <main
          className={cn(
            "mx-auto w-full px-3.5 pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))] pt-20 sm:px-6 sm:pt-24",
            wide ? "max-w-6xl" : "max-w-3xl",
          )}
        >
          {children}
        </main>

        <div ref={setDockTarget} className="fixed inset-x-0 bottom-0 z-40 empty:hidden" />
      </div>
    </DockContext.Provider>
  );
}

export const stepHeaderIconClass = cn(
  "grid h-10 w-10 sm:h-11 sm:w-11 place-items-center rounded-control text-text-secondary",
  "hover:bg-surface-hover hover:text-text",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
);

/** Back, the logo, "Step 2 of 9", the step list, and whatever the flow adds on the right. */
export function StepTopBar({
  back,
  home,
  stepText,
  steps,
  actions,
}: {
  back: { label: string; onClick: () => void } | null;
  home: { href: string; label: string };
  stepText: string | null;
  steps?: { label: string; onOpen: () => void } | null;
  actions?: ReactNode;
}) {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-line bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between gap-1.5 px-3 sm:gap-2 sm:px-6">
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {back !== null ? (
            <button
              type="button"
              onClick={back.onClick}
              aria-label={back.label}
              className="grid h-10 w-10 sm:h-11 sm:w-11 shrink-0 place-items-center rounded-control text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
          ) : null}

          <Link href={home.href} aria-label={home.label} className="flex min-h-10 sm:min-h-11 shrink-0 items-center">
            <Logo hideWordmarkOnMobile className="h-6 w-auto sm:h-7" />
          </Link>
        </div>

        <p className="min-w-0 flex-1 px-1 truncate text-center text-xs sm:text-sm font-semibold text-text-secondary">
          {stepText}
        </p>

        <div className="flex shrink-0 items-center gap-0.5">
          {steps ? (
            <button type="button" onClick={steps.onOpen} aria-label={steps.label} className={stepHeaderIconClass}>
              <ListChecks size={20} aria-hidden />
            </button>
          ) : null}
          {actions}
        </div>
      </div>
    </header>
  );
}

export type StepMarkState = "done" | "todo" | "optional" | "waypoint";

export type StepListItem = {
  key: string;
  label: string;
  description: string;
  state: StepMarkState;
  current: boolean;
  /** A step the person can open. Neither `href` nor `onSelect`: shown, but not reachable. */
  href?: string;
  onSelect?: () => void;
};

/** The whole path, on demand, from the header's step button. */
export function StepListSheet({
  open,
  onOpenChange,
  title,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  items: readonly StepListItem[];
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title}>
      <ul className="flex list-none flex-col gap-1 p-0">
        {items.map((item) => {
          const className = cn(
            "flex min-h-14 w-full items-center gap-3 rounded-card border px-3.5 py-2.5 text-left",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
            item.current ? "border-selected bg-selected-surface" : "border-transparent",
            !item.current && (item.href || item.onSelect) ? "hover:bg-surface-hover" : null,
          );
          const body = (
            <>
              <StepMark state={item.state} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[0.9375rem] font-semibold text-text">{item.label}</span>
                <span className="truncate text-[0.8125rem] text-text-secondary">{item.description}</span>
              </span>
            </>
          );
          const current = item.current ? ("step" as const) : undefined;
          return (
            <li key={item.key}>
              {item.href ? (
                <Link href={item.href} onClick={() => onOpenChange(false)} aria-current={current} className={className}>
                  {body}
                </Link>
              ) : item.onSelect ? (
                <button
                  type="button"
                  aria-current={current}
                  className={className}
                  onClick={() => {
                    onOpenChange(false);
                    item.onSelect?.();
                  }}
                >
                  {body}
                </button>
              ) : (
                <div aria-current={current} aria-disabled={item.current ? undefined : true} className={className}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

/** State as a shape, not only a colour: a tick, an open ring or a dash, with words beside it. */
export function StepMark({ state }: { state: StepMarkState }) {
  if (state === "done") {
    return (
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-success-text text-surface">
        <Check size={16} strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (state === "todo") {
    return <span aria-hidden className="h-7 w-7 shrink-0 rounded-full border-2 border-action" />;
  }
  return (
    <span
      aria-hidden
      className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-line-strong text-text-muted"
    >
      <span className="h-0.5 w-2.5 rounded-full bg-current" />
    </span>
  );
}

"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { cn } from "@vsolve/ui";

export interface PolicyDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eyebrow?: string;
  title: string;
  description?: string;
  size?: "md" | "xl";
  dismissable?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

const SIZE_CLASSES = {
  md: "sm:max-w-[27rem]",
  xl: "sm:max-w-[44rem]",
} as const;

/**
 * Responsive slide-over editor drawer for Operations policy screens.
 *
 * Full-width on phones (`100dvh`) and docked to the trailing edge on tablets and desktops,
 * with sticky header and footer regions so short landscape viewports keep actions reachable.
 */
export function PolicyDrawer({
  open,
  onOpenChange,
  eyebrow,
  title,
  description,
  size = "md",
  dismissable = true,
  footer,
  children,
}: PolicyDrawerProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  // Kept in refs so a save starting (dismissable flipping to false) does not re-run the open
  // effect below and yank focus out of the drawer.
  const dismissableRef = useRef(dismissable);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
    dismissableRef.current = dismissable;
  }, [onOpenChange, dismissable]);

  useEffect(() => {
    if (!open) return;

    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      // A stacked native <dialog> (such as ConfirmAction) owns Escape and Tab when open.
      if (document.querySelector("dialog[open]")) return;

      if (event.key === "Escape" && dismissableRef.current) {
        event.stopPropagation();
        onOpenChangeRef.current(false);
        return;
      }

      if (event.key === "Tab" && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    const timer = window.setTimeout(() => {
      if (
        panelRef.current &&
        !document.querySelector("dialog[open]") &&
        !panelRef.current.contains(document.activeElement)
      ) {
        const firstFocusable = panelRef.current.querySelector<HTMLElement>(
          'input:not([disabled]), select:not([disabled]), button:not([disabled])',
        );
        firstFocusable?.focus();
      }
    }, 30);

    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);

      const restoreTarget = triggerRef.current;
      if (restoreTarget && restoreTarget.isConnected) {
        restoreTarget.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
    >
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-navy-950/35 backdrop-blur-[2px] transition-opacity"
        onClick={() => {
          if (dismissable) onOpenChange(false);
        }}
      />

      <aside
        ref={panelRef}
        className={cn(
          "relative z-10 flex h-dvh w-full flex-col border-l border-line bg-surface shadow-overlay overscroll-contain",
          SIZE_CLASSES[size],
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-6">
          <div className="min-w-0">
            {eyebrow ? (
              <p className="text-xs font-bold uppercase tracking-[0.07em] text-signal-700">
                {eyebrow}
              </p>
            ) : null}
            <h3 id={titleId} className="mt-0.5 text-lg font-extrabold tracking-tight text-text">
              {title}
            </h3>
            {description ? (
              <p id={descriptionId} className="mt-1 text-xs leading-relaxed text-text-secondary sm:text-sm">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={!dismissable}
            onClick={() => onOpenChange(false)}
            aria-label="Close drawer"
            className="inline-flex h-11 w-11 shrink-0 -mr-2 -mt-1 items-center justify-center rounded-control text-text-secondary transition-colors hover:bg-surface-sunken hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-40"
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
          {children}
        </div>

        {footer ? (
          <div className="shrink-0 border-t border-line bg-surface px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6">
            {footer}
          </div>
        ) : null}
      </aside>
    </div>
  );
}

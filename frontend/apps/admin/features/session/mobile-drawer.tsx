"use client";

import { Logo } from "@vsolve/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";

export function MobileDrawer({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  // Focus trap and escape to close
  useEffect(() => {
    if (!isOpen) return;

    // Body scroll lock
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }

      // Simple focus trap
      if (e.key === "Tab" && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        const firstElement = focusable[0] as HTMLElement;
        const lastElement = focusable[focusable.length - 1] as HTMLElement;

        if (e.shiftKey && document.activeElement === firstElement) {
          e.preventDefault();
          lastElement?.focus();
        } else if (!e.shiftKey && document.activeElement === lastElement) {
          e.preventDefault();
          firstElement?.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    // Focus first element on open
    const focusable = drawerRef.current?.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    (focusable?.[0] as HTMLElement)?.focus();

    const trigger = triggerRef.current;

    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      trigger?.focus(); // Focus restoration
    };
  }, [isOpen]);

  const drawerOverlay =
    isOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-50 flex lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation menu"
          >
            <div
              className="fixed inset-0 bg-navy-950/50 backdrop-blur-xs transition-opacity duration-200"
              onClick={() => setIsOpen(false)}
              aria-hidden="true"
            />
            <aside
              ref={drawerRef}
              className="relative z-10 flex h-dvh w-72 max-w-[85vw] flex-col border-r border-line bg-surface shadow-2xl overscroll-contain animate-[drawer-in_200ms_ease-out]"
            >
              <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
                <Logo className="h-6 w-auto" />
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="-mr-2 inline-flex h-10 w-10 items-center justify-center rounded-xl text-text-secondary hover:bg-surface-sunken hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action"
                  aria-label="Close navigation menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {/* Any link inside closes the drawer, so the nav needs no close callback. */}
              <div
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("a")) {
                    setIsOpen(false);
                  }
                }}
              >
                {children}
              </div>
            </aside>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        onClick={() => setIsOpen(true)}
        className="lg:hidden -ml-2 inline-flex h-10 w-10 items-center justify-center rounded-xl text-text-secondary hover:bg-surface-sunken hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action"
        aria-label="Open navigation menu"
        aria-expanded={isOpen}
      >
        <Menu className="h-5 w-5" />
      </button>

      {drawerOverlay}
    </>
  );
}
